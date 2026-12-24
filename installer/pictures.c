// A small part of the setup program, for what NSIS cannot do itself: the pictures on the left,
// which change softly while files are copied, and a Cancel button that works during copying.
// It never touches files, the registry or the network.
#define UNICODE
#define _UNICODE
#define COBJMACROS
#include <windows.h>
#include <commctrl.h>
#include <ole2.h>
#include <olectl.h>

enum { SLIDES = 4, ROTATE = 1, FADE = 2, WATCH = 3, PREVIOUS = 101, NEXT = 102 };
#define ROTATE_MS 6500
#define FADE_MS 550

// What NSIS hands over with every call.
typedef struct stack { struct stack *next; WCHAR text[1]; } stack;
typedef UINT_PTR (*callback)(int);
typedef struct {
  int *flags;
  int (__stdcall *run)(int, HWND);
  void *check;
  int (__stdcall *keep)(HMODULE, callback);
} extra;

static HINSTANCE self;
static HWND window, setup, arrows[2], hot, bar, percent;
static HBITMAP art[SLIDES], arrow[2];
static int width, height, size, now, before, fading, rotating, calm;
static DWORD since;
static WNDPROC setupProc, buttonProc, copyProc;
static extra nsis;
static int failed;
static volatile LONG running, asking, stopped;

static const WCHAR *captions[SLIDES] = {
  L"Movie night, from anywhere. Watch the same scene at the same time, even when you\x2019re miles apart.",
  L"An invitation just for friends. Share a private link and PIN. Lock the room once everyone is in.",
  L"Start watching as it downloads. On supported devices, play once enough of the movie has buffered.",
  L"Hear every laugh. Join when you like. Talk over a favorite scene or just watch. You decide when to join a call.",
};

static UINT_PTR stay(int message) { (void)message; return 0; }

static BOOL pop(stack **top, WCHAR *to, int max) {
  stack *first = top ? *top : NULL;
  if (!first) return FALSE;
  lstrcpynW(to, first->text, max);
  *top = first->next;
  GlobalFree(first);
  return TRUE;
}
static void push(stack **top, const WCHAR *text, int max) {
  stack *item = GlobalAlloc(GPTR, sizeof(stack) + max * sizeof(WCHAR));
  if (!item) return;
  lstrcpynW(item->text, text, max);
  item->next = *top;
  *top = item;
}
static int number(const WCHAR *text) {
  int n = 0;
  while (*text >= '0' && *text <= '9') n = n * 10 + *text++ - '0';
  return n;
}

// Reads a JPEG and brings it to the size of the window.
static HBITMAP load(WCHAR *path) {
  IPicture *picture = NULL;
  HBITMAP result = NULL;
  OLE_HANDLE handle = 0;
  if (FAILED(OleLoadPicturePath(path, NULL, 0, 0, &IID_IPicture, (void **)&picture)) || !picture) return NULL;
  if (SUCCEEDED(IPicture_get_Handle(picture, &handle))) {
    HDC screen = GetDC(NULL), from = CreateCompatibleDC(screen), to = CreateCompatibleDC(screen);
    BITMAP info;
    GetObjectW((HBITMAP)(UINT_PTR)handle, sizeof info, &info);
    result = CreateCompatibleBitmap(screen, width, height);
    HGDIOBJ a = SelectObject(from, (HBITMAP)(UINT_PTR)handle), b = SelectObject(to, result);
    SetStretchBltMode(to, HALFTONE);
    StretchBlt(to, 0, 0, width, height, from, 0, 0, info.bmWidth, info.bmHeight, SRCCOPY);
    SelectObject(from, a);
    SelectObject(to, b);
    DeleteDC(from);
    DeleteDC(to);
    ReleaseDC(NULL, screen);
  }
  IPicture_Release(picture);
  return result;
}

