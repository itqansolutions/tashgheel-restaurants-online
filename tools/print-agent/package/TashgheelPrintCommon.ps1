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

function Enable-TashgheelStartup {
  param([string]$InstallDir)
  $wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
  $vbs = Join-Path $InstallDir 'launch-tray.vbs'
  $icon = Join-Path $InstallDir 'tray.ico'
  New-TashgheelShortcut -Path (Get-TashgheelStartupShortcutPath) -TargetExe $wscript -Arguments ('"{0}"' -f $vbs) -WorkingDir $InstallDir -IconPath $icon
  New-TashgheelShortcut -Path (Get-TashgheelStartMenuShortcutPath) -TargetExe $wscript -Arguments ('"{0}"' -f $vbs) -WorkingDir $InstallDir -IconPath $icon
}

function Disable-TashgheelStartup {
  foreach ($p in @((Get-TashgheelStartupShortcutPath), (Get-TashgheelStartMenuShortcutPath))) {
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue }
  }
}

function Test-TashgheelStartupEnabled {
  return (Test-Path -LiteralPath (Get-TashgheelStartupShortcutPath))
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
