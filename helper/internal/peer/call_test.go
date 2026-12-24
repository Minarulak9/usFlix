package peer

import (
	"context"
	"encoding/json"
	"slices"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/pion/webrtc/v4"
	"github.com/pion/webrtc/v4/pkg/media"
)

// caller behaves like the browser: free lanes first, then its own microphone and camera.
type caller struct {
	pc      *webrtc.PeerConnection
	channel *webrtc.DataChannel
	mic     *webrtc.TrackLocalStaticSample
	mu      sync.Mutex
	lanes   []string
	// The last byte heard in each lane, and whether the numbering ever went backwards.
	heard map[int]byte
	last  map[int]uint16
	jumps int
}

func dial(t *testing.T, h *Host, id, name string) *caller {
	t.Helper()
	pc, err := h.api.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pc.Close() })
	c := &caller{pc: pc, heard: map[int]byte{}, last: map[int]uint16{}}
	audio, video := webrtc.RTPCodecTypeAudio, webrtc.RTPCodecTypeVideo
	for _, kind := range []webrtc.RTPCodecType{audio, video} {
		for range 3 {
			if _, err := pc.AddTransceiverFromKind(kind, webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionRecvonly}); err != nil {
				t.Fatal(err)
			}
		}
	}
	c.mic, _ = webrtc.NewTrackLocalStaticSample(callCodecs[audio].RTPCodecCapability, "mic", "me")
	camera, _ := webrtc.NewTrackLocalStaticSample(callCodecs[video].RTPCodecCapability, "camera", "me")
	for _, track := range []webrtc.TrackLocal{c.mic, camera} {
		pc.AddTransceiverFromTrack(track, webrtc.RTPTransceiverInit{Direction: webrtc.RTPTransceiverDirectionSendonly})
	}
	pc.OnTrack(func(r *webrtc.TrackRemote, receiver *webrtc.RTPReceiver) {
		at := slices.IndexFunc(pc.GetTransceivers(), func(x *webrtc.RTPTransceiver) bool { return x.Receiver() == receiver })
		for {
			p, _, err := r.ReadRTP()
			if err != nil {
				return
			}
			c.mu.Lock()
			if before, ok := c.last[at]; ok && p.SequenceNumber != before+1 {
				c.jumps++
			}
			c.last[at] = p.SequenceNumber
			c.heard[at] = p.Payload[0]
			c.mu.Unlock()
		}
	})
	c.channel, _ = pc.CreateDataChannel("call", nil)
	c.channel.OnMessage(func(m webrtc.DataChannelMessage) {
		var note struct{ Lanes []string }
		json.Unmarshal(m.Data, &note)
		c.mu.Lock()
		c.lanes = note.Lanes
		c.mu.Unlock()
	})
	offer, err := pc.CreateOffer(nil)
	if err != nil {
		t.Fatal(err)
	}
	gathered := webrtc.GatheringCompletePromise(pc)
	pc.SetLocalDescription(offer)
	<-gathered
	answer, err := h.Answer(context.Background(), id, "call", name, pc.LocalDescription().SDP)
	if err != nil {
		t.Fatal(err)
	}
	if err := pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeAnswer, SDP: answer}); err != nil {
		t.Fatal(err)
	}
	return c
}

func (c *caller) speak(ctx context.Context, sound byte) {
	tick := time.NewTicker(20 * time.Millisecond)
	defer tick.Stop()
	for {
		select {
		case <-tick.C:
			c.mic.WriteSample(media.Sample{Data: []byte{sound, 1, 2, 3}, Duration: 20 * time.Millisecond})
		case <-ctx.Done():
			return
		}
	}
}

// hears says whose voice arrives, by the names the helper gave the lanes.
func (c *caller) hears() map[string]byte {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := map[string]byte{}
	for i, name := range c.lanes {
		if sound, ok := c.heard[i]; ok && name != "" {
			out[name] = sound
		}
	}
	return out
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for range 400 {
		if ok() {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatal("never happened: " + what)
}

func TestEverybodyInACallHearsTheOthersAndNotThemselves(t *testing.T) {
	h, _ := host(t)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	var people []*caller
	for i := range 4 {
		p := dial(t, h, "p"+strconv.Itoa(i), string(rune('a'+i)))
		go p.speak(ctx, byte('a'+i))
		people = append(people, p)
	}
	for i, p := range people {
		eventually(t, "three voices", func() bool {
			heard := p.hears()
			for name, sound := range heard {
				if name[0] != sound || int(sound) == 'a'+i {
					return false
				}
			}
			return len(heard) == 3
		})
	}
	// Somebody else takes over the lane of the person who left, with continuous numbers.
	h.Close("p3")
	eventually(t, "an empty lane", func() bool { return len(people[0].hears()) == 2 })
	next := dial(t, h, "p4", "e")
	go next.speak(ctx, 'e')
	eventually(t, "the new voice", func() bool { return people[0].hears()["e"] == 'e' })
	people[0].mu.Lock()
	defer people[0].mu.Unlock()
	if people[0].jumps > 0 {
		t.Fatal("the numbering jumped", people[0].jumps, "times")
	}
}

func TestACallNeedsLanesBeforeItsOwnMedia(t *testing.T) {
	h, _ := host(t)
	pc, _ := h.api.NewPeerConnection(webrtc.Configuration{})
	defer pc.Close()
	pc.AddTransceiverFromKind(webrtc.RTPCodecTypeAudio)
	offer, _ := pc.CreateOffer(nil)
	if _, err := h.Answer(context.Background(), "x", "call", "a", offer.SDP); err != ErrOffer {
		t.Fatal(err)
	}
}
