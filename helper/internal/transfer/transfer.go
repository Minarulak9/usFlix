// Package transfer sends requested chunks to one viewer.
//
// A request is also the viewer's credit: it asks again only after a chunk is verified and
// stored, so neither side ever holds more than a few megabytes.
package transfer

import (
	"context"
	"crypto/sha256"
	"errors"
	"sync"
	"sync/atomic"

	"golang.org/x/time/rate"

	"usflix/helper/internal/source"
	"usflix/helper/internal/wire"
)

const (
	highWater = 1 << 20
	LowWater  = 256 << 10
)

var ErrFlood = errors.New("too many requested chunks")

// Channel is the part of a WebRTC data channel that sending needs.
type Channel interface {
	Send([]byte) error
	SendText(string) error
	BufferedAmount() uint64
}

type Sender struct {
	channel Channel
	source  *source.Source
	limit   *rate.Limiter
	sent    atomic.Int64

	mu      sync.Mutex
	queue   []uint32
	epoch   int // Changes on reset, which also abandons a chunk that is half sent.
	wake    chan struct{}
	drained chan struct{}
}

// New prepares a sender. The limiter is shared by all viewers and may be nil.
func New(channel Channel, src *source.Source, limit *rate.Limiter) *Sender {
	return &Sender{
		channel: channel, source: src, limit: limit,
		wake: make(chan struct{}, 1), drained: make(chan struct{}, 1),
	}
}

func (s *Sender) Sent() int64 { return s.sent.Load() }

// Drained must be called when the channel's buffer falls to LowWater.
func (s *Sender) Drained() { signal(s.drained) }

func (s *Sender) Request(text []byte) error {
	r, err := wire.ParseRequest(text)
	if err != nil {
		return err
	}
	for _, index := range r.Chunks {
		if int64(index) >= s.source.Chunks() {
			return source.ErrRange
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.Type == "reset" {
		s.queue = s.queue[:0]
		s.epoch++
	}
	if len(s.queue)+len(r.Chunks) > wire.MaxWanted {
		return ErrFlood
	}
	s.queue = append(s.queue, r.Chunks...)
	signal(s.wake)
	return nil
}

// Run sends until ctx ends. Cancelling ctx is how permission is revoked: it is checked
// before every message, so nothing more is queued afterwards.
func (s *Sender) Run(ctx context.Context) error {
	meta := wire.Meta{Type: "meta", Size: s.source.Size(), Chunk: source.ChunkSize}
	if err := s.channel.SendText(wire.JSON(meta)); err != nil {
		return err
	}
	chunk, message := make([]byte, source.ChunkSize), make([]byte, wire.MaxMessage)
	for {
		index, epoch, ok := s.next()
		if !ok {
			select {
			case <-s.wake:
				continue
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		data, err := s.source.ReadChunk(index, chunk)
		if err != nil {
			return err
		}
		if err := s.sendChunk(ctx, index, epoch, data, message); err != nil {
			return err
		}
	}
}

func (s *Sender) sendChunk(ctx context.Context, index uint32, epoch int, data, message []byte) error {
	for at := 0; at < len(data); at += wire.MaxPayload {
		if !s.current(epoch) {
			return nil
		}
		part := data[at:min(at+wire.MaxPayload, len(data))]
		if err := s.send(ctx, wire.Data(message, index, at, part)); err != nil {
			return err
		}
		s.sent.Add(int64(len(part)))
	}
	return s.send(ctx, wire.End(message, index, len(data), sha256.Sum256(data)))
}

func (s *Sender) send(ctx context.Context, message []byte) error {
	if s.limit != nil {
		if err := s.limit.WaitN(ctx, len(message)); err != nil {
			return err
		}
	}
	for s.channel.BufferedAmount() > highWater {
		select {
		case <-s.drained:
		case <-ctx.Done():
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	return s.channel.Send(message)
}

func (s *Sender) next() (index uint32, epoch int, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.queue) == 0 {
		return 0, 0, false
	}
	index = s.queue[0]
	s.queue = append(s.queue[:0], s.queue[1:]...)
	return index, s.epoch, true
}

func (s *Sender) current(epoch int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.epoch == epoch
}

func signal(c chan struct{}) {
	select {
	case c <- struct{}{}:
	default:
	}
}
