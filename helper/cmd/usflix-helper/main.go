// The UsFlix helper sends the selected movie directly to approved viewers.
//
// It is controlled only by the process that started it, with one JSON object per line on
// standard input. It opens no control port, and it exits when that input closes.
//
// With an argument it does one small job for the desktop instead, and then ends:
//
//	usflix-helper pick [title]   choose a movie in the Windows file dialog
//	usflix-helper seal           protect a secret from standard input for this Windows user
//	usflix-helper unseal         open it again
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"os"
	"sync"

	"usflix/helper/internal/desktop"
	"usflix/helper/internal/peer"
)

const maxLine = 256 << 10

type command struct {
	ID    int    `json:"id"`
	Op    string `json:"op"`
	Peer  string `json:"peer"`
	Kind  string `json:"kind"`
	Movie string `json:"movie"`
	Path  string `json:"path"`
	SDP   string `json:"sdp"`
	Limit int64  `json:"limit"`
}

type reply struct {
	ID    int    `json:"id"`
	OK    bool   `json:"ok"`
	Code  string `json:"code,omitempty"`
	SDP   string `json:"sdp,omitempty"`
	Bytes int64  `json:"bytes,omitempty"`
}

func main() {
	if len(os.Args) > 1 {
		os.Exit(desktop.Run(os.Args[1:], os.Stdin, os.Stdout, os.Stderr))
	}
	var mu sync.Mutex
	out := json.NewEncoder(os.Stdout)
	write := func(v any) {
		mu.Lock()
		defer mu.Unlock()
		// The owner is gone if this fails, and the closed input ends the loop below.
		_ = out.Encode(v)
	}
	host, err := peer.NewHost(
		func(e peer.Event) { write(e) },
		peer.Options{Loopback: os.Getenv("USFLIX_HELPER_LOOPBACK") == "1"},
	)
	if err != nil {
		os.Exit(1)
	}
	ctx, cancel := context.WithCancel(context.Background())
	write(peer.Event{Name: "ready"})

	var pending sync.WaitGroup
	lines := bufio.NewScanner(os.Stdin)
	lines.Buffer(make([]byte, 0, 64<<10), maxLine)
	for lines.Scan() {
		var c command
		if json.Unmarshal(lines.Bytes(), &c) != nil {
			write(reply{Code: "invalid"})
			continue
		}
		// Only answering waits for the network, so only it runs beside the others.
		if c.Op == "answer" {
			pending.Go(func() { write(run(ctx, host, c)) })
		} else {
			write(run(ctx, host, c))
		}
	}
	cancel()
	host.Shutdown()
	pending.Wait()
}

func run(ctx context.Context, host *peer.Host, c command) reply {
	r := reply{ID: c.ID}
	var err error
	switch {
	case c.Op == "share" && c.Movie != "":
		r.Bytes, err = host.Share(c.Movie, c.Path)
	case c.Op == "unshare":
		err = host.Unshare(c.Movie)
	case c.Op == "answer" && c.Peer != "" && (c.Kind == "movie" || c.Kind == "call"):
		r.SDP, err = host.Answer(ctx, c.Peer, c.Kind, c.Movie, c.SDP)
	case c.Op == "close":
		err = host.Close(c.Peer)
	case c.Op == "limit":
		host.SetLimit(c.Limit)
	default:
		r.Code = "invalid"
		return r
	}
	if err != nil {
		r.Code = peer.Code(err)
		return r
	}
	r.OK = true
	return r
}
