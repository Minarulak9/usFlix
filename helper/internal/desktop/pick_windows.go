package desktop

import (
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	ole32            = windows.NewLazySystemDLL("ole32.dll")
	user32           = windows.NewLazySystemDLL("user32.dll")
	coCreateInstance = ole32.NewProc("CoCreateInstance")
	createWindow     = user32.NewProc("CreateWindowExW")
	destroyWindow    = user32.NewProc("DestroyWindow")
	showWindow       = user32.NewProc("ShowWindow")
	setForeground    = user32.NewProc("SetForegroundWindow")
	setDpiAwareness  = user32.NewProc("SetProcessDpiAwarenessContext")
	screenSize       = user32.NewProc("GetSystemMetrics")

	clsidFileOpenDialog = windows.GUID{Data1: 0xdc1c5a9c, Data2: 0xe88a, Data3: 0x4dde, Data4: [8]byte{0xa5, 0xa1, 0x60, 0xf8, 0x2a, 0x20, 0xae, 0xf7}}
	iidFileOpenDialog   = windows.GUID{Data1: 0xd57c7288, Data2: 0xd4ad, Data3: 0x4768, Data4: [8]byte{0xbe, 0x02, 0x9d, 0x96, 0x95, 0x32, 0xd9, 0x60}}
)

const (
	wsPopup       = 0x80000000
	wsExTopmost   = 0x00000008
	wsExAppWindow = 0x00040000

	// The process directory stays as it is, and the choice is left out of Windows' recent files.
	dialogOptions = 0x8 | // FOS_NOCHANGEDIR
		0x40 | // FOS_FORCEFILESYSTEM
		0x800 | // FOS_PATHMUSTEXIST
		0x1000 | // FOS_FILEMUSTEXIST
		0x2000000 // FOS_DONTADDTORECENT

	sigdnFileSysPath = 0x80058000
	cancelled        = 0x800704c7
)

// Positions in the COM method tables of IFileOpenDialog and IShellItem.
const (
	release            = 2
	dialogShow         = 3
	dialogSetFileTypes = 4
	dialogSetOptions   = 9
	dialogGetOptions   = 10
	dialogSetTitle     = 17
	dialogGetResult    = 20
	itemGetDisplayName = 5
)

type object struct{ methods *[32]uintptr }

// Arguments may point at Go variables. The directive keeps those in place during the call.
//
//go:uintptrescapes
func (o *object) call(method int, args ...uintptr) uint32 {
	all := append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)
	r, _, _ := syscall.SyscallN(o.methods[method], all...)
	return uint32(r)
}

func failed(result uint32) bool { return int32(result) < 0 }

type filter struct{ name, pattern *uint16 }

// Pick asks for one existing file with the standard Windows dialog. An empty answer never
// happens: closing the dialog is ErrCancelled.
func Pick(title string) (string, error) {
	name, err := windows.UTF16PtrFromString(title)
	if err != nil {
		return "", ErrInvalid
	}
	// The dialog, its owner window and COM all belong to one thread.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if setDpiAwareness.Find() == nil {
		// Per monitor, version 2. Without it Windows stretches the dialog on scaled screens.
		setDpiAwareness.Call(^uintptr(3))
	}
	if windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED|windows.COINIT_DISABLE_OLE1DDE) != nil {
		return "", ErrFailed
	}
	defer windows.CoUninitialize()

	var dialog *object
	r, _, _ := coCreateInstance.Call(uintptr(unsafe.Pointer(&clsidFileOpenDialog)), 0,
		windows.CLSCTX_INPROC_SERVER, uintptr(unsafe.Pointer(&iidFileOpenDialog)),
		uintptr(unsafe.Pointer(&dialog)))
	if failed(uint32(r)) {
		return "", ErrFailed
	}
	defer dialog.call(release)

	filters := []filter{
		{windows.StringToUTF16Ptr("Movies"), windows.StringToUTF16Ptr("*.mp4;*.m4v;*.mov;*.mkv;*.webm")},
		{windows.StringToUTF16Ptr("All files"), windows.StringToUTF16Ptr("*.*")},
	}
	var options uint32
	if failed(dialog.call(dialogGetOptions, uintptr(unsafe.Pointer(&options)))) ||
		failed(dialog.call(dialogSetOptions, uintptr(options|dialogOptions))) ||
		failed(dialog.call(dialogSetFileTypes, uintptr(len(filters)), uintptr(unsafe.Pointer(&filters[0])))) ||
		failed(dialog.call(dialogSetTitle, uintptr(unsafe.Pointer(name)))) {
		return "", ErrFailed
	}
	owner := openOwner(name)
	defer destroyWindow.Call(owner)
	switch r := dialog.call(dialogShow, owner); {
	case r == cancelled:
		return "", ErrCancelled
	case failed(r):
		return "", ErrFailed
	}

	var item *object
	if failed(dialog.call(dialogGetResult, uintptr(unsafe.Pointer(&item)))) {
		return "", ErrFailed
	}
	defer item.call(release)
	var path *uint16
	if failed(item.call(itemGetDisplayName, sigdnFileSysPath, uintptr(unsafe.Pointer(&path)))) {
		return "", ErrFailed
	}
	defer windows.CoTaskMemFree(unsafe.Pointer(path))
	return windows.UTF16PtrToString(path), nil
}

// A background process may not take the focus from the browser, so its dialog would open unseen
// behind it. A dialog stays above its owner, and this empty owner is above everything else.
// It also puts UsFlix in the taskbar.
func openOwner(title *uint16) uintptr {
	// The dialog opens at the corner of its owner, so this puts it near the middle.
	width, _, _ := screenSize.Call(0)
	height, _, _ := screenSize.Call(1)
	owner, _, _ := createWindow.Call(wsExTopmost|wsExAppWindow,
		uintptr(unsafe.Pointer(windows.StringToUTF16Ptr("STATIC"))), uintptr(unsafe.Pointer(title)),
		wsPopup, width/4, height/4, 0, 0, 0, 0, 0, 0)
	// Programs started with a hidden console have their first window hidden too, whatever they ask
	// for. The first call here uses that up, so the second one and the dialog are really shown.
	showWindow.Call(owner, windows.SW_SHOWNORMAL)
	showWindow.Call(owner, windows.SW_SHOWNORMAL)
	setForeground.Call(owner)
	return owner
}
