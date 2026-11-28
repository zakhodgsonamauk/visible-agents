Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class VaWin {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static string List() { var sb = new StringBuilder(); EnumWindows((h, l) => { var c = new StringBuilder(256); GetClassName(h, c, 256);
    if (c.ToString() == "CASCADIA_HOSTING_WINDOW_CLASS" && IsWindowVisible(h)) { var t = new StringBuilder(512); GetWindowText(h, t, 512); sb.AppendLine(t.ToString()); } return true; }, IntPtr.Zero); return sb.ToString(); }
}
"@
[VaWin]::List()