static void picture(HDC to, HDC from, int which, BYTE strength) {
  BLENDFUNCTION mix = {AC_SRC_OVER, 0, strength, 0};
  if (!art[which]) return;
  HGDIOBJ old = SelectObject(from, art[which]);
  if (strength == 255) BitBlt(to, 0, 0, width, height, from, 0, 0, SRCCOPY);
  else AlphaBlend(to, 0, 0, width, height, from, 0, 0, width, height, mix);
  SelectObject(from, old);
}
static BYTE strength(void) {
  DWORD gone = GetTickCount() - since;
  return !fading || gone >= FADE_MS ? 255 : (BYTE)(gone * 255 / FADE_MS);
}
// Everything is put together first, so nothing flickers.
static void paint(HDC to, int x, int y, int w, int h, int button, UINT state) {
  HDC all = CreateCompatibleDC(to), from = CreateCompatibleDC(to);
  HBITMAP sheet = CreateCompatibleBitmap(to, width, height);
  HGDIOBJ old = SelectObject(all, sheet);
  BYTE part = strength();
  if (part < 255) picture(all, from, before, 255);
  picture(all, from, now, part);
  if (button >= 0 && arrow[button]) {
    BLENDFUNCTION mix = {AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
    int look = state & ODS_SELECTED ? 2 : state & ODS_FOCUS && !(state & ODS_NOFOCUSRECT) ? 4 : hot == arrows[button] ? 1 : 0;
    HGDIOBJ was = SelectObject(from, arrow[button]);
    AlphaBlend(all, x, y, w, h, from, look * size, 0, size, size, mix);
    SelectObject(from, was);
  }
  BitBlt(to, 0, 0, w, h, all, x, y, SRCCOPY);
  SelectObject(all, old);
  DeleteObject(sheet);
  DeleteDC(from);
  DeleteDC(all);
}
static void redraw(void) {
  InvalidateRect(window, NULL, FALSE);
  InvalidateRect(arrows[0], NULL, FALSE);
  InvalidateRect(arrows[1], NULL, FALSE);
}
static void go(int to) {
  to = (to + SLIDES) % SLIDES;
  if (to == now) return;
  before = now;
  now = to;
  SetWindowTextW(window, captions[now]);
  if (!calm) {
    fading = 1;
    since = GetTickCount();
    SetTimer(window, FADE, 15, NULL);
  }
  // The next automatic change waits its full time again.
  if (rotating) SetTimer(window, ROTATE, ROTATE_MS, NULL);
  redraw();
}

static LRESULT CALLBACK arrowProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (m == WM_MOUSEMOVE && hot != h) {
    TRACKMOUSEEVENT watch = {sizeof watch, TME_LEAVE, h, 0};
    hot = h;
    TrackMouseEvent(&watch);
    InvalidateRect(h, NULL, FALSE);
  }
  if (m == WM_MOUSELEAVE) {
    hot = NULL;
    InvalidateRect(h, NULL, FALSE);
  }
  if (m == WM_ERASEBKGND) return 1;
  return CallWindowProcW(buttonProc, h, m, w, l);
}
static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
  switch (m) {
    case WM_ERASEBKGND:
      return 1;
    case WM_PAINT: {
      PAINTSTRUCT p;
      HDC to = BeginPaint(h, &p);
      paint(to, 0, 0, width, height, -1, 0);
      EndPaint(h, &p);
      return 0;
    }
    case WM_DRAWITEM: {
      DRAWITEMSTRUCT *d = (DRAWITEMSTRUCT *)l;
      RECT r;
      GetWindowRect(d->hwndItem, &r);
      MapWindowPoints(NULL, h, (POINT *)&r, 2);
      paint(d->hDC, r.left, r.top, r.right - r.left, r.bottom - r.top, d->CtlID == NEXT, d->itemState);
      return TRUE;
    }
    case WM_COMMAND:
      if (HIWORD(w) == BN_CLICKED) go(now + (LOWORD(w) == NEXT ? 1 : -1));
      return 0;
    case WM_TIMER:
      if (w == ROTATE) go(now + 1);
      if (w == FADE) {
        if (strength() == 255) {
          fading = 0;
          KillTimer(h, FADE);
        }
        redraw();
      }
      if (w == WATCH && bar) {
        WCHAR text[16];
        int max = (int)SendMessageW(bar, PBM_GETRANGE, FALSE, 0),
            at = (int)SendMessageW(bar, PBM_GETPOS, 0, 0);
        wsprintfW(text, L"%d%%", max > 0 ? MulDiv(at, 100, max) : 0);
        WCHAR shown[16];
        GetWindowTextW(percent, shown, 16);
        if (lstrcmpW(shown, text)) SetWindowTextW(percent, text);
      }
      return 0;
    case WM_DESTROY:
      for (int i = 0; i < SLIDES; i++) if (art[i]) DeleteObject(art[i]);
      for (int i = 0; i < 2; i++) if (arrow[i]) DeleteObject(arrow[i]);
      window = NULL;
  }
  return DefWindowProcW(h, m, w, l);
}

// NSIS ignores Cancel and the close box while it copies. Here both ask first.
static LRESULT CALLBACK whileCopying(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (running && (m == WM_CLOSE || (m == WM_COMMAND && LOWORD(w) == IDCANCEL))) {
    if (InterlockedExchange(&asking, 1)) return 0;
    if (!stopped &&
        MessageBoxW(h, L"Stop the installation? Everything copied so far is removed again.", L"UsFlix Setup",
                    MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) == IDYES) {
      stopped = 1;
      EnableWindow(GetDlgItem(h, IDCANCEL), FALSE);
    }
    asking = 0;
    return 0;
  }
  return CallWindowProcW(setupProc, h, m, w, l);
}

