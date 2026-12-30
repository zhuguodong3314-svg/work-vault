# Work Vault - Persistent Warm Explorer Foreground Worker (STA Shell32)
# Uses SHOpenFolderAndSelectItems so clicking "定位" ALWAYS highlights & scrolls to the exact file,
# even when the parent folder is already open in File Explorer, and forces the window above fullscreen browsers.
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

  // Native Shell32 precise file reveal & selection API (reuses existing Explorer window & updates selection!)
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr ILCreateFromPathW(string pszPath);

  [DllImport("shell32.dll")]
  public static extern void ILFree(IntPtr pidl);

  [DllImport("shell32.dll")]
  public static extern int SHOpenFolderAndSelectItems(IntPtr pidlFolder, uint cidl, IntPtr[] apidl, uint dwFlags);

  public static int SelectExactFile(string fullPath) {
    IntPtr pidl = ILCreateFromPathW(fullPath);
    if (pidl == IntPtr.Zero) return -1;
    try {
      // cidl = 0 tells Shell32 to open the parent folder and precisely select + scroll to pidl itself
      return SHOpenFolderAndSelectItems(pidl, 0, null, 0);
    } finally {
      ILFree(pidl);
    }
  }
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
            ComWin = $w
            Hwnd   = [IntPtr]([int64]$w.HWND)
            Path   = (Normalize-Path $fp)
          }
        }
      } catch {}
    }
  } catch {
    $script:ShellApp = New-Object -ComObject Shell.Application
  }
  return $list
}

function Select-ItemInComWindow($comWin, [string]$fileName) {
  if (-not $comWin -or -not $fileName) { return $false }
  try {
    $doc = $comWin.Document
    if (-not $doc) { return $false }
    $item = $doc.Folder.ParseName($fileName)
    if ($item) {
      # 1=Select, 4=Deselect all others, 8=EnsureVisible, 16=Focus => 29
      $doc.SelectItem($item, 29)
      return $true
    }
  } catch {}
  return $false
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
  $fileName = if ($isDir) { '' } else { Split-Path -Leaf $targetPath }
  $normFolder = Normalize-Path $folderPath

  $before = Get-ExplorerWindows
  $beforeSet = @{}
  foreach ($item in $before) { $beforeSet[$item.Hwnd.ToInt64()] = $true }
  $existing = $before | Where-Object { $_.Path -eq $normFolder } | Select-Object -First 1

  if ($isDir) {
    if ($existing) {
      Bring-ToFront $existing.Hwnd
      $fgNow = [VaultWin32]::GetForegroundWindow()
      [Console]::Out.WriteLine("OK existing_dir ms=$($sw.ElapsedMilliseconds) hwnd=$($existing.Hwnd) fg=$($fgNow)")
      [Console]::Out.Flush()
      return
    }
    Start-Process explorer.exe -WindowStyle Normal -ArgumentList ('"' + $targetPath + '"')
  } else {
    # File locate: if parent folder is ALREADY open, select exact item directly via COM + Shell32!
    if ($existing) {
      $selOk = Select-ItemInComWindow $existing.ComWin $fileName
      if (-not $selOk) { [void][VaultWin32]::SelectExactFile($targetPath) }
      Bring-ToFront $existing.Hwnd
      # Re-confirm selection right after bringing to front
      [void](Select-ItemInComWindow $existing.ComWin $fileName)
      $fgNow = [VaultWin32]::GetForegroundWindow()
      [Console]::Out.WriteLine("OK selected_existing ms=$($sw.ElapsedMilliseconds) hwnd=$($existing.Hwnd) fg=$($fgNow) file=$($fileName)")
      [Console]::Out.Flush()
      return
    }
    # Parent folder not open yet: invoke native Shell32 SHOpenFolderAndSelectItems (with explorer /select fallback)
    $hr = [VaultWin32]::SelectExactFile($targetPath)
    if ($hr -ne 0) {
      Start-Process explorer.exe -WindowStyle Normal -ArgumentList ('/select,"' + $targetPath + '"')
    }
  }

  # Fast poll (every 35ms up to 1.8s) for the newly opened window/tab
  $hit = $null
  for ($i = 0; $i -lt 50; $i++) {
    Start-Sleep -Milliseconds 35
    $now = Get-ExplorerWindows
    $hit = $now | Where-Object { ($_.Path -eq $normFolder) -and (-not $beforeSet.ContainsKey($_.Hwnd.ToInt64())) } | Select-Object -First 1
    if (-not $hit) {
      $hit = $now | Where-Object { $_.Path -eq $normFolder } | Select-Object -First 1
    }
    if (-not $hit) {
      $hit = $now | Where-Object { -not $beforeSet.ContainsKey($_.Hwnd.ToInt64()) } | Select-Object -First 1
    }
    if ($hit) { break }
  }

  if ($hit) {
    if (-not $isDir -and $fileName) {
      [void](Select-ItemInComWindow $hit.ComWin $fileName)
    }
    Bring-ToFront $hit.Hwnd
    if ([VaultWin32]::GetForegroundWindow() -ne $hit.Hwnd) {
      Start-Sleep -Milliseconds 60
      Bring-ToFront $hit.Hwnd
    }
    if (-not $isDir -and $fileName) {
      [void](Select-ItemInComWindow $hit.ComWin $fileName)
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
