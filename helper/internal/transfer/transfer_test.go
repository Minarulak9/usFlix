package transfer

import (
	"context"
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"usflix/helper/internal/source"
	"usflix/helper/internal/wire"
)

// A connection whose buffer only empties when the test says so.
type stuck struct {
	mu       sync.Mutex
	buffered uint64
	peak     uint64
	chunks   []uint32 // One entry for every completed chunk.
	texts    []string
}

func (c *stuck) Send(b []byte) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.buffered += uint64(len(b))
	c.peak = max(c.peak, c.buffered)
	if b[0] == 2 {
		c.chunks = append(c.chunks, binary.BigEndian.Uint32(b[4:]))
	}
	return nil
}
func (c *stuck) SendText(s string) error { c.texts = append(c.texts, s); return nil }
func (c *stuck) BufferedAmount() uint64  { c.mu.Lock(); defer c.mu.Unlock(); return c.buffered }
func (c *stuck) empty()                  { c.mu.Lock(); c.buffered = 0; c.mu.Unlock() }
func (c *stuck) done() []uint32 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]uint32(nil), c.chunks...)
}

func start(t *testing.T, chunks int) (*stuck, *Sender, context.CancelFunc, chan error) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "movie")
	if err := os.WriteFile(path, make([]byte, chunks*source.ChunkSize), 0o600); err != nil {
		t.Fatal(err)
	}
	src, err := source.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	c := &stuck{}
	s := New(c, src, nil)
	ctx, cancel := context.WithCancel(context.Background())
	result := make(chan error, 1)
	go func() { result <- s.Run(ctx) }()
	t.Cleanup(func() { cancel(); src.Close() })
	return c, s, cancel, result
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(2 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatal("never happened:", what)
}

func TestMemoryStaysBoundedWhileTheViewerIsSlow(t *testing.T) {
	c, s, _, _ := start(t, 8)
	if err := s.Request([]byte(`{"t":"want","chunks":[0,1,2,3,4,5,6,7]}`)); err != nil {
		t.Fatal(err)
	}
	eventually(t, "all chunks", func() bool {
		c.empty()
		s.Drained()
		return len(c.done()) == 8
	})
	if c.peak > highWater+wire.MaxMessage {
		t.Fatal("buffered", c.peak)
	}
}

func TestASeekReplacesTheQueue(t *testing.T) {
	c, s, _, _ := start(t, 8)
	s.Request([]byte(`{"t":"want","chunks":[0,1,2,3]}`))
	eventually(t, "a full buffer", func() bool { return c.BufferedAmount() > highWater })
	if err := s.Request([]byte(`{"t":"reset","chunks":[7]}`)); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the new place", func() bool {
		c.empty()
		s.Drained()
		got := c.done()
		return len(got) > 0 && got[len(got)-1] == 7
	})
	// Chunk 0 may already have been sent completely. Nothing queued behind it may follow.
	for _, index := range c.done() {
		if index != 0 && index != 7 {
			t.Fatal("an old chunk was still sent:", c.done())
		}
	}
}

func TestRevokingStopsAWaitingSender(t *testing.T) {
	c, s, revoke, result := start(t, 8)
	s.Request([]byte(`{"t":"want","chunks":[0,1,2,3]}`))
	eventually(t, "a full buffer", func() bool { return c.BufferedAmount() > highWater })
	sent := s.Sent()
	revoke()
	select {
	case err := <-result:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("still running")
	}
	c.empty()
	s.Drained()
	if s.Sent() != sent {
		t.Fatal("sent more after revocation")
	}
}

func TestRefusesBadRequests(t *testing.T) {
	_, s, _, _ := start(t, 2)
	for _, text := range []string{
		``, `[]`, `{"t":"delete"}`, `{"t":"want","chunks":[2]}`, `{"t":"want","chunks":[-1]}`,
		`{"t":"want","chunks":[4294967296]}`, `{"t":"want","chunks":[0.5]}`,
		`{"t":"want","chunks":[` + strings.Repeat("0,", wire.MaxWanted) + `0]}`,
		strings.Repeat(" ", 2000),
	} {
		if s.Request([]byte(text)) == nil {
			t.Errorf("accepted %.40q", text)
		}
	}
}