// NSIS says when it is done. Its own function for failures runs only once the window closes, and
// the person should see what happened at once.
static LRESULT CALLBACK copying(HWND h, UINT m, WPARAM w, LPARAM l) {
  LRESULT result = CallWindowProcW(copyProc, h, m, w, l);
  if (m == WM_USER + 4 && nsis.flags[3] && failed) {
    int function = failed - 1;
    failed = running = 0;
    nsis.run(function, NULL);
  }
  return result;
}

#define CALLED __declspec(dllexport) void __cdecl
#define FROM_NSIS HWND parent, int max, WCHAR *vars, stack **top, extra *more
#define KEEP (void)parent, (void)max, (void)vars, (void)top, more->keep(self, stay)

// Start <folder> <scale>
CALLED Start(FROM_NSIS) {
  WCHAR folder[MAX_PATH], text[32], path[MAX_PATH + 40];
  BOOL animated = TRUE;
  WNDCLASSW kind = {0};
  KEEP;
  if (!pop(top, folder, MAX_PATH) || !pop(top, text, 32) || window) return;
  int scale = number(text);
  setup = parent;
  width = 535 * scale / 96;
  height = 594 * scale / 96;
  size = 34 * scale / 96;
  SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION, 0, &animated, 0);
  calm = !animated;
  for (int i = 0; i < SLIDES; i++) {
    wsprintfW(path, L"%s\\art%d-%d.jpg", folder, i + 1, scale);
    art[i] = load(path);
  }
  for (int i = 0; i < 2; i++) {
    wsprintfW(path, L"%s\\%s%d.bmp", folder, i ? L"next" : L"previous", scale);
    arrow[i] = LoadImageW(NULL, path, IMAGE_BITMAP, 0, 0, LR_LOADFROMFILE | LR_CREATEDIBSECTION);
  }
  kind.lpfnWndProc = proc;
  kind.hInstance = self;
  kind.hCursor = LoadCursor(NULL, IDC_ARROW);
  kind.lpszClassName = L"UsFlixPictures";
  RegisterClassW(&kind);
  window = CreateWindowExW(WS_EX_CONTROLPARENT, kind.lpszClassName, captions[0],
                           WS_CHILD | WS_VISIBLE | WS_CLIPCHILDREN | WS_CLIPSIBLINGS, 0, 0, width, height, parent,
                           NULL, self, NULL);
  for (int i = 0; i < 2; i++) {
    arrows[i] = CreateWindowExW(0, L"BUTTON", i ? L"Next picture" : L"Previous picture",
                                WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_OWNERDRAW,
                                (421 + i * 42) * scale / 96, 534 * scale / 96, size, size, window,
                                (HMENU)(UINT_PTR)(PREVIOUS + i), self, NULL);
    buttonProc = (WNDPROC)SetWindowLongPtrW(arrows[i], GWLP_WNDPROC, (LONG_PTR)arrowProc);
  }
  setupProc = (WNDPROC)SetWindowLongPtrW(parent, GWLP_WNDPROC, (LONG_PTR)whileCopying);
}
// Show <1 to 4>
CALLED Show(FROM_NSIS) {
  WCHAR text[32];
  KEEP;
  if (pop(top, text, 32) && window) go(number(text) - 1);
}
// Run <progress bar> <text for the percentage> <function for a failure>, when copying begins
CALLED Run(FROM_NSIS) {
  WCHAR a[32], b[32], c[32];
  KEEP;
  if (!pop(top, a, 32) || !pop(top, b, 32) || !pop(top, c, 32) || !window) return;
  bar = (HWND)(UINT_PTR)number(a);
  percent = (HWND)(UINT_PTR)number(b);
  failed = number(c);
  nsis = *more;
  copyProc = (WNDPROC)SetWindowLongPtrW(GetParent(bar), GWLP_WNDPROC, (LONG_PTR)copying);
  running = 1;
  SetTimer(window, WATCH, 100, NULL);
  if (!calm) {
    rotating = 1;
    SetTimer(window, ROTATE, ROTATE_MS, NULL);
  }
}
// Pushes 1 when the person chose to stop. An open question is waited for.
CALLED Stopped(FROM_NSIS) {
  KEEP;
  while (asking) Sleep(50);
  push(top, stopped ? L"1" : L"0", max);
}
// From here on it is too late to stop.
CALLED Finish(FROM_NSIS) {
  KEEP;
  while (asking) Sleep(50);
  running = 0;
  if (setup) EnableWindow(GetDlgItem(setup, IDCANCEL), FALSE);
  push(top, stopped ? L"1" : L"0", max);
}
// Rest, when copying is over
CALLED Rest(FROM_NSIS) {
  KEEP;
  running = rotating = 0;
  bar = NULL;
  if (window) KillTimer(window, ROTATE), KillTimer(window, WATCH);
}

BOOL WINAPI DllMain(HINSTANCE h, DWORD why, LPVOID more) {
  (void)more;
  if (why == DLL_PROCESS_ATTACH) self = h;
  return TRUE;
}
