// Package peer owns the direct WebRTC connections between this PC and the viewers.
package peer

import (
	"context"
	"encoding/hex"
	"errors"
	"net"
	"sync"
	"time"

	"github.com/pion/interceptor"
	"github.com/pion/webrtc/v4"
	"golang.org/x/time/rate"

	"usflix/helper/internal/source"
	"usflix/helper/internal/wire"
)

const (
	maxPeers      = 16
	gatherTimeout = 5 * time.Second
	openTimeout   = 25 * time.Second
)

var (
	ErrBusy    = errors.New("busy")
	ErrUnknown = errors.New("unknown")
	ErrOffer   = errors.New("invalid offer")
	ErrTaken   = errors.New("taken")
)

// Event is reported to the owner. It never contains an address, a path or an SDP secret.
type Event struct {
	Name     string `json:"ev"`
	Peer     string `json:"peer,omitempty"`
	Movie    string `json:"movie,omitempty"`
	State    string `json:"state,omitempty"`
	Code     string `json:"code,omitempty"`
	Sent     int64  `json:"sent,omitempty"`
	Route    *Route `json:"route,omitempty"`
	SHA256   string `json:"sha256,omitempty"`
	SetupMS  int64  `json:"setupMs,omitempty"`
	Kind     string `json:"kind,omitempty"`
	Forwards uint64 `json:"packets,omitempty"`
}

// Route says what kind of path was chosen without saying where it leads.
type Route struct {
	Local    string `json:"local"`
	Remote   string `json:"remote"`
	Protocol string `json:"protocol"`
	Family   string `json:"family"`
	Scope    string `json:"scope"`
}

type movie struct {
	source *source.Source
	cancel context.CancelFunc
	ctx    context.Context
	done   sync.WaitGroup

	mu     sync.Mutex
	digest string
	ready  chan struct{}
}

type Host struct {
	api    *webrtc.API
	report func(Event)
	limit  *rate.Limiter
	group  *group

	mu     sync.Mutex
	movies map[string]*movie
	peers  map[string]*connection
	closed bool
}

type Options struct {
	// Loopback also offers 127.0.0.1. Only tests on one machine without a network need it.
	Loopback bool
}

func NewHost(report func(Event), options Options) (*Host, error) {
	media := &webrtc.MediaEngine{}
	if err := registerCodecs(media); err != nil {
		return nil, err
	}
	registry := &interceptor.Registry{}
	if err := webrtc.RegisterDefaultInterceptors(media, registry); err != nil {
		return nil, err
	}
	settings := webrtc.SettingEngine{}
	settings.SetICETimeouts(5*time.Second, 15*time.Second, 2*time.Second)
	// A busy computer drops packets. The usual one-second minimum then turns every lost burst
	// into a visible pause. This stays above a slow round trip plus a delayed answer (200 ms).
	settings.SetSCTPRTOMin(500 * time.Millisecond)
	settings.SetSCTPRTOMax(5 * time.Second)
	settings.SetIncludeLoopbackCandidate(options.Loopback)
	return &Host{
		api: webrtc.NewAPI(
			webrtc.WithMediaEngine(media),
			webrtc.WithInterceptorRegistry(registry),
			webrtc.WithSettingEngine(settings),
		),
		report: report,
		limit:  rate.NewLimiter(rate.Inf, 4*wire.MaxMessage),
		group:  &group{},
		movies: map[string]*movie{},
		peers:  map[string]*connection{},
	}, nil
}

// SetLimit caps the total upload of all viewers in bytes per second. Zero removes the cap.
func (h *Host) SetLimit(bytesPerSecond int64) {
	if bytesPerSecond <= 0 {
		h.limit.SetLimit(rate.Inf)
	} else {
		h.limit.SetLimit(rate.Limit(bytesPerSecond))
	}
}

func (h *Host) Share(id, path string) (int64, error) {
	src, err := source.Open(path)
	if err != nil {
		return 0, err
	}
	m := &movie{source: src, ready: make(chan struct{})}
	m.ctx, m.cancel = context.WithCancel(context.Background())
	h.mu.Lock()
	if h.closed || h.movies[id] != nil {
		h.mu.Unlock()
		m.cancel()
		src.Close()
		return 0, ErrTaken
	}
	h.movies[id] = m
	m.done.Add(1)
	h.mu.Unlock()
	go h.hash(id, m)
	return src.Size(), nil
}

