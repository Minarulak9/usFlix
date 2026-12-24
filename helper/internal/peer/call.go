package peer

import (
	"encoding/json"
	"slices"
	"strconv"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pion/rtcp"
	"github.com/pion/rtp"
	"github.com/pion/webrtc/v4"

	"usflix/helper/internal/wire"
)

// MaxOthers is how many other people one person can hear and see.
const MaxOthers = 7

// How often one camera is asked for a complete picture, however many viewers want one.
const keyframeGap = 400 * time.Millisecond

// A viewer who keeps losing more than a quarter of the pictures gets only voices for a while.
const (
	weakLoss    = 64
	weakReports = 4
	weakRest    = 20 * time.Second
)

var callCodecs = map[webrtc.RTPCodecType]webrtc.RTPCodecParameters{
	webrtc.RTPCodecTypeAudio: {
		RTPCodecCapability: webrtc.RTPCodecCapability{
			MimeType: webrtc.MimeTypeOpus, ClockRate: 48000, Channels: 2,
			SDPFmtpLine: "minptime=10;useinbandfec=1",
		},
		PayloadType: 111,
	},
	webrtc.RTPCodecTypeVideo: {
		RTPCodecCapability: webrtc.RTPCodecCapability{
			MimeType: webrtc.MimeTypeVP8, ClockRate: 90000,
			RTCPFeedback: []webrtc.RTCPFeedback{{Type: "nack"}, {Type: "nack", Parameter: "pli"}, {Type: "goog-remb"}},
		},
		PayloadType: 96,
	},
}

func registerCodecs(media *webrtc.MediaEngine) error {
	for kind, codec := range callCodecs {
		if err := media.RegisterCodec(codec, kind); err != nil {
			return err
		}
	}
	return nil
}

// group forwards everybody's sound and picture to everybody else in the call. Nothing is decoded,
// mixed or stored here.
type group struct {
	mu      sync.RWMutex
	members []*call
}

// call is one person's place in the group. It always has its own connection. The browser offers
// one lane for each other person from the start, so somebody who comes or goes never needs a new
// agreement between the two sides.
type call struct {
	group   *group
	name    string
	pc      *webrtc.PeerConnection
	lanes   []*lane
	packets atomic.Uint64
	// Cameras are not sent to somebody who hides them or whose connection is too weak.
	hidden atomic.Bool
	weak   atomic.Bool
	// Guarded by the lock of the group.
	gone bool

	mu      sync.Mutex
	channel *webrtc.DataChannel
	camera  webrtc.SSRC
	asked   time.Time
}

// lane carries one other person to this one.
type lane struct {
	from  atomic.Pointer[call]
	audio *track
	video *track
}

// track continues its numbering when another person takes over the lane. A browser would
// otherwise treat the new numbers as very late packets and drop them.
type track struct {
	out   *webrtc.TrackLocalStaticRTP
	step  uint32
	mu    sync.Mutex
	fresh bool
	used  bool
	seq   uint16
	time  uint32
	// The newest packet that was sent.
	lastSeq  uint16
	lastTime uint32
}

func (t *track) restart() {
	t.mu.Lock()
	t.fresh = true
	t.mu.Unlock()
}

func (t *track) write(p *rtp.Packet) error {
	header := p.Header
	// Header extensions are numbered per connection.
	header.Extension, header.Extensions = false, nil
	t.mu.Lock()
	if t.fresh {
		t.fresh = false
		t.seq, t.time = 0, 0
		if t.used {
			t.seq = t.lastSeq + 1 - header.SequenceNumber
			t.time = t.lastTime + t.step - header.Timestamp
		}
	}
	header.SequenceNumber += t.seq
	header.Timestamp += t.time
	if !t.used || int16(header.SequenceNumber-t.lastSeq) > 0 {
		t.used, t.lastSeq, t.lastTime = true, header.SequenceNumber, header.Timestamp
	}
	t.mu.Unlock()
	return t.out.WriteRTP(&rtp.Packet{Header: header, Payload: p.Payload})
}

func newCall(g *group, name string, pc *webrtc.PeerConnection) *call {
	c := &call{group: g, name: name, pc: pc}
	pc.OnTrack(c.forward)
	return c
}

// prepare adds a track for each lane in the offer. The browser lists the lanes before its own
// microphone and camera, and tracks are matched in that order.
func (c *call) prepare(offer webrtc.SessionDescription) error {
	parsed, err := offer.Unmarshal()
	if err != nil {
		return ErrOffer
	}
	lanes, own := map[webrtc.RTPCodecType]int{}, map[webrtc.RTPCodecType]int{}
	for _, section := range parsed.MediaDescriptions {
		kind := webrtc.NewRTPCodecType(section.MediaName.Media)
		if _, known := callCodecs[kind]; !known {
			continue
		}
		if _, receives := section.Attribute("recvonly"); !receives {
			own[kind]++
		} else if own[kind] > 0 {
			return ErrOffer
		} else {
			lanes[kind]++
		}
	}
	audio, video := webrtc.RTPCodecTypeAudio, webrtc.RTPCodecTypeVideo
	if lanes[audio] < 1 || lanes[audio] > MaxOthers || lanes[video] != lanes[audio] || own[audio] != 1 || own[video] != 1 {
		return ErrOffer
	}
	for i := range lanes[audio] {
		// Browsers need a different name for each lane, and keep the voice and the picture of one
		// name in time with each other.
		name := "lane" + strconv.Itoa(i)
		l := &lane{}
		if l.audio, err = c.add(audio, name, l); err != nil {
			return err
		}
		if l.video, err = c.add(video, name, l); err != nil {
			return err
		}
		c.lanes = append(c.lanes, l)
	}
	return nil
}

