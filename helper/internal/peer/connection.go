package peer

import (
	"context"
	"sync"
	"time"

	"github.com/pion/webrtc/v4"

	"usflix/helper/internal/transfer"
	"usflix/helper/internal/wire"
)

type connection struct {
	id, kind string
	// The movie to send, or the person in the call.
	about   string
	host    *Host
	movie   *movie
	started time.Time
	ctx     context.Context
	cancel  context.CancelFunc
	once    sync.Once

	mu     sync.Mutex
	pc     *webrtc.PeerConnection
	sender *transfer.Sender
	call   *call
}

func (c *connection) answer(ctx context.Context, sdp string) (string, error) {
	// No ICE servers: only addresses of the two devices themselves are ever tried.
	pc, err := c.host.api.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	c.pc = pc
	c.mu.Unlock()
	if c.ctx.Err() != nil {
		_ = pc.Close()
		return "", c.ctx.Err()
	}
	pc.OnConnectionStateChange(c.stateChanged)
	if c.kind == "movie" {
		pc.OnDataChannel(c.serve)
	} else {
		c.call = newCall(c.host.group, c.about, pc)
		pc.OnDataChannel(c.call.serve)
	}
	offer := webrtc.SessionDescription{Type: webrtc.SDPTypeOffer, SDP: sdp}
	if err := pc.SetRemoteDescription(offer); err != nil {
		return "", ErrOffer
	}
	if c.call != nil {
		if err := c.call.prepare(offer); err != nil {
			return "", err
		}
	}
	answer, err := pc.CreateAnswer(nil)
	if err != nil {
		return "", ErrOffer
	}
	gathered := webrtc.GatheringCompletePromise(pc)
	if err := pc.SetLocalDescription(answer); err != nil {
		return "", ErrOffer
	}
	// Local addresses take milliseconds. A stuck adapter must not block the answer.
	patience := time.NewTimer(gatherTimeout)
	defer patience.Stop()
	select {
	case <-gathered:
	case <-patience.C:
	case <-ctx.Done():
		return "", ctx.Err()
	}
	go c.expire()
	return pc.LocalDescription().SDP, nil
}

// An offer that never connects gives its place back.
func (c *connection) expire() {
	select {
	case <-time.After(openTimeout):
		if c.pc.ConnectionState() != webrtc.PeerConnectionStateConnected {
			c.close("unreachable")
		}
	case <-c.ctx.Done():
	}
}

func (c *connection) stateChanged(state webrtc.PeerConnectionState) {
	switch state {
	case webrtc.PeerConnectionStateConnected:
		if c.call != nil && c.ctx.Err() == nil {
			c.host.group.join(c.call)
		}
		event := Event{
			Name: "state", Peer: c.id, Kind: c.kind, State: "connected",
			SetupMS: time.Since(c.started).Milliseconds(),
		}
		if pair, err := c.pc.SCTP().Transport().ICETransport().GetSelectedCandidatePair(); err == nil && pair != nil {
			event.Route = routeOf(pair)
		}
		c.host.report(event)
	case webrtc.PeerConnectionStateDisconnected:
		c.host.report(Event{Name: "state", Peer: c.id, Kind: c.kind, State: "interrupted"})
	case webrtc.PeerConnectionStateFailed:
		go c.close("unreachable")
	case webrtc.PeerConnectionStateClosed:
		go c.close("closed")
	}
}

func (c *connection) serve(channel *webrtc.DataChannel) {
	c.mu.Lock()
	taken := c.sender != nil
	if !taken {
		c.sender = transfer.New(channel, c.movie.source, c.host.limit)
	}
	sender := c.sender
	c.mu.Unlock()
	if taken || channel.Label() != "movie" || !channel.Ordered() {
		go c.close("invalid")
		return
	}
	channel.SetBufferedAmountLowThreshold(transfer.LowWater)
	channel.OnBufferedAmountLow(sender.Drained)
	channel.OnMessage(func(m webrtc.DataChannelMessage) {
		if !m.IsString || sender.Request(m.Data) != nil {
			go c.close("invalid")
		}
	})
	channel.OnClose(func() { go c.close("closed") })
	channel.OnOpen(func() { go c.send(channel, sender) })
}

func (c *connection) send(channel *webrtc.DataChannel, sender *transfer.Sender) {
	// Registering under the lock keeps Unshare from closing the file in between.
	c.host.mu.Lock()
	if c.movie.ctx.Err() != nil {
		c.host.mu.Unlock()
		c.close("revoked")
		return
	}
	c.movie.done.Add(1)
	c.host.mu.Unlock()
	defer c.movie.done.Done()

	// Ends with the connection or with the permission to share, whichever is first.
	ctx, stop := context.WithCancel(c.ctx)
	defer stop()
	defer context.AfterFunc(c.movie.ctx, stop)()
	go c.sendDigest(ctx, channel)
	go c.progress(ctx, sender)
	err := sender.Run(ctx)
	if c.ctx.Err() != nil {
		return
	}
	code := codeOf(err)
	_ = channel.SendText(wire.JSON(wire.Failure{Type: "error", Code: code}))
	c.host.report(Event{Name: "error", Peer: c.id, Code: code})
	// Give the reason a moment to arrive before the connection goes away.
	time.AfterFunc(300*time.Millisecond, func() { c.close(code) })
}

func (c *connection) sendDigest(ctx context.Context, channel *webrtc.DataChannel) {
	select {
	case <-c.movie.ready:
		c.movie.mu.Lock()
		digest := c.movie.digest
		c.movie.mu.Unlock()
		_ = channel.SendText(wire.JSON(wire.Digest{Type: "digest", Hex: digest}))
	case <-ctx.Done():
	}
}

func (c *connection) progress(ctx context.Context, sender *transfer.Sender) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	last := int64(-1)
	for {
		select {
		case <-tick.C:
			if sent := sender.Sent(); sent != last {
				last = sent
				c.host.report(Event{Name: "progress", Peer: c.id, Sent: sent})
			}
		case <-ctx.Done():
			return
		}
	}
}

func (c *connection) close(state string) {
	c.once.Do(func() {
		c.cancel()
		c.mu.Lock()
		pc, sender, call := c.pc, c.sender, c.call
		c.mu.Unlock()
		if call != nil {
			c.host.group.leave(call)
		}
		if pc != nil {
			_ = pc.GracefulClose()
		}
		c.host.forget(c)
		event := Event{Name: "state", Peer: c.id, Kind: c.kind, State: state}
		if sender != nil {
			event.Sent = sender.Sent()
		}
		if call != nil {
			event.Forwards = call.packets.Load()
		}
		c.host.report(event)
	})
}
