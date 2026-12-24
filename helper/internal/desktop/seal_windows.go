package desktop

import (
	"bytes"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Not a secret. It keeps other programs from opening the value by accident. Changing it makes
// every saved value unreadable.
var entropy = []byte("UsFlix/secret/v1")

// Seal protects data so that only this Windows user on this PC can open it.
func Seal(data []byte) ([]byte, error) {
	var out windows.DataBlob
	err := windows.CryptProtectData(blob(data), nil, blob(entropy), 0, nil,
		windows.CRYPTPROTECT_UI_FORBIDDEN, &out)
	return take(out, err, ErrFailed)
}

// Unseal opens what Seal returned.
func Unseal(sealed []byte) ([]byte, error) {
	var out windows.DataBlob
	err := windows.CryptUnprotectData(blob(sealed), nil, blob(entropy), 0, nil,
		windows.CRYPTPROTECT_UI_FORBIDDEN, &out)
	return take(out, err, ErrInvalid)
}

func blob(data []byte) *windows.DataBlob {
	if len(data) == 0 {
		// Windows refuses a nil pointer even for no bytes.
		return &windows.DataBlob{Data: new(byte)}
	}
	return &windows.DataBlob{Size: uint32(len(data)), Data: &data[0]}
}

func take(out windows.DataBlob, err, code error) ([]byte, error) {
	if err != nil {
		return nil, code
	}
	defer windows.LocalFree(windows.Handle(unsafe.Pointer(out.Data)))
	return bytes.Clone(unsafe.Slice(out.Data, out.Size)), nil
}
