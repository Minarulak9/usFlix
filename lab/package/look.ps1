# Opens the setup prototype, walks through its pages and saves a picture of each one.
param([string]$Setup, [string]$Target, [string]$Out)
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rr, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] public static extern IntPtr PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowRgnBox(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, System.Text.StringBuilder s, int n);
  public delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr h, Each e, IntPtr p);
  public static string List(IntPtr top) {
    var o = new System.Text.StringBuilder();
    EnumChildWindows(top, (h, p) => {
      if (!IsWindowVisible(h)) return true;
      R r, g; GetWindowRect(h, out r); GetWindowRgnBox(h, out g);
      var c = new System.Text.StringBuilder(99); var t = new System.Text.StringBuilder(99);
      GetClassName(h, c, 99); GetWindowText(h, t, 99);
      o.AppendLine(GetDlgCtrlID(h) + " " + c + " '" + t + "' " + (r.Rr - r.L) + "x" + (r.B - r.T) + " shown " + (g.Rr - g.L) + "x" + (g.B - g.T));
      return true;
    }, IntPtr.Zero);
    return o.ToString();
  }
}
'@
[void][Win]::SetProcessDPIAware()
$p = Start-Process $Setup -ArgumentList "/D=$Target" -PassThru
try {
  for ($i = 0; $i -lt 100 -and $p.MainWindowTitle -ne 'UsFlix Setup'; $i++) { Start-Sleep -Milliseconds 100; $p.Refresh() }
  Start-Sleep -Milliseconds 700; $p.Refresh(); $h = $p.MainWindowHandle
  function Save-Window($name) {
    $r = New-Object Win+R; [void][Win]::GetWindowRect($h, [ref]$r)
    $b = New-Object Drawing.Bitmap ($r.Rr - $r.L), ($r.B - $r.T)
    # A picture of the screen, because a window's own copy ignores the shape of its buttons.
    [void][Win]::SetWindowPos($h, [IntPtr](-1), 0, 0, 0, 0, 0x13); Start-Sleep -Milliseconds 250
    $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($r.L, $r.T, 0, 0, $b.Size)
    $b.Save("$Out\$name.png"); $g.Dispose(); $b.Dispose()
  }
  function Push-Main { [void][Win]::PostMessage([Win]::GetDlgItem($h, 1), 0xF5, 0, 0) }
  Start-Sleep -Milliseconds 900; Save-Window 'setup-1'; [Win]::List($h)
  Push-Main; Start-Sleep -Milliseconds 350; Save-Window 'setup-2'
  # The last page is the only one where Cancel is hidden.
  for ($i = 0; $i -lt 600 -and [Win]::IsWindowVisible([Win]::GetDlgItem($h, 2)); $i++) { Start-Sleep -Milliseconds 100 }
  Start-Sleep -Milliseconds 500; Save-Window 'setup-3'
  Push-Main; [void]$p.WaitForExit(8000); "closed by itself: $($p.HasExited)"
} finally { if (-not $p.HasExited) { $p.Kill() } }
