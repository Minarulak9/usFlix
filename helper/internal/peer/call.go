package peer

import (
	"sync/atomic"

	"github.com/pion/rtcp"
	"github.com/pion/webrtc/v4"
)

// A call is always its own connection. This Phase 1 version returns the caller's own sound
// and picture, which proves capture, forwarding and playback with a single device.
type call struct {
	pc      *webrtc.PeerConnection
	out     map[webrtc.RTPCodecType]*webrtc.TrackLocalStaticRTP
	packets atomic.Uint64
}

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

func newCall(pc *webrtc.PeerConnection) *call {
	c := &call{pc: pc, out: map[webrtc.RTPCodecType]*webrtc.TrackLocalStaticRTP{}}
	pc.OnTrack(c.forward)
	return c
}

// prepare adds a return track for each kind of media in the offer.
func (c *call) prepare(offer webrtc.SessionDescription) error {
	parsed, err := offer.Unmarshal()
	if err != nil {
		return ErrOffer
	}
	for _, section := range parsed.MediaDescriptions {
		kind := webrtc.NewRTPCodecType(section.MediaName.Media)
		codec, known := callCodecs[kind]
		if !known || c.out[kind] != nil {
			return ErrOffer
		}
		track, err := webrtc.NewTrackLocalStaticRTP(codec.RTPCodecCapability, kind.String(), "echo")
		if err != nil {
			return err
		}
		sender, err := c.pc.AddTrack(track)
		if err != nil {
			return err
		}
		c.out[kind] = track
		go c.keyframes(sender, kind)
	}
	if len(c.out) == 0 {
		return ErrOffer
	}
	return nil
}

func (c *call) forward(remote *webrtc.TrackRemote, _ *webrtc.RTPReceiver) {
	out := c.out[remote.Kind()]
	if out == nil {
		return
	}
	for {
		packet, _, err := remote.ReadRTP()
		if err != nil {
			return
		}
		// Header extensions are numbered per connection.
		packet.Extension, packet.Extensions = false, nil
		if out.WriteRTP(packet) == nil {
			c.packets.Add(1)
		}
	}
}

// keyframes passes the viewer's request for a full picture on to the camera.
func (c *call) keyframes(sender *webrtc.RTPSender, kind webrtc.RTPCodecType) {
	for {
		packets, _, err := sender.ReadRTCP()
		if err != nil {
			return
		}
		if kind != webrtc.RTPCodecTypeVideo {
			continue
		}
		for _, p := range packets {
			if _, ok := p.(*rtcp.PictureLossIndication); !ok {
				continue
			}
			for _, r := range c.pc.GetReceivers() {
				if t := r.Track(); t != nil && t.Kind() == kind && t.SSRC() != 0 {
					_ = c.pc.WriteRTCP([]rtcp.Packet{&rtcp.PictureLossIndication{MediaSSRC: uint32(t.SSRC())}})
				}
			}
		}
	}
}
