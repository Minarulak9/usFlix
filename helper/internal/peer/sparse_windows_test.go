package peer

import (
	"os"
	"testing"

	"golang.org/x/sys/windows"
)

// sparse creates a file of any size that takes almost no space on the disk.
func sparse(t *testing.T, path string, size int64, marks map[int64][]byte) {
	t.Helper()
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var n uint32
	const setSparse = 0x900C4
	if err := windows.DeviceIoControl(windows.Handle(f.Fd()), setSparse, nil, 0, nil, 0, &n, nil); err != nil {
		t.Skip("this disk cannot hold sparse files:", err)
	}
	if err := f.Truncate(size); err != nil {
		t.Fatal(err)
	}
	for at, data := range marks {
		if _, err := f.WriteAt(data, at); err != nil {
			t.Fatal(err)
		}
	}
}
