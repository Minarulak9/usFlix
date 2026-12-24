// Package desktop holds the one-shot commands that need Windows itself: choosing a file and
// protecting a small secret for the current user.
package desktop

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
)

// MaxSecret is the largest secret that seal accepts.
const MaxSecret = 4 << 10

// A sealed secret is a little larger than the original, and base64 adds a third.
const maxSealed = 2 * MaxSecret

// Every error is a short code that is safe to print. None carries input or a path.
var (
	ErrUnsupported = errors.New("unsupported")
	ErrCancelled   = errors.New("cancelled")
	ErrTooLarge    = errors.New("oversize")
	ErrInvalid     = errors.New("invalid")
	ErrFailed      = errors.New("failed")
)

// Run executes one command and returns the exit code of the process.
func Run(args []string, in io.Reader, out, errs io.Writer) int {
	var err error
	switch args[0] {
	case "pick":
		return runPick(args[1:], in, out)
	case "seal":
		err = seal(in, out)
	case "unseal":
		err = unseal(in, out)
	default:
		err = ErrInvalid
	}
	if err != nil {
		fmt.Fprintln(errs, err)
		return 1
	}
	return 0
}

func runPick(args []string, in io.Reader, out io.Writer) int {
	title := "Choose a movie"
	if len(args) > 0 && args[0] != "" {
		title = args[0]
	}
	// The input closes when the owner goes away. Exiting takes the open dialog with it.
	go func() {
		_, _ = io.Copy(io.Discard, in)
		os.Exit(1)
	}()
	var answer struct {
		Path      string `json:"path,omitempty"`
		Cancelled bool   `json:"cancelled,omitempty"`
		Error     string `json:"error,omitempty"`
	}
	path, err := Pick(title)
	switch {
	case err == nil:
		answer.Path = path
	case errors.Is(err, ErrCancelled):
		answer.Cancelled = true
	default:
		answer.Error = err.Error()
	}
	if json.NewEncoder(out).Encode(answer) != nil || answer.Error != "" {
		return 1
	}
	return 0
}

func seal(in io.Reader, out io.Writer) error {
	secret, err := readAll(in, MaxSecret)
	if err != nil {
		return err
	}
	sealed, err := Seal(secret)
	if err != nil {
		return err
	}
	return write(out, []byte(base64.StdEncoding.EncodeToString(sealed)))
}

func unseal(in io.Reader, out io.Writer) error {
	text, err := readAll(in, maxSealed)
	if err != nil {
		return err
	}
	sealed, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(text)))
	if err != nil || len(sealed) == 0 {
		return ErrInvalid
	}
	secret, err := Unseal(sealed)
	if err != nil {
		return err
	}
	return write(out, secret)
}

func readAll(in io.Reader, most int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(in, most+1))
	if err != nil {
		return nil, ErrFailed
	}
	if int64(len(data)) > most {
		return nil, ErrTooLarge
	}
	return data, nil
}

func write(out io.Writer, data []byte) error {
	if _, err := out.Write(data); err != nil {
		return ErrFailed
	}
	return nil
}
