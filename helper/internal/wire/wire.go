// Package wire defines the messages on the movie data channel. lab/shared/wire.ts is its twin.
package wire

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
)

const (
	// MaxMessage is the size every browser accepts, header included.
	MaxMessage = 16 << 10
	HeaderSize = 12
	MaxPayload = MaxMessage - HeaderSize
	// MaxWanted bounds how much one viewer can ask for before anything arrives.
	MaxWanted = 32

	kindData = 1
	kindEnd  = 2
)

var ErrRequest = errors.New("invalid request")

// Data writes one piece of a chunk into buf: kind, chunk index, offset inside the chunk, bytes.
func Data(buf []byte, index uint32, offset int, payload []byte) []byte {
	header(buf, kindData, index, uint32(offset))
	return buf[:HeaderSize+copy(buf[HeaderSize:], payload)]
}

// End closes a chunk with its length and SHA-256.
func End(buf []byte, index uint32, length int, sum [sha256.Size]byte) []byte {
	header(buf, kindEnd, index, uint32(length))
	return buf[:HeaderSize+copy(buf[HeaderSize:], sum[:])]
}

func header(buf []byte, kind byte, index, value uint32) {
	binary.BigEndian.PutUint32(buf, uint32(kind)<<24)
	binary.BigEndian.PutUint32(buf[4:], index)
	binary.BigEndian.PutUint32(buf[8:], value)
}

type Request struct {
	// Want adds chunks to the queue. Reset forgets everything not yet sent, for a seek.
	Type   string   `json:"t"`
	Chunks []uint32 `json:"chunks"`
}

func ParseRequest(text []byte) (Request, error) {
	var r Request
	if len(text) > 1024 || json.Unmarshal(text, &r) != nil {
		return r, ErrRequest
	}
	if (r.Type != "want" && r.Type != "reset") || len(r.Chunks) > MaxWanted {
		return r, ErrRequest
	}
	return r, nil
}

type Meta struct {
	Type  string `json:"t"`
	Size  int64  `json:"size"`
	Chunk int    `json:"chunk"`
}

type Digest struct {
	Type string `json:"t"`
	Hex  string `json:"sha256"`
}

type Failure struct {
	Type string `json:"t"`
	Code string `json:"code"`
}

func JSON(v any) string {
	text, _ := json.Marshal(v) // Only the plain structs above reach this.
	return string(text)
}