func (c *call) add(kind webrtc.RTPCodecType, name string, l *lane) (*track, error) {
	out, err := webrtc.NewTrackLocalStaticRTP(callCodecs[kind].RTPCodecCapability, kind.String()+name, name)
	if err != nil {
		return nil, err
	}
	sender, err := c.pc.AddTrack(out)
	if err != nil {
		return nil, err
	}
	go c.listen(sender, l, kind)
	// About one frame of each kind.
	step := uint32(960)
	if kind == webrtc.RTPCodecTypeVideo {
		step = 3000
	}
	return &track{out: out, step: step}, nil
}

// serve takes the small channel that says who is in which lane.
func (c *call) serve(channel *webrtc.DataChannel) {
	channel.OnMessage(func(m webrtc.DataChannelMessage) {
		var wish struct {
			Cameras *bool `json:"cameras"`
		}
		if !m.IsString || len(m.Data) > 200 || json.Unmarshal(m.Data, &wish) != nil || wish.Cameras == nil {
			return
		}
		if c.hidden.Swap(!*wish.Cameras) && *wish.Cameras {
			c.refresh()
		}
	})
	channel.OnOpen(func() {
		c.mu.Lock()
		c.channel = channel
		c.mu.Unlock()
		c.announce()
	})
}

func (c *call) announce() {
	who := make([]string, len(c.lanes))
	for i, l := range c.lanes {
		if from := l.from.Load(); from != nil {
			who[i] = from.name
		}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.channel != nil {
		_ = c.channel.SendText(wire.JSON(struct {
			Lanes []string `json:"lanes"`
			Weak  bool     `json:"weak"`
		}{who, c.weak.Load()}))
	}
}

// refresh asks every camera in view for a complete picture.
func (c *call) refresh() {
	for _, l := range c.lanes {
		if from := l.from.Load(); from != nil {
			from.keyframe()
		}
	}
}

func (g *group) join(c *call) {
	g.mu.Lock()
	// Connected again after an interruption, or closed at the same moment.
	if c.gone || slices.Contains(g.members, c) {
		g.mu.Unlock()
		return
	}
	for _, other := range g.members {
		c.take(other)
		other.take(c)
	}
	g.members = append(g.members, c)
	members := append([]*call(nil), g.members...)
	g.mu.Unlock()
	for _, m := range members {
		m.announce()
	}
	c.refresh()
}

func (g *group) leave(c *call) {
	g.mu.Lock()
	c.gone = true
	var rest []*call
	for _, other := range g.members {
		if other != c {
			rest = append(rest, other)
		}
	}
	here := len(rest) < len(g.members)
	g.members = rest
	for _, other := range rest {
		for _, l := range other.lanes {
			l.from.CompareAndSwap(c, nil)
		}
	}
	g.mu.Unlock()
	if here {
		for _, m := range rest {
			m.announce()
		}
	}
}

// take gives somebody a free lane. The caller holds the lock of the group.
func (c *call) take(from *call) {
	for _, l := range c.lanes {
		if l.from.Load() == nil {
			l.audio.restart()
			l.video.restart()
			l.from.Store(from)
			return
		}
	}
}

// forward passes on what this person sends, until they leave.
func (c *call) forward(remote *webrtc.TrackRemote, _ *webrtc.RTPReceiver) {
	video := remote.Kind() == webrtc.RTPCodecTypeVideo
	if video {
		c.mu.Lock()
		c.camera = remote.SSRC()
		c.mu.Unlock()
		c.keyframe()
	}
	for {
		packet, _, err := remote.ReadRTP()
		if err != nil {
			return
		}
		c.group.mu.RLock()
		for _, other := range c.group.members {
			if video && (other.hidden.Load() || other.weak.Load()) {
				continue
			}
			for _, l := range other.lanes {
				if l.from.Load() != c {
					continue
				}
				out := l.audio
				if video {
					out = l.video
				}
				if out.write(packet) == nil {
					other.packets.Add(1)
				}
			}
		}
		c.group.mu.RUnlock()
	}
}

// keyframe asks this person's camera for a complete picture.
func (c *call) keyframe() {
	c.mu.Lock()
	camera := c.camera
	if camera == 0 || time.Since(c.asked) < keyframeGap {
		c.mu.Unlock()
		return
	}
	c.asked = time.Now()
	c.mu.Unlock()
	_ = c.pc.WriteRTCP([]rtcp.Packet{&rtcp.PictureLossIndication{MediaSSRC: uint32(camera)}})
}

// listen handles what the browser reports about one lane.
func (c *call) listen(sender *webrtc.RTPSender, l *lane, kind webrtc.RTPCodecType) {
	bad := 0
	for {
		packets, _, err := sender.ReadRTCP()
		if err != nil {
			return
		}
		if kind != webrtc.RTPCodecTypeVideo {
			continue
		}
		for _, p := range packets {
			switch p := p.(type) {
			case *rtcp.PictureLossIndication, *rtcp.FullIntraRequest:
				if from := l.from.Load(); from != nil {
					from.keyframe()
				}
			case *rtcp.ReceiverReport:
				for _, r := range p.Reports {
					if r.FractionLost < weakLoss {
						bad = 0
					} else if bad++; bad == weakReports {
						bad = 0
						c.rest()
					}
				}
			}
		}
	}
}

// rest keeps the voices understandable when the connection cannot carry the pictures as well.
func (c *call) rest() {
	if c.weak.Swap(true) {
		return
	}
	c.announce()
	time.AfterFunc(weakRest, func() {
		c.weak.Store(false)
		c.announce()
		c.refresh()
	})
}
