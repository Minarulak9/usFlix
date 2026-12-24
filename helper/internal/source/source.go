// Package source reads one approved movie file without ever changing it.
package source

import (
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"os"
	"time"
)

// ChunkSize is the unit that is requested, verified and stored.
const ChunkSize = 1 << 20

var (
	ErrChanged = errors.New("source changed")
	ErrRange   = errors.New("chunk out of range")
	ErrEmpty   = errors.New("source is not a readable file")
)

type Source struct {
	file     *os.File
	size     int64
	modified time.Time
}

func Open(path string) (*Source, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err == nil && (!info.Mode().IsRegular() || info.Size() == 0) {
		err = ErrEmpty
	}
	if err != nil {
		file.Close()
		return nil, err
	}
	return &Source{file, info.Size(), info.ModTime()}, nil
}

func (s *Source) Size() int64 { return s.size }

func (s *Source) Chunks() int64 { return (s.size + ChunkSize - 1) / ChunkSize }

func (s *Source) Close() error { return s.file.Close() }

// ReadChunk fills buf, which must hold ChunkSize bytes, and returns the used part.
func (s *Source) ReadChunk(index uint32, buf []byte) ([]byte, error) {
	if int64(index) >= s.Chunks() {
		return nil, ErrRange
	}
	at := int64(index) * ChunkSize
	part := buf[:min(ChunkSize, s.size-at)]
	// ReadAt may report EOF together with the complete last chunk.
	if n, err := s.file.ReadAt(part, at); n < len(part) {
		if err == nil || errors.Is(err, io.EOF) {
			err = ErrChanged
		}
		return nil, err
	}
	// Checked after reading, so a chunk written to meanwhile is never sent.
	return part, s.unchanged()
}

// Digest identifies the whole file: the SHA-256 of all chunk SHA-256 values in order.
// Browsers cannot hash a stream, but they can check one chunk at a time against this.
func (s *Source) Digest(ctx context.Context) ([sha256.Size]byte, error) {
	var sum [sha256.Size]byte
	hash, buf := sha256.New(), make([]byte, ChunkSize)
	for i := range s.Chunks() {
		if err := ctx.Err(); err != nil {
			return sum, err
		}
		part, err := s.ReadChunk(uint32(i), buf)
		if err != nil {
			return sum, err
		}
		chunk := sha256.Sum256(part)
		hash.Write(chunk[:])
	}
	hash.Sum(sum[:0])
	return sum, nil
}

func (s *Source) unchanged() error {
	info, err := s.file.Stat()
	if err != nil {
		return err
	}
	if info.Size() != s.size || !info.ModTime().Equal(s.modified) {
		return ErrChanged
	}
	return nil
}
