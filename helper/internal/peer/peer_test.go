package peer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"math/rand/v2"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/pion/webrtc/v4"

	"usflix/helper/internal/source"
	"usflix/helper/internal/wire"
)

func host(t *testing.T) (*Host, chan Event) {
	t.Helper()
	events := make(chan Event, 1000)
	h, err := NewHost(func(e Event) { events <- e }, Options{Loopback: true})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(h.Shutdown)
	return h, events
}

func await(t *testing.T, events chan Event, what string, ok func(Event) bool) Event {
	t.Helper()
	timeout := time.After(20 * time.Second)
	for {
		select {
		case e := <-events:
			if ok(e) {
				return e
			}
		case <-timeout:
			t.Fatal("no event:", what)
		}
	}
}

// viewer behaves like the browser: it asks for more only after it handled a chunk.
type viewer struct {
	pc      *webrtc.PeerConnection
	channel *webrtc.DataChannel
	mu      sync.Mutex
	size    int64
	digest  string
	failure string
	next    int
	order   []uint32
	chunk   []byte
	handle  func(index uint32, data []byte)
	bad     int
	done    chan struct{}
	over    sync.Once
}

func connect(t *testing.T, h *Host, id, movie string, order []uint32, handle func(uint32, []byte)) *viewer {
	t.Helper()
	pc, err := h.api.NewPeerConnection(webrtc.Configuration{})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pc.Close() })
	v := &viewer{pc: pc, order: order, handle: handle, done: make(chan struct{})}
	if v.channel, err = pc.CreateDataChannel("movie", nil); err != nil {
		t.Fatal(err)
	}
	v.channel.OnMessage(v.message)
	v.channel.OnClose(func() { v.over.Do(func() { close(v.done) }) })
	v.channel.OnOpen(func() {
		v.mu.Lock()
		defer v.mu.Unlock()
		for range 8 {
			v.ask()
		}
	})
	offer, _ := pc.CreateOffer(nil)
	gathered := webrtc.GatheringCompletePromise(pc)
	pc.SetLocalDescription(offer)
	<-gathered
	answer, err := h.Answer(context.Background(), id, "movie", movie, pc.LocalDescription().SDP)
	if err != nil {
		t.Fatal(err)
	}
	if err := pc.SetRemoteDescription(webrtc.SessionDescription{Type: webrtc.SDPTypeAnswer, SDP: answer}); err != nil {
		t.Fatal(err)
	}
	return v
}

func (v *viewer) ask() {
	if v.next < len(v.order) {
		text, _ := json.Marshal(wire.Request{Type: "want", Chunks: v.order[v.next : v.next+1]})
		v.channel.SendText(string(text))
		v.next++
	}
}

func (v *viewer) message(m webrtc.DataChannelMessage) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if m.IsString {
		var text struct {
			T, SHA256, Code string
			Size            int64
		}
		json.Unmarshal(m.Data, &text)
		switch text.T {
		case "meta":
			v.size = text.Size
		case "digest":
			v.digest = text.SHA256
		case "error":
			v.failure = text.Code
		}
		return
	}
	index, value := binary.BigEndian.Uint32(m.Data[4:]), binary.BigEndian.Uint32(m.Data[8:])
	if m.Data[0] == 1 {
		if int(value) != len(v.chunk) {
			v.bad++
		}
		v.chunk = append(v.chunk, m.Data[wire.HeaderSize:]...)
		return
	}
	if sum := sha256.Sum256(v.chunk); int(value) != len(v.chunk) || !bytes.Equal(sum[:], m.Data[wire.HeaderSize:]) {
		v.bad++
	}
	v.handle(index, v.chunk)
	v.chunk = v.chunk[:0]
	v.ask()
}

func sequence(n int64) []uint32 {
	order := make([]uint32, n)
	for i := range order {
		order[i] = uint32(i)
	}
	return order
}

