// Installer QA: only the current process, only a private hidden desktop.
// Never activates a window or sends keyboard/mouse input to the user desktop.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class SetupDialogDriver {
  delegate bool EnumProc(IntPtr hwnd, IntPtr state);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr state);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc callback, IntPtr state);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", SetLastError=true)] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, string l);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(uint tid);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr obj, int index, StringBuilder data, int size, out int needed);
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
  static uint ownedPid;
  static string output, scenario, source;
  static HashSet<string> seen = new HashSet<string>();

  static string Caption(IntPtr h) {
    var s = new StringBuilder(4096); GetWindowText(h, s, s.Capacity); return s.ToString();
  }
  static string Class(IntPtr h) {
    var s = new StringBuilder(256); GetClassName(h, s, s.Capacity); return s.ToString();
  }
  static void Log(string text) { File.AppendAllText(Path.Combine(output, "dialogs.txt"), text + Environment.NewLine); }
  static void Click(IntPtr dialog, int id) {
    uint pid; GetWindowThreadProcessId(dialog, out pid);
    if (pid != ownedPid) throw new Exception("Refusing a window from another process");
    string label = id == 1 ? "OK" : id == 2 ? "Cancel" : id == 6 ? "Yes" : "No";
    IntPtr button = IntPtr.Zero;
    EnumChildWindows(dialog, delegate(IntPtr child, IntPtr state) {
      if (Class(child) == "Button" && Caption(child).Replace("&", "").Trim() == label) button = child;
      return true;
    }, IntPtr.Zero);
    if (button == IntPtr.Zero || !PostMessage(button, 0xf5 /* BM_CLICK */, IntPtr.Zero, IntPtr.Zero))
      throw new Exception("Cannot click dialog button " + id + "; handle=" + button + "; error=" + Marshal.GetLastWin32Error());
  }
  static void Capture(IntPtr h, string name) {
    Rect r; if (!GetWindowRect(h, out r)) throw new Exception("No dialog rectangle");
    int w = r.right-r.left, height = r.bottom-r.top;
    if (w < 10 || height < 10 || w > 4096 || height > 4096) throw new Exception("Invalid dialog size");
    using (var image = new Bitmap(w, height)) using (var graphics = Graphics.FromImage(image)) {
      IntPtr dc = graphics.GetHdc();
      bool ok;
      try { ok = PrintWindow(h, dc, 0); } finally { graphics.ReleaseHdc(dc); }
      if (!ok) throw new Exception("PrintWindow failed");
      image.Save(Path.Combine(output, name + ".png"), ImageFormat.Png);
    }
  }
  public static void Start(string mode, string folder, string dataSource) {
    RequirePrivateDesktop(); // Fail before the caller can create any dialog.
    ownedPid = (uint)Process.GetCurrentProcess().Id; scenario = mode; output = folder; source = dataSource;
    Directory.CreateDirectory(output);
    var thread = new Thread(Drive); thread.IsBackground = true; thread.SetApartmentState(ApartmentState.STA); thread.Start();
  }
  static void RequirePrivateDesktop() {
    var desktop = new StringBuilder(512); int needed;
    if (!GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 2, desktop, 1024, out needed) ||
        !desktop.ToString().StartsWith("SimGolfSetupQA-", StringComparison.Ordinal))
      throw new Exception("Not on the private setup QA desktop");
  }
  static void Drive() {
    try {
      var desktop = new StringBuilder(512); int needed;
      RequirePrivateDesktop();
      GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 2, desktop, 1024, out needed);
      Log("desktop=" + desktop + "; owned process=" + ownedPid);
      for (int attempt = 0; attempt < 1200; attempt++) {
        var windows = new List<IntPtr>();
        EnumWindows(delegate(IntPtr h, IntPtr state) {
          uint pid; GetWindowThreadProcessId(h, out pid);
          if (pid == ownedPid && IsWindowVisible(h) && Class(h) == "#32770") windows.Add(h);
          return true;
        }, IntPtr.Zero);
        foreach (IntPtr h in windows) {
          string title = Caption(h), text = title;
          EnumChildWindows(h, delegate(IntPtr child, IntPtr state) { text += "\n" + Caption(child); return true; }, IntPtr.Zero);
          string stage = null; int button = 0;
          if (text.Contains("This installs SimGolf Remastered")) { stage = "intro"; button = 1; }
          else if (text.Contains("Where should setup get your game files?")) {
            stage = "source-choice"; button = scenario == "cancel" ? 2 : scenario == "disc" ? 7 : 6;
          }
          else if (text.Contains("Choose the existing SimGolf folder")) { stage = "installed-folder-picker"; button = 1; }
          else if (title.Contains("Choose the SimGolf disc image")) { stage = "disc-file-picker"; button = 2; }
          else if (title.Contains("Choose the version 1.02 no-CD")) { stage = "nocd-file-picker"; button = 2; }
          else if (text.Contains("Start it now?")) { stage = "complete-no-launch"; button = 7; }
          else if (text.Contains("Setup was cancelled.")) { stage = "cancel-message"; button = 1; }
          if (stage != null && seen.Add(stage)) {
            if (stage == "installed-folder-picker") {
              // Browse-for-folder selection stays inside this owned modal dialog.
              SendMessage(h, 0x467 /* BFFM_SETSELECTIONW */, new IntPtr(1), source);
            }
            Thread.Sleep(200); Capture(h, stage);
            // File pickers can contain profile names. Record only their fixed caption.
            string summary = stage.EndsWith("picker", StringComparison.Ordinal) ? title : text.Replace('\n','|');
            Log("stage=" + stage + "; button=" + button + "; text=" + summary);
            Click(h, button);
          }
        }
        Thread.Sleep(50);
      }
      throw new Exception("Dialog driver timed out");
    } catch (Exception e) { Log("FAIL: " + e.Message); Environment.Exit(99); }
  }
}
