package source

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func file(t *testing.T, data []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "фильм ❤.mp4")
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func digest(data []byte) [32]byte {
	var sums []byte
	for len(data) > 0 {
		n := min(ChunkSize, len(data))
		sum := sha256.Sum256(data[:n])
		sums, data = append(sums, sum[:]...), data[n:]
	}
	return sha256.Sum256(sums)
}

func open(t *testing.T, path string) *Source {
	t.Helper()
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func TestChunksRebuildTheFile(t *testing.T) {
	for _, size := range []int{1, ChunkSize - 1, ChunkSize, ChunkSize + 1, 3*ChunkSize + 77} {
		data := make([]byte, size)
		for i := range data {
			data[i] = byte(i * 31 >> 3)
		}
		s := open(t, file(t, data))
		var got []byte
		buf := make([]byte, ChunkSize)
		for i := range s.Chunks() {
			part, err := s.ReadChunk(uint32(i), buf)
			if err != nil {
				t.Fatal(size, i, err)
			}
			got = append(got, part...)
		}
		if !bytes.Equal(got, data) {
			t.Fatal("different bytes for size", size)
		}
		if sum, err := s.Digest(context.Background()); err != nil || sum != digest(data) {
			t.Fatal("digest", size, err)
		}
		if _, err := s.ReadChunk(uint32(s.Chunks()), buf); !errors.Is(err, ErrRange) {
			t.Fatal("past the end:", err)
		}
	}
}

func TestRejectsWhatIsNotAMovieFile(t *testing.T) {
	if _, err := Open(t.TempDir()); err == nil {
		t.Fatal("opened a folder")
	}
	if _, err := Open(file(t, nil)); !errors.Is(err, ErrEmpty) {
		t.Fatal("opened an empty file:", err)
	}
}

func TestNoticesAChangedFile(t *testing.T) {
	path := file(t, make([]byte, 2*ChunkSize))
	s := open(t, path)
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_APPEND, 0)
	if err != nil {
		t.Fatal(err)
	}
	f.Write([]byte("more"))
	f.Close()
	if _, err := s.ReadChunk(0, make([]byte, ChunkSize)); !errors.Is(err, ErrChanged) {
		t.Fatal("not noticed:", err)
	}
}