func TestTwoViewersReceiveTheExactFile(t *testing.T) {
	data := make([]byte, 24*source.ChunkSize+4321)
	random := rand.NewChaCha8([32]byte{7})
	random.Read(data)
	path := filepath.Join(t.TempDir(), "movie.mp4")
	os.WriteFile(path, data, 0o600)
	h, events := host(t)
	if size, err := h.Share("m", path); err != nil || size != int64(len(data)) {
		t.Fatal(size, err)
	}
	var sums []byte
	for at := 0; at < len(data); at += source.ChunkSize {
		sum := sha256.Sum256(data[at:min(at+source.ChunkSize, len(data))])
		sums = append(sums, sum[:]...)
	}
	sum := sha256.Sum256(sums)
	want := hex.EncodeToString(sum[:])
	if e := await(t, events, "digest", func(e Event) bool { return e.Name == "digest" }); e.SHA256 != want {
		t.Fatal("wrong digest")
	}
	var all sync.WaitGroup
	for _, id := range []string{"one", "two"} {
		got := make([]byte, len(data))
		left := (len(data) + source.ChunkSize - 1) / source.ChunkSize
		finished := make(chan struct{})
		order := sequence(int64(left))
		rand.Shuffle(len(order), func(i, j int) { order[i], order[j] = order[j], order[i] })
		v := connect(t, h, id, "m", order, func(i uint32, b []byte) {
			copy(got[int(i)*source.ChunkSize:], b)
			if left--; left == 0 {
				close(finished)
			}
		})
		all.Go(func() {
			select {
			case <-finished:
			case <-time.After(30 * time.Second):
				t.Error(id, "did not finish")
				return
			}
			v.mu.Lock()
			defer v.mu.Unlock()
			if v.bad != 0 || !bytes.Equal(got, data) || v.digest != want {
				t.Error(id, "received something else")
			}
		})
	}
	all.Wait()
	e := await(t, events, "connected", func(e Event) bool { return e.State == "connected" })
	if e.Route == nil || e.Route.Local != "host" {
		t.Fatal("route", e.Route)
	}
}

func TestReadsBeyondFourGigabytes(t *testing.T) {
	const size = 10<<30 + 5
	marks := map[int64][]byte{4<<30 - 2: []byte("over"), 9 << 30: []byte("nine"), size - 4: []byte("last")}
	path := filepath.Join(t.TempDir(), "big.mp4")
	sparse(t, path, size, marks)
	h, _ := host(t)
	if got, err := h.Share("m", path); err != nil || got != size {
		t.Fatal(got, err)
	}
	found := make(chan string, 8)
	connect(t, h, "one", "m", []uint32{4095, 4096, 9216, 10240}, func(i uint32, b []byte) {
		switch i {
		case 4095:
			found <- string(b[len(b)-2:])
		case 4096:
			found <- string(b[:2])
		case 9216:
			found <- string(b[:4])
		case 10240:
			found <- string(b)[1:]
		}
	})
	for _, want := range []string{"ov", "er", "nine", "last"} {
		select {
		case got := <-found:
			if got != want {
				t.Fatalf("%q instead of %q", got, want)
			}
		case <-time.After(20 * time.Second):
			t.Fatal("nothing arrived for", want)
		}
	}
}

func TestWithdrawingAMovieStopsItsTransfers(t *testing.T) {
	path := filepath.Join(t.TempDir(), "movie.mp4")
	os.WriteFile(path, make([]byte, 64*source.ChunkSize), 0o600)
	h, events := host(t)
	h.Share("m", path)
	h.SetLimit(4 << 20)
	started := make(chan struct{}, 100)
	v := connect(t, h, "one", "m", sequence(64), func(uint32, []byte) { started <- struct{}{} })
	<-started
	if err := h.Unshare("m"); err != nil {
		t.Fatal(err)
	}
	// The file is free again at once, because nothing reads it any more.
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	e := await(t, events, "revoked", func(e Event) bool { return e.Name == "state" && e.State == "revoked" })
	if e.Sent >= 64*source.ChunkSize {
		t.Fatal("everything was sent")
	}
	select {
	case <-v.done:
	case <-time.After(5 * time.Second):
		t.Fatal("the viewer was not disconnected")
	}
	if v.mu.Lock(); v.failure != "revoked" {
		t.Error("reason", v.failure)
	}
	v.mu.Unlock()
	if _, err := h.Answer(context.Background(), "two", "movie", "m", "v=0"); err != ErrUnknown {
		t.Fatal("still shared:", err)
	}
}

func TestRefusesBrokenOffersAndKeepsNoPlaceForThem(t *testing.T) {
	path := filepath.Join(t.TempDir(), "movie.mp4")
	os.WriteFile(path, []byte("movie"), 0o600)
	h, _ := host(t)
	h.Share("m", path)
	for range maxPeers + 2 {
		if _, err := h.Answer(context.Background(), "x", "movie", "m", "nonsense"); err != ErrOffer {
			t.Fatal(err)
		}
		if _, err := h.Answer(context.Background(), "x", "call", "", "v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\ns=-\r\nt=0 0\r\n"); err == nil {
			t.Fatal("a call without media was accepted")
		}
	}
}
