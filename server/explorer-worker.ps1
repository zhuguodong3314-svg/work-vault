# Work Vault - Persistent Warm Explorer Foreground Worker
# Compiles Win32 P/Invoke ONCE at server boot -> <100ms instant folder popup, even over F11 fullscreen browsers!
$ErrorActionPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class VaultWin32 {
  public const int SW_SHOW = 5;
  public const int SW_RESTORE = 9;
  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  public static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);
  public const uint SWP_NOSIZE = 0x0001;
  public const uint SWP_NOMOVE = 0x0002;
  public const uint SWP_SHOWWINDOW = 0x0040;
  public const uint ASFW_ANY = 0xFFFFFFFF;

  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(uint dwProcessId);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
}
"@

$script:ShellApp = New-Object -ComObject Shell.Application

function Normalize-Path([string]$p) {
  if (-not $p) { return '' }
  try {
    $full = [System.IO.Path]::GetFullPath($p)
    if ($full.Length -gt 3) { $full = $full.TrimEnd('\') }
    return $full.ToLowerInvariant()
  } catch { return $p.ToLowerInvariant() }
}

function Get-ExplorerWindows {
  $list = @()
  try {
    foreach ($w in $script:ShellApp.Windows()) {
      try {
        if ($w.FullName -and ($w.FullName -match 'explorer\.exe$')) {
          $fp = ''
          try { $fp = [string]$w.Document.Folder.Self.Path } catch {}
          $list += [PSCustomObject]@{
            Hwnd = [IntPtr]([int64]$w.HWND)
            Path = (Normalize-Path $fp)
          }
        }
      } catch {}
    }
  } catch {
    $script:ShellApp = New-Object -ComObject Shell.Application
  }
  return $list
}

function Bring-ToFront([IntPtr]$hwnd) {
  if ($hwnd -eq [IntPtr]::Zero) { return }
  [void][VaultWin32]::AllowSetForegroundWindow([VaultWin32]::ASFW_ANY)
  $fg = [VaultWin32]::GetForegroundWindow()
  $dummy = [uint32]0
  $fgTid = if ($fg -ne [IntPtr]::Zero) { [VaultWin32]::GetWindowThreadProcessId($fg, [ref]$dummy) } else { [uint32]0 }
  $targetTid = [VaultWin32]::GetWindowThreadProcessId($hwnd, [ref]$dummy)
  $curTid = [VaultWin32]::GetCurrentThreadId()
  $attFg = $false
  $attTarget = $false
  try {
    # Harmless virtual Alt tap releases Windows Foreground Lock over F11 fullscreen windows
    [VaultWin32]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
    [VaultWin32]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)

    if ($fgTid -ne 0 -and $fgTid -ne $curTid) {
      $attFg = [VaultWin32]::AttachThreadInput($curTid, $fgTid, $true)
    }
    if ($targetTid -ne 0 -and $targetTid -ne $curTid -and $targetTid -ne $fgTid) {
      $attTarget = [VaultWin32]::AttachThreadInput($curTid, $targetTid, $true)
    }

    if ([VaultWin32]::IsIconic($hwnd)) {
      [void][VaultWin32]::ShowWindow($hwnd, [VaultWin32]::SW_RESTORE)
    } else {
      [void][VaultWin32]::ShowWindow($hwnd, [VaultWin32]::SW_SHOW)
    }

    $flags = [VaultWin32]::SWP_NOMOVE -bor [VaultWin32]::SWP_NOSIZE -bor [VaultWin32]::SWP_SHOWWINDOW
    # Lift above F11 fullscreen band, force focus, then restore normal Z-order
    [void][VaultWin32]::SetWindowPos($hwnd, [VaultWin32]::HWND_TOPMOST, 0, 0, 0, 0, $flags)
    [void][VaultWin32]::BringWindowToTop($hwnd)
    [VaultWin32]::SwitchToThisWindow($hwnd, $true)
    [void][VaultWin32]::SetForegroundWindow($hwnd)
    [void][VaultWin32]::SetWindowPos($hwnd, [VaultWin32]::HWND_NOTOPMOST, 0, 0, 0, 0, $flags)
    [void][VaultWin32]::SetForegroundWindow($hwnd)
  } finally {
    if ($attTarget) { [void][VaultWin32]::AttachThreadInput($curTid, $targetTid, $false) }
    if ($attFg) { [void][VaultWin32]::AttachThreadInput($curTid, $fgTid, $false) }
  }
}

function Open-And-Focus([string]$targetPath) {
  if (-not $targetPath -or -not (Test-Path -LiteralPath $targetPath)) { return }
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $isDir = Test-Path -LiteralPath $targetPath -PathType Container
  $folderPath = if ($isDir) { $targetPath } else { Split-Path -Parent $targetPath }
  $normFolder = Normalize-Path $folderPath

  $before = Get-ExplorerWindows
  $beforeSet = @{}
  foreach ($item in $before) { $beforeSet[$item.Hwnd.ToInt64()] = $true }

  # If directory is already open in an Explorer window/tab, activate it instantaneously!
  if ($isDir) {
    $existing = $before | Where-Object { $_.Path -eq $normFolder } | Select-Object -First 1
    if ($existing) {
      Bring-ToFront $existing.Hwnd
      $fgNow = [VaultWin32]::GetForegroundWindow()
      [Console]::Out.WriteLine("OK existing ms=$($sw.ElapsedMilliseconds) hwnd=$($existing.Hwnd) fg=$($fgNow)")
      [Console]::Out.Flush()
      return
    }
    Start-Process explorer.exe -WindowStyle Normal -ArgumentList ('"' + $targetPath + '"')
  } else {
    Start-Process explorer.exe -WindowStyle Normal -ArgumentList ('/select,"' + $targetPath + '"')
  }

  # Fast poll (every 35ms up to 1.8s) for the newly opened window/tab
  $hit = $null
  for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 35
    $now = Get-ExplorerWindows
    $hit = $now | Where-Object { ($_.Path -eq $normFolder) -and (-not $beforeSet.ContainsKey($_.Hwnd.ToInt64())) } | Select-Object -First 1
    if (-not $hit) {
      $hit = $now | Where-Object { -not $beforeSet.ContainsKey($_.Hwnd.ToInt64()) } | Select-Object -First 1
    }
    if (-not $hit) {
      $hit = $now | Where-Object { $_.Path -eq $normFolder } | Select-Object -First 1
    }
    if ($hit) { break }
  }

  if ($hit) {
    Bring-ToFront $hit.Hwnd
    # Verify foreground once more 60ms later in case Win11 Explorer tab chrome finished initializing
    if ([VaultWin32]::GetForegroundWindow() -ne $hit.Hwnd) {
      Start-Sleep -Milliseconds 60
      Bring-ToFront $hit.Hwnd
    }
    $fgNow = [VaultWin32]::GetForegroundWindow()
    [Console]::Out.WriteLine("OK opened ms=$($sw.ElapsedMilliseconds) hwnd=$($hit.Hwnd) fg=$($fgNow)")
  } else {
    [Console]::Out.WriteLine("WARN timeout ms=$($sw.ElapsedMilliseconds)")
  }
  [Console]::Out.Flush()
}

# Signal ready to parent Node server
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $b64 = $line.Trim()
  if (-not $b64) { continue }
  try {
    $pathStr = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64))
    Open-And-Focus $pathStr
  } catch {
    [Console]::Out.WriteLine("ERR " + $_.Exception.Message)
    [Console]::Out.Flush()
  }
}
