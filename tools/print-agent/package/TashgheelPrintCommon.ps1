# Shared helpers for the Tashgheel print agent package.
# Dot-source it:  . "$PSScriptRoot\TashgheelPrintCommon.ps1"

$script:TashgheelHomeDir = Join-Path $env:LOCALAPPDATA 'TashgheelPrint'
$script:TashgheelInstallDir = Join-Path $script:TashgheelHomeDir 'app'
$script:TashgheelShortcutName = 'Tashgheel Print Agent'
$script:TashgheelOrigin = 'https://fb.itqansolutions.org'

function Get-TashgheelInstallDir {
  return $script:TashgheelInstallDir
}

function Get-TashgheelTrayProcess {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like '*TashgheelPrintTray.ps1*') }
}

function Stop-TashgheelTray {
  foreach ($p in @(Get-TashgheelTrayProcess)) {
    try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop } catch { }
  }
}

function Stop-TashgheelAgent {
  Get-Process -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

function Stop-TashgheelAll {
  Stop-TashgheelTray
  Stop-TashgheelAgent
  Start-Sleep -Milliseconds 900
}

function Get-TashgheelStartupShortcutPath {
  return (Join-Path ([Environment]::GetFolderPath('Startup')) 'Tashgheel Print Agent.lnk')
}

function Get-TashgheelStartMenuShortcutPath {
  return (Join-Path ([Environment]::GetFolderPath('Programs')) 'Tashgheel Print Agent.lnk')
}

function New-TashgheelShortcut {
  param([string]$Path, [string]$TargetExe, [string]$Arguments, [string]$WorkingDir, [string]$IconPath)
  $shell = New-Object -ComObject WScript.Shell
  $sc = $shell.CreateShortcut($Path)
  $sc.TargetPath = $TargetExe
  $sc.Arguments = $Arguments
  if ($WorkingDir) { $sc.WorkingDirectory = $WorkingDir }
  $sc.WindowStyle = 7
  $sc.Description = 'Tashgheel Print Agent'
  if ($IconPath -and (Test-Path -LiteralPath $IconPath)) { $sc.IconLocation = ($IconPath + ',0') }
  $sc.Save()
}

# Start-with-Windows is registered twice on purpose. The Startup shortcut is the
# visible, familiar way, and the HKCU Run key is the one Windows applies later in
# the logon sequence, after the desktop exists - so a redirected Start Menu, a
# shortcut Windows decides to skip, or a notification area that is not ready yet
# cannot leave the till with no agent and no icon.
$script:TashgheelRunName = 'TashgheelPrintAgent'

function Get-TashgheelRunKeyPath {
  return 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
}

function Get-TashgheelRunCommand {
  param([string]$InstallDir)
  $wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
  $vbs = Join-Path $InstallDir 'launch-tray.vbs'
  return ('"{0}" "{1}"' -f $wscript, $vbs)
}

function Set-TashgheelRunKey {
  param([string]$InstallDir)
  $key = Get-TashgheelRunKeyPath
  if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
  Set-ItemProperty -Path $key -Name $script:TashgheelRunName -Value (Get-TashgheelRunCommand -InstallDir $InstallDir) -Force
}

function Remove-TashgheelRunKey {
  try { Remove-ItemProperty -Path (Get-TashgheelRunKeyPath) -Name $script:TashgheelRunName -Force -ErrorAction Stop } catch { }
}

function Test-TashgheelRunKey {
  param([string]$InstallDir)
  try {
    $v = (Get-ItemProperty -Path (Get-TashgheelRunKeyPath) -Name $script:TashgheelRunName -ErrorAction Stop).$script:TashgheelRunName
    if (-not $v) { return $false }
    if ($v -notlike '*launch-tray.vbs*') { return $false }
    if ($InstallDir -and ($v -notlike ('*' + $InstallDir + '*'))) { return $false }
    return $true
  } catch { return $false }
}

function Write-TashgheelAutostartReport {
  param([string]$InstallDir, [bool]$ShortcutOk, [bool]$RunKeyOk)
  try {
    if (-not (Test-Path -LiteralPath $script:TashgheelHomeDir)) { New-Item -ItemType Directory -Force -Path $script:TashgheelHomeDir | Out-Null }
    $lines = @(
      ('when: ' + (Get-Date).ToString('s')),
      ('windows user: ' + $env:USERNAME),
      ('startup shortcut: ' + (Get-TashgheelStartupShortcutPath) + ' -> ' + $ShortcutOk),
      ('run key: ' + (Get-TashgheelRunKeyPath) + ' \ ' + $script:TashgheelRunName + ' -> ' + $RunKeyOk),
      ('launches: ' + (Get-TashgheelRunCommand -InstallDir $InstallDir))
    )
    [IO.File]::WriteAllText((Join-Path $script:TashgheelHomeDir 'autostart.txt'), ($lines -join "`r`n"), (New-Object Text.UTF8Encoding($false)))
  } catch { }
}

function Enable-TashgheelStartup {
  param([string]$InstallDir)
  $wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
  $vbs = Join-Path $InstallDir 'launch-tray.vbs'
  $icon = Join-Path $InstallDir 'tray.ico'
  New-TashgheelShortcut -Path (Get-TashgheelStartupShortcutPath) -TargetExe $wscript -Arguments ('"{0}"' -f $vbs) -WorkingDir $InstallDir -IconPath $icon
  New-TashgheelShortcut -Path (Get-TashgheelStartMenuShortcutPath) -TargetExe $wscript -Arguments ('"{0}"' -f $vbs) -WorkingDir $InstallDir -IconPath $icon
  try { Set-TashgheelRunKey -InstallDir $InstallDir } catch { }
}

function Disable-TashgheelStartup {
  foreach ($p in @((Get-TashgheelStartupShortcutPath), (Get-TashgheelStartMenuShortcutPath))) {
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue }
  }
  Remove-TashgheelRunKey
}

