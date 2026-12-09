param([Parameter(Mandatory=$true)][int]$GamePid,
      [Parameter(Mandatory=$true)][string]$Desktop,
      [ValidateSet('maximize','restore','inspect')][string]$Action)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class WindowCommand {
  public delegate bool EnumProc(IntPtr w, IntPtr p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr OpenDesktopW(string n, uint f, bool inherit, uint access);
  [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr d);
  [DllImport("user32.dll")] public static extern bool EnumDesktopWindows(IntPtr d, EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr w, System.Text.StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr w);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left,top,right,bottom; }
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr w, out Rect rect);
  [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr w, uint msg, IntPtr wp, IntPtr lp);
  public static IntPtr Find(IntPtr desktop, uint pid) {
    IntPtr found=IntPtr.Zero;
    EnumDesktopWindows(desktop, (w,p)=>{ uint owner; GetWindowThreadProcessId(w,out owner); var cls=new System.Text.StringBuilder(256); GetClassNameW(w,cls,256); if(owner==pid && IsWindowVisible(w) && cls.ToString()=="SDL_app") {found=w; return false;} return true;}, IntPtr.Zero);
    return found;
  }
}
'@
$desk = [WindowCommand]::OpenDesktopW($Desktop,0,$false,0x0041)
if ($desk -eq [IntPtr]::Zero) { throw 'Owned hidden desktop unavailable' }
try {
  $window = [WindowCommand]::Find($desk,$GamePid)
  if ($window -eq [IntPtr]::Zero) { throw 'Owned game window unavailable' }
  if ($Action -ne 'inspect') {
    $command = if ($Action -eq 'maximize') { 0xf030 } else { 0xf120 }
    if (-not [WindowCommand]::PostMessageW($window,0x0112,[IntPtr]$command,[IntPtr]::Zero)) { throw 'Window command failed' }
    Start-Sleep -Milliseconds 700
  }
  $rect = New-Object WindowCommand+Rect
  [void][WindowCommand]::SetThreadDpiAwarenessContext([IntPtr](-4))
  [void][WindowCommand]::GetClientRect($window,[ref]$rect)
  @{ action=$Action; maximized=[WindowCommand]::IsZoomed($window); width=$rect.right; height=$rect.bottom; hwnd=$window.ToInt64(); pid=$GamePid } | ConvertTo-Json -Compress
} finally { [void][WindowCommand]::CloseDesktop($desk) }