// The complete digest takes a while for a large file, so sending starts without it.
func (h *Host) hash(id string, m *movie) {
	defer m.done.Done()
	sum, err := m.source.Digest(m.ctx)
	if m.ctx.Err() != nil {
		return
	}
	if err != nil {
		h.report(Event{Name: "error", Movie: id, Code: codeOf(err)})
		return
	}
	m.mu.Lock()
	m.digest = hex.EncodeToString(sum[:])
	m.mu.Unlock()
	close(m.ready)
	h.report(Event{Name: "digest", Movie: id, SHA256: hex.EncodeToString(sum[:])})
}

// Unshare withdraws a movie: its transfers stop before the file is released.
func (h *Host) Unshare(id string) error {
	h.mu.Lock()
	m := h.movies[id]
	delete(h.movies, id)
	if m != nil {
		// Under the lock, so no transfer can begin between this and the wait below.
		m.cancel()
	}
	h.mu.Unlock()
	if m == nil {
		return ErrUnknown
	}
	m.done.Wait()
	return m.source.Close()
}

// Answer accepts an offer whose candidates are already included. A movie connection is about one
// movie, a call connection about one person.
func (h *Host) Answer(ctx context.Context, id, kind, about, sdp string) (string, error) {
	c := &connection{id: id, kind: kind, about: about, host: h, started: time.Now()}
	c.ctx, c.cancel = context.WithCancel(context.Background())
	h.mu.Lock()
	switch {
	case h.closed || len(h.peers) >= maxPeers:
		h.mu.Unlock()
		c.cancel()
		return "", ErrBusy
	case h.peers[id] != nil:
		h.mu.Unlock()
		c.cancel()
		return "", ErrTaken
	}
	if kind == "movie" {
		if c.movie = h.movies[about]; c.movie == nil {
			h.mu.Unlock()
			c.cancel()
			return "", ErrUnknown
		}
	}
	h.peers[id] = c
	h.mu.Unlock()
	answer, err := c.answer(ctx, sdp)
	if err != nil {
		c.close("failed")
	}
	return answer, err
}

func (h *Host) Close(id string) error {
	h.mu.Lock()
	c := h.peers[id]
	h.mu.Unlock()
	if c == nil {
		return ErrUnknown
	}
	c.close("closed")
	return nil
}

// Shutdown ends every connection and file. The host cannot be used afterwards.
func (h *Host) Shutdown() {
	h.mu.Lock()
	h.closed = true
	var peers []*connection
	for _, c := range h.peers {
		peers = append(peers, c)
	}
	var movies []string
	for id := range h.movies {
		movies = append(movies, id)
	}
	h.mu.Unlock()
	var all sync.WaitGroup
	for _, c := range peers {
		all.Go(func() { c.close("closed") })
	}
	all.Wait()
	for _, id := range movies {
		_ = h.Unshare(id)
	}
}

func (h *Host) forget(c *connection) {
	h.mu.Lock()
	if h.peers[c.id] == c {
		delete(h.peers, c.id)
	}
	h.mu.Unlock()
}

func routeOf(pair *webrtc.ICECandidatePair) *Route {
	r := &Route{
		Local: pair.Local.Typ.String(), Remote: pair.Remote.Typ.String(),
		Protocol: pair.Local.Protocol.String(), Family: "ipv6", Scope: "public",
	}
	ip := net.ParseIP(pair.Remote.Address)
	if ip == nil {
		r.Family, r.Scope = "unknown", "unknown"
		return r
	}
	if ip.To4() != nil {
		r.Family = "ipv4"
	}
	if own := net.ParseIP(pair.Local.Address); ip.IsLoopback() || ip.Equal(own) {
		r.Scope = "same computer"
	} else if ip.IsPrivate() || ip.IsLinkLocalUnicast() {
		r.Scope = "private network"
	}
	return r
}

func codeOf(err error) string {
	for known, code := range map[error]string{
		source.ErrChanged: "changed", source.ErrRange: "invalid", source.ErrEmpty: "unreadable",
		wire.ErrRequest: "invalid", ErrBusy: "busy", ErrUnknown: "unknown",
		ErrOffer: "offer", ErrTaken: "taken", context.Canceled: "revoked",
	} {
		if errors.Is(err, known) {
			return code
		}
	}
	return "failed"
}

// Code turns an error into a fixed word, because system messages can contain a file path.
func Code(err error) string { return codeOf(err) }