# Task Manager and Settings store the on/off switch for a startup entry here, as
# a per-user binary value: the low bit of the first byte is 1 when the entry is
# disabled. It is HKCU, so the tray can read and clear it with no admin rights.
function Get-TashgheelStartupApprovedPath {
  param([string]$Kind)
  return ('HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\' + $Kind)
}

function Test-TashgheelStartupApprovedDisabled {
  param([string]$Kind, [string]$Name)
  try {
    $v = (Get-ItemProperty -Path (Get-TashgheelStartupApprovedPath -Kind $Kind) -Name $Name -ErrorAction Stop).$Name
    if ($null -eq $v) { return $false }
    if ($v -is [byte[]]) { return (($v[0] -band 1) -eq 1) }
    if ($v -is [string]) { return $false }
    return $false
  } catch { return $false }
}

function Enable-TashgheelStartupApproved {
  param([string]$Kind, [string]$Name)
  try {
    $path = Get-TashgheelStartupApprovedPath -Kind $Kind
    if (-not (Test-Path -Path $path)) { New-Item -Path $path -Force | Out-Null }
    $bytes = New-Object byte[] 12
    $bytes[0] = 2
    Set-ItemProperty -Path $path -Name $Name -Value $bytes -Force -ErrorAction Stop
    return $true
  } catch { return $false }
}

function Test-TashgheelStartupShortcutPointsHere {
  param([string]$InstallDir)
  try {
    $p = Get-TashgheelStartupShortcutPath
    if (-not (Test-Path -LiteralPath $p)) { return $false }
    $shell = New-Object -ComObject WScript.Shell
    $sc = $shell.CreateShortcut($p)
    $want = Join-Path $InstallDir 'launch-tray.vbs'
    return ($sc.Arguments -like ('*' + $want + '*'))
  } catch { return $false }
}

# The tray calls this on every start. It answers one question: would the next
# logon bring this back? It rewrites a missing or stale entry, and clears the
# on/off switch if Windows or somebody turned the entry off.
function Repair-TashgheelStartup {
  param([string]$InstallDir)
  $notes = New-Object System.Collections.ArrayList
  $changed = $false
  $cleared = 0
  $shortcutOk = Test-TashgheelStartupShortcutPointsHere -InstallDir $InstallDir
  $runOk = Test-TashgheelRunKey -InstallDir $InstallDir
  if (-not $shortcutOk -or -not $runOk) {
    try {
      Enable-TashgheelStartup -InstallDir $InstallDir
      $changed = $true
      [void]$notes.Add(('rewrote the entry (shortcut was {0}, run key was {1})' -f $shortcutOk, $runOk))
    } catch {
      [void]$notes.Add('could not rewrite the entry: ' + $_.Exception.Message)
    }
  }
  $lnkName = (Split-Path -Leaf (Get-TashgheelStartupShortcutPath))
  if (Test-TashgheelStartupApprovedDisabled -Kind 'StartupFolder' -Name $lnkName) {
    if (Enable-TashgheelStartupApproved -Kind 'StartupFolder' -Name $lnkName) {
      $cleared++
      [void]$notes.Add('cleared the disabled switch on the startup folder entry')
    }
  }
  if (Test-TashgheelStartupApprovedDisabled -Kind 'Run' -Name $script:TashgheelRunName) {
    if (Enable-TashgheelStartupApproved -Kind 'Run' -Name $script:TashgheelRunName) {
      $cleared++
      [void]$notes.Add('cleared the disabled switch on the run key entry')
    }
  }
  if ($notes.Count -eq 0) { [void]$notes.Add('already registered and switched on, nothing to fix') }
  return [pscustomobject]@{
    Changed = $changed
    DisabledCleared = $cleared
    ShortcutOk = $shortcutOk
    RunKeyOk = $runOk
    Details = ($notes -join '; ')
  }
}

# Append one line to autostart.txt, the file support reads, so a self-heal is
# visible afterwards instead of being only in tray.log.
function Add-TashgheelAutostartNote {
  param([string]$Text)
  try {
    if (-not (Test-Path -LiteralPath $script:TashgheelHomeDir)) { New-Item -ItemType Directory -Force -Path $script:TashgheelHomeDir | Out-Null }
    $file = Join-Path $script:TashgheelHomeDir 'autostart.txt'
    Add-Content -LiteralPath $file -Value $Text -Encoding UTF8
  } catch { }
}

function Test-TashgheelStartupEnabled {
  param([string]$InstallDir)
  if (Test-Path -LiteralPath (Get-TashgheelStartupShortcutPath)) { return $true }
  return (Test-TashgheelRunKey -InstallDir $InstallDir)
}

function Get-TashgheelPort {
  if ($env:TASHGHEEL_PRINT_PORT) {
    try { return [int]$env:TASHGHEEL_PRINT_PORT } catch { }
  }
  return 17777
}

function Get-TashgheelAgentHealth {
  param([int]$Port)
  try {
    $r = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/health' -f $Port) -Headers @{ Origin = $script:TashgheelOrigin } -UseBasicParsing -TimeoutSec 3
    return ($r.Content | ConvertFrom-Json)
  } catch {
    return $null
  }
}

function Wait-TashgheelAgent {
  param([int]$Port, [int]$Seconds)
  for ($i = 0; $i -lt ($Seconds * 2); $i++) {
    $h = Get-TashgheelAgentHealth -Port $Port
    if ($h -and $h.status -eq 'ok') { return $h }
    Start-Sleep -Milliseconds 500
  }
  return $null
}


function Test-TashgheelPortOpen {
  param([int]$Port, [int]$TimeoutMs = 1200)
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    if (-not $iar.AsyncWaitHandle.WaitOne($TimeoutMs)) { return $false }
    $client.EndConnect($iar)
    return $true
  } catch {
    return $false
  } finally {
    try { $client.Close() } catch { }
  }
}
