# Proves the one-file installer: a single .exe that installs, starts, registers
# autostart and leaves one agent. Runs on a Windows machine.
#   powershell -NoProfile -ExecutionPolicy Bypass -File setup-test.ps1 -SetupExe <path>
param(
  [Parameter(Mandatory = $true)][string]$SetupExe,
  [string]$Origin = 'https://fb.itqansolutions.org'
)

$ErrorActionPreference = 'Stop'
# No message box may ever block this run.
$env:TASHGHEEL_PRINT_NO_DIALOG = '1'

$homeDir = Join-Path $env:LOCALAPPDATA 'TashgheelPrint'
$installDir = Join-Path $homeDir 'app'
$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Tashgheel Print Agent.lnk'
$port = 17777
$script:Failures = 0
$script:Total = 0

function Check {
  param([string]$Name, [bool]$Ok, [string]$Extra = '')
  $script:Total = $script:Total + 1
  if (-not $Ok) { $script:Failures = $script:Failures + 1 }
  Write-Host (('{0}  {1}  {2}' -f $(if ($Ok) { 'PASS' } else { 'FAIL' }), $Name, $Extra))
}

function Get-Health {
  try {
    $r = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/health' -f $port) -Headers @{ Origin = $Origin } -UseBasicParsing -TimeoutSec 3
    return ($r.Content | ConvertFrom-Json)
  } catch { return $null }
}

function Stop-Everything {
  Get-Process -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like '*TashgheelPrintTray.ps1*') } |
    ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch { } }
  Start-Sleep -Milliseconds 1500
}

Write-Host ''
Write-Host '=== one-file installer test ==='
Write-Host ('setup exe: ' + $SetupExe)

Stop-Everything
if (Test-Path -LiteralPath $homeDir) { Remove-Item -LiteralPath $homeDir -Recurse -Force -ErrorAction SilentlyContinue }
if (Test-Path -LiteralPath $startupLnk) { Remove-Item -LiteralPath $startupLnk -Force }
Check 'clean slate: nothing installed' (-not (Test-Path -LiteralPath $homeDir))

$p = Start-Process -FilePath $SetupExe -PassThru
$null = $p.Handle
if (-not $p.WaitForExit(420000)) { try { $p.Kill() } catch { } }
Check 'the installer exits by itself' ($p.HasExited) ''
Check 'the installer exits cleanly' ($p.ExitCode -eq 0) ('exit ' + [string]$p.ExitCode)

$h = $null
for ($i = 0; $i -lt 80; $i++) { $h = Get-Health; if ($h -and $h.status -eq 'ok') { break }; Start-Sleep -Milliseconds 500 }
Check 'the agent answers after the one-file install' ([bool]$h) ''
# A machine that was never paired must still need the code.
$freshAuto = 0
try { $null = Invoke-WebRequest -Method Post -Uri ('http://127.0.0.1:{0}/auto-pair' -f $port) -Headers @{ Origin = $Origin } -ContentType 'application/json' -Body '{}' -UseBasicParsing -TimeoutSec 10 } catch { $freshAuto = [int]$_.Exception.Response.StatusCode }
Check 'a never-paired machine is refused auto-pair' ($freshAuto -eq 409) ('status ' + $freshAuto)
Check 'the agent was copied into AppData' (Test-Path -LiteralPath (Join-Path $installDir 'TashgheelPrintAgent.exe')) ''
Check 'SumatraPDF came with it' (Test-Path -LiteralPath (Join-Path $installDir 'SumatraPDF.exe')) ''
Check 'it registered start-with-Windows' (Test-Path -LiteralPath $startupLnk) $startupLnk
$agents = @(Get-Process -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue)
Check 'exactly one agent runs' ($agents.Count -eq 1) ('count ' + $agents.Count)

Stop-Everything
if (Test-Path -LiteralPath (Join-Path $installDir 'UNINSTALL.bat')) {
  $u = Start-Process -FilePath 'cmd.exe' -ArgumentList ('/c UNINSTALL.bat -Silent') -WorkingDirectory $installDir -PassThru -NoNewWindow
  $null = $u.Handle
  if (-not $u.WaitForExit(180000)) { try { $u.Kill() } catch { } }
}
Start-Sleep -Seconds 1
Check 'uninstall leaves nothing behind' (-not (Test-Path -LiteralPath $homeDir)) $homeDir

if ($script:Failures -gt 0) {
  Write-Host ''
  foreach ($name in @('agent.log', 'tray.log')) {
    $p = Join-Path $homeDir $name
    Write-Host ('--- ' + $name + ' ---')
    if (Test-Path -LiteralPath $p) { Get-Content -LiteralPath $p | Select-Object -Last 40 | ForEach-Object { Write-Host $_ } } else { Write-Host '(missing)' }
  }
}

Write-Host ''
Write-Host ('=== {0} checks, {1} failed ===' -f $script:Total, $script:Failures)
if ($script:Failures -gt 0) { exit 1 }
exit 0
