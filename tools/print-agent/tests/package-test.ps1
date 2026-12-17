# Packaging test for the Tashgheel print agent.
# Runs on a Windows machine: install, verify, reboot-equivalent, install again,
# uninstall, and check that nothing is left behind.
#   powershell -NoProfile -ExecutionPolicy Bypass -File package-test.ps1 -PackageDir <dir> -Version <ver>

param(
  [Parameter(Mandatory = $true)][string]$PackageDir,
  [Parameter(Mandatory = $true)][string]$Version,
  [string]$Origin = 'https://fb.itqansolutions.org'
)

$ErrorActionPreference = 'Stop'
# Never let a failure dialog block the run: the agent shows a message box when it
# cannot bind or finds another copy, and CI has nobody to click OK.
$env:TASHGHEEL_PRINT_NO_DIALOG = '1'

$package = (Resolve-Path -LiteralPath $PackageDir).Path
$homeDir = Join-Path $env:LOCALAPPDATA 'TashgheelPrint'
$installDir = Join-Path $homeDir 'app'
$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Tashgheel Print Agent.lnk'
$startMenuLnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Tashgheel Print Agent.lnk'
$port = 17777
$script:Failures = 0
$script:Results = New-Object System.Collections.ArrayList

function Check {
  param([string]$Name, [bool]$Ok, [string]$Extra = '')
  $tag = 'FAIL'
  if ($Ok) { $tag = 'PASS' }
  if (-not $Ok) { $script:Failures = $script:Failures + 1 }
  [void]$script:Results.Add(('{0}  {1}  {2}' -f $tag, $Name, $Extra))
  Write-Host ('{0}  {1}  {2}' -f $tag, $Name, $Extra)
}

function Get-Health {
  try {
    $r = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/health' -f $port) -Headers @{ Origin = $Origin } -UseBasicParsing -TimeoutSec 3
    return ($r.Content | ConvertFrom-Json)
  } catch { return $null }
}

function Wait-Health {
  param([int]$Seconds)
  for ($i = 0; $i -lt ($Seconds * 2); $i++) {
    $h = Get-Health
    if ($h -and $h.status -eq 'ok') { return $h }
    Start-Sleep -Milliseconds 500
  }
  return $null
}

function Get-AgentProcess {
  return @(Get-Process -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue)
}

function Get-TrayProcess {
  $procs = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like '*TashgheelPrintTray.ps1*') })
  # Comma so an empty result stays an empty array instead of collapsing to $null.
  return ,$procs
}

# The tray holds this mutex for as long as it lives, so opening it proves the
# tray is running even when the command line cannot be read.
function Test-TrayMutex {
  try {
    $m = [System.Threading.Mutex]::OpenExisting('Local\TashgheelPrintAgentTray')
    $m.Dispose()
    return $true
  } catch { return $false }
}

function Stop-Everything {
  Get-Process -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  foreach ($p in @(Get-TrayProcess)) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop } catch { } }
  Start-Sleep -Milliseconds 1500
}

function Invoke-Bat {
  param([string]$Bat, [string]$Arguments)
  $dir = Split-Path -Parent $Bat
  $leaf = Split-Path -Leaf $Bat
  # Start-Process -Wait also waits for every process the batch file leaves behind,
  # and INSTALL.bat leaves the tray and the agent running, so it would never return.
  # Wait for cmd.exe itself only, with a cap so a stuck install fails instead of hanging.
  $p = Start-Process -FilePath 'cmd.exe' -ArgumentList ('/c {0} {1}' -f $leaf, $Arguments) -WorkingDirectory $dir -PassThru -NoNewWindow
  # Windows PowerShell only fills ExitCode once the process handle has been touched.
  $null = $p.Handle
  if (-not $p.WaitForExit(180000)) {
    try { $p.Kill() } catch { }
    return 124
  }
  $p.WaitForExit()
  return $p.ExitCode
}

Add-Type -Namespace Tsg -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
'@

function Test-VisibleWindow {
  param([int]$ProcessId)
  $p = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
  if (-not $p) { return $false }
  $h = $p.MainWindowHandle
  if ($h -eq [IntPtr]::Zero) { return $false }
  return [Tsg.Win]::IsWindowVisible($h)
}

Write-Host ''
Write-Host '=== Tashgheel print agent packaging test ==='
Write-Host ('package: ' + $package)
Write-Host ('version: ' + $Version)
Write-Host ''

# --- 0. clean slate -------------------------------------------------------
Stop-Everything
if (Test-Path -LiteralPath $homeDir) { Remove-Item -LiteralPath $homeDir -Recurse -Force -ErrorAction SilentlyContinue }
foreach ($p in @($startupLnk, $startMenuLnk)) { if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } }
Check 'clean slate: nothing installed' (-not (Test-Path -LiteralPath $homeDir))

# --- 1. the package needs no Node ----------------------------------------
$scripts = Get-ChildItem -LiteralPath $package -File | Where-Object { $_.Extension -in @('.bat', '.ps1', '.vbs') }
$nodeRefs = @($scripts | Select-String -Pattern '(?i)\b(node\.exe|npm\.cmd|npm install)\b' -ErrorAction SilentlyContinue)
Check 'package scripts never call node or npm' ($nodeRefs.Count -eq 0) ('refs: ' + $nodeRefs.Count)

# --- 2. install ----------------------------------------------------------
$rc = Invoke-Bat -Bat (Join-Path $package 'INSTALL.bat') -Arguments '-Silent'
Check 'INSTALL.bat exits 0' ($rc -eq 0) ('exit ' + $rc)

Check 'the agent exe is installed' (Test-Path -LiteralPath (Join-Path $installDir 'TashgheelPrintAgent.exe'))
Check 'SumatraPDF is installed next to it' (Test-Path -LiteralPath (Join-Path $installDir 'SumatraPDF.exe'))
Check 'the tray script is installed' (Test-Path -LiteralPath (Join-Path $installDir 'TashgheelPrintTray.ps1'))

# --- 3. starts with Windows ---------------------------------------------
Check 'a Startup shortcut exists' (Test-Path -LiteralPath $startupLnk) $startupLnk
Check 'a Start menu shortcut exists' (Test-Path -LiteralPath $startMenuLnk) $startMenuLnk

$lnkTarget = ''
$lnkArgs = ''
if (Test-Path -LiteralPath $startupLnk) {
  $shell = New-Object -ComObject WScript.Shell
  $sc = $shell.CreateShortcut($startupLnk)
  $lnkTarget = $sc.TargetPath
  $lnkArgs = $sc.Arguments
}
Check 'the Startup shortcut runs wscript on launch-tray.vbs' (($lnkTarget -like '*wscript.exe') -and ($lnkArgs -like '*launch-tray.vbs*')) ($lnkTarget + ' ' + $lnkArgs)

$runValue = ''
try { $runValue = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'TashgheelPrintAgent' -ErrorAction Stop).TashgheelPrintAgent } catch { $runValue = '' }
Check 'the HKCU Run key starts the tray as well' ($runValue -like '*launch-tray.vbs*') $runValue

$autostartReport = Join-Path $homeDir 'autostart.txt'
Check 'the installer wrote an autostart report' (Test-Path -LiteralPath $autostartReport) $autostartReport

# --- 4. running now, no window ------------------------------------------
$h = Wait-Health -Seconds 30
Check 'the agent answers /health after install' ([bool]$h) ''
if ($h) { Check 'the installed build is the one built now' ($h.version -eq $Version) ('reported ' + $h.version) }

$agentProcs = Get-AgentProcess
$trayProcs = Get-TrayProcess
Check 'exactly one agent process runs' ($agentProcs.Count -eq 1) ('count ' + $agentProcs.Count)
$trayMutex = Test-TrayMutex
Check 'the tray is running' (($trayProcs.Count -eq 1) -or $trayMutex) ('count ' + $trayProcs.Count + ', mutex ' + $trayMutex)
if (-not ($trayProcs.Count -eq 1) -or -not $trayMutex) {
  Write-Host '--- tray diagnosis: processes with a Tashgheel command line ---'
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like '*Tashgheel*') } |
    Select-Object ProcessId, Name, CommandLine | Format-List | Out-String | Write-Host
}

# --- 4b. a second launch must never look like nothing happened ------------
$exe = Join-Path $installDir 'TashgheelPrintAgent.exe'
$second = Start-Process -FilePath $exe -PassThru -WindowStyle Hidden
$null = $second.Handle
if (-not $second.WaitForExit(30000)) { try { $second.Kill() } catch { } }
Check 'a second launch exits by itself' ($second.HasExited) ''
Check 'a second launch exits cleanly' ($second.ExitCode -eq 0) ('exit ' + [string]$second.ExitCode)
Start-Sleep -Seconds 1
Check 'a second launch leaves one agent' ((Get-AgentProcess).Count -eq 1) ('count ' + (Get-AgentProcess).Count)
Check 'a second launch keeps the first one answering' ([bool](Get-Health)) ''
$noticeLog = Join-Path $homeDir 'agent.log'
$noticeText = ''
if (Test-Path -LiteralPath $noticeLog) { $noticeText = Get-Content -LiteralPath $noticeLog -Raw }
Check 'the second launch said why it stopped' ($noticeText -like '*notice:*') ''

$visible = @()
foreach ($p in $agentProcs) { if (Test-VisibleWindow -ProcessId $p.Id) { $visible += ('agent ' + $p.Id) } }
foreach ($p in $trayProcs) { if (Test-VisibleWindow -ProcessId $p.ProcessId) { $visible += ('tray ' + $p.ProcessId) } }
Check 'no console or window is visible' ($visible.Count -eq 0) ($visible -join ', ')

$trayLog = Join-Path $homeDir 'tray.log'
$trayLogText = ''
if (Test-Path -LiteralPath $trayLog) { $trayLogText = Get-Content -LiteralPath $trayLog -Raw }
Check 'the tray icon was created' ($trayLogText -like '*tray icon is visible*') ''
Check 'the tray started the agent' ($trayLogText -like '*agent is up*') ''

# --- 5. pairing still works ---------------------------------------------
$code = $null
try {
  $pc = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/pair-code' -f $port) -Headers @{ Origin = $Origin } -UseBasicParsing -TimeoutSec 5
  $code = ($pc.Content | ConvertFrom-Json).code
} catch { $code = $null }
Check 'the agent hands out its own pairing code' ([bool]$code) ('code length ' + ([string]$code).Length)

$token = $null
if ($code) {
  try {
    $body = @{ code = $code; label = 'packaging-test' } | ConvertTo-Json
    $pr = Invoke-WebRequest -Method Post -Uri ('http://127.0.0.1:{0}/pair' -f $port) -Headers @{ Origin = $Origin } -ContentType 'application/json' -Body $body -UseBasicParsing -TimeoutSec 10
    $token = ($pr.Content | ConvertFrom-Json).token
  } catch { $token = $null }
}
Check 'pairing returns a token' ([bool]$token) ''

$printerCount = -1
if ($token) {
  try {
    $pl = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/printers' -f $port) -Headers @{ Origin = $Origin; Authorization = ('Bearer ' + $token) } -UseBasicParsing -TimeoutSec 30
    $printerCount = @((($pl.Content | ConvertFrom-Json).printers)).Count
  } catch { $printerCount = -1 }
}
Check 'the paired token lists printers' ($printerCount -ge 0) ('printers ' + $printerCount)
# --- 5b. auto-pair repairs a lost browser token, and only from our own hosts --
$autoToken = $null
try {
  $ar = Invoke-WebRequest -Method Post -Uri ('http://127.0.0.1:{0}/auto-pair' -f $port) -Headers @{ Origin = $Origin } -ContentType 'application/json' -Body '{}' -UseBasicParsing -TimeoutSec 10
  $autoToken = ($ar.Content | ConvertFrom-Json).token
} catch { $autoToken = $null }
Check 'auto-pair hands a token to our own origin' ([bool]$autoToken) ''

$oldStillWorks = $true
try { $null = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/printers' -f $port) -Headers @{ Origin = $Origin; Authorization = ('Bearer ' + $token) } -UseBasicParsing -TimeoutSec 10 } catch { $oldStillWorks = $false }
Check 'auto-pair retires the token it replaced' (-not $oldStillWorks) ''

$newWorks = $false
if ($autoToken) {
  try { $null = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/printers' -f $port) -Headers @{ Origin = $Origin; Authorization = ('Bearer ' + $autoToken) } -UseBasicParsing -TimeoutSec 10; $newWorks = $true } catch { $newWorks = $false }
}
Check 'the auto-paired token works' $newWorks ''
if ($autoToken) { $token = $autoToken }

$badOrigin = 0
try { $null = Invoke-WebRequest -Method Post -Uri ('http://127.0.0.1:{0}/auto-pair' -f $port) -Headers @{ Origin = 'https://evil.example' } -ContentType 'application/json' -Body '{}' -UseBasicParsing -TimeoutSec 10 } catch { $badOrigin = [int]$_.Exception.Response.StatusCode }
Check 'auto-pair refuses an unknown origin' ($badOrigin -eq 403) ('status ' + $badOrigin)

$noOrigin = 0
try { $null = Invoke-WebRequest -Method Post -Uri ('http://127.0.0.1:{0}/auto-pair' -f $port) -ContentType 'application/json' -Body '{}' -UseBasicParsing -TimeoutSec 10 } catch { $noOrigin = [int]$_.Exception.Response.StatusCode }
Check 'auto-pair refuses a request with no Origin' ($noOrigin -eq 403) ('status ' + $noOrigin)

# Health is the one call an operator can make from a browser address bar, so it
# must answer with no Origin header at all.
$plainHealth = 0
try {
  $hr = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/health' -f $port) -UseBasicParsing -TimeoutSec 5
  $plainHealth = [int]$hr.StatusCode
} catch { $plainHealth = 0 }
Check 'health answers a plain browser visit' ($plainHealth -eq 200) ('status ' + $plainHealth)

# And a refused origin is written to the log with the address that asked.
$refusedLogged = $false
try { $null = Invoke-WebRequest -Uri ('http://127.0.0.1:{0}/printers' -f $port) -Headers @{ Origin = 'https://not-ours.example' } -UseBasicParsing -TimeoutSec 5 } catch { }
Start-Sleep -Milliseconds 300
$logNow = ''
if (Test-Path -LiteralPath (Join-Path $homeDir 'agent.log')) { $logNow = Get-Content -LiteralPath (Join-Path $homeDir 'agent.log') -Raw }
$refusedLogged = ($logNow -like '*refused origin https://not-ours.example*')
Check 'a refused origin is logged with its address' $refusedLogged ''

$autoLog = ''
if (Test-Path -LiteralPath (Join-Path $homeDir 'agent.log')) { $autoLog = Get-Content -LiteralPath (Join-Path $homeDir 'agent.log') -Raw }
Check 'every auto-pair is written to the log' ($autoLog -like '*auto-pair from*') ''

# The warm-up renders a real page and takes a few seconds on a cold machine, so
# give it the time it needs before deciding it never happened.
$warmHealth = Get-Health
for ($w = 0; $w -lt 20 -and $warmHealth -and $warmHealth.warm -and $warmHealth.warm.status -eq 'pending'; $w++) {
  Start-Sleep -Milliseconds 1500
  $warmHealth = Get-Health
}
$warmState = ''
$warmOk = $false
if ($warmHealth -and $warmHealth.warm) {
  $warmState = 'status ' + $warmHealth.warm.status + ', ' + $warmHealth.warm.ms + 'ms, attempts ' + $warmHealth.warm.attempts + ' ' + $warmHealth.warm.error
  $warmOk = ($warmHealth.warm.status -eq 'ok')
}
$warmLine = $warmState
if (-not $warmOk) {
  $tail = @()
  $liveLog = Join-Path $homeDir 'agent.log'
  if (Test-Path -LiteralPath $liveLog) { $tail = (Get-Content -LiteralPath $liveLog | Select-Object -Last 14) }
  $warmLine = $warmLine + ' || ' + ($tail -join ' ~ ')
}

# --- 6. how long a receipt takes, from the request to the spooler ----------
$timingPrinter = 'Tashgheel Timing'
$timingPort = Join-Path $env:TEMP 'tashgheel-timing.pdf'
$timingReady = $false
try {
  if (-not (Get-PrinterPort -Name $timingPort -ErrorAction SilentlyContinue)) {
    Add-PrinterPort -Name $timingPort -ErrorAction SilentlyContinue | Out-Null
  }
  if (-not (Get-Printer -Name $timingPrinter -ErrorAction SilentlyContinue)) {
    Add-Printer -Name $timingPrinter -Driver 'Microsoft Print to PDF' -Port $timingPort -ErrorAction SilentlyContinue | Out-Null
  }
  $timingReady = [bool](Get-Printer -Name $timingPrinter -ErrorAction SilentlyContinue)
} catch { $timingReady = $false }
Check 'a test printer is available to time a receipt' $timingReady $timingPrinter

if ($timingReady) {
  $rowText = ''
  foreach ($n in 1..24) { $rowText = $rowText + '<tr><td>Item ' + $n + '</td><td>12.50</td></tr>' }
  $receiptHtml = '<html><body><h2>Tashgheel</h2><table>' + $rowText + '</table><p>Total 300.00</p></body></html>'
  $timingLines = @()
  $okCount = 0
  for ($i = 1; $i -le 3; $i++) {
    $payload = @{ printer = $timingPrinter; html = $receiptHtml; title = 'timing'; drawer = $false } | ConvertTo-Json -Compress
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
      $pr = Invoke-WebRequest -Method Post -Uri ('http://127.0.0.1:{0}/print' -f $port) -Headers @{ Origin = $Origin; Authorization = ('Bearer ' + $token) } -ContentType 'application/json' -Body $payload -UseBasicParsing -TimeoutSec 90
      $sw.Stop()
      $res = $pr.Content | ConvertFrom-Json
      $okCount++
      $timingLines += ('run {0} {1}ms (list {2}, render {3} launch {4} wait {5}, spooler {6})' -f $i, $sw.ElapsedMilliseconds, $res.timings.list, $res.timings.render, $res.timings.renderLaunch, $res.timings.renderWait, $res.timings.spooler)
    } catch {
      $sw.Stop()
      $timingLines += ('run {0} failed after {1}ms: {2}' -f $i, $sw.ElapsedMilliseconds, $_.Exception.Message)
    }
    Start-Sleep -Milliseconds 500
  }
  Check 'the agent warmed its renderer at start' $warmOk $warmLine
  Check 'a receipt reaches the spooler three times' ($okCount -eq 3) ($timingLines -join ' | ')
  try { Remove-Printer -Name $timingPrinter -ErrorAction SilentlyContinue } catch { }
}

# --- 5c. the tray repairs its own autostart ------------------------------
$runPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$vbsPath = Join-Path $installDir 'launch-tray.vbs'
Get-TrayProcess | Stop-Process -Force -ErrorAction SilentlyContinue
for ($w = 0; $w -lt 20 -and (Get-TrayProcess).Count -gt 0; $w++) { Start-Sleep -Milliseconds 500 }
Remove-Item -LiteralPath $startupLnk -Force -ErrorAction SilentlyContinue
Remove-ItemProperty -Path $runPath -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue
Check 'the test removed both autostart entries' ((-not (Test-Path -LiteralPath $startupLnk)) -and (-not (Get-ItemProperty -Path $runPath -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue))) ''
Start-Process -FilePath 'wscript.exe' -ArgumentList ('"{0}"' -f $vbsPath) | Out-Null
for ($w = 0; $w -lt 24 -and -not (Test-Path -LiteralPath $startupLnk); $w++) { Start-Sleep -Milliseconds 500 }
$trayLogTail = @()
$trayLogPath = Join-Path $homeDir 'tray.log'
if (Test-Path -LiteralPath $trayLogPath) { $trayLogTail = (Get-Content -LiteralPath $trayLogPath | Select-Object -Last 8) }
Check 'the tray rewrites a missing startup shortcut' (Test-Path -LiteralPath $startupLnk) (($trayLogTail -join ' ~ '))
$runBack = ''
try { $runBack = (Get-ItemProperty -Path $runPath -Name 'TashgheelPrintAgent' -ErrorAction Stop).TashgheelPrintAgent } catch { $runBack = '' }
Check 'the tray rewrites a missing run key' ($runBack -like '*launch-tray.vbs*') $runBack
$selfHeal = ''
$autoFile = Join-Path $homeDir 'autostart.txt'
if (Test-Path -LiteralPath $autoFile) { $selfHeal = ((Get-Content -LiteralPath $autoFile) | Where-Object { $_ -like 'self-heal*' } | Select-Object -Last 1) }
Check 'the self-heal leaves a line in autostart.txt' ([bool]$selfHeal) $selfHeal

# Windows can switch a startup entry off without removing it; the tray clears that.
Get-TrayProcess | Stop-Process -Force -ErrorAction SilentlyContinue
for ($w = 0; $w -lt 20 -and (Get-TrayProcess).Count -gt 0; $w++) { Start-Sleep -Milliseconds 500 }
$approved = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
if (-not (Test-Path $approved)) { New-Item -Path $approved -Force | Out-Null }
Set-ItemProperty -Path $approved -Name 'TashgheelPrintAgent' -Value ([byte[]]@(3,0,0,0,0,0,0,0,0,0,0,0)) -Force
Start-Process -FilePath 'wscript.exe' -ArgumentList ('"{0}"' -f $vbsPath) | Out-Null
$switchCleared = $false
for ($w = 0; $w -lt 24; $w++) {
  Start-Sleep -Milliseconds 500
  try {
    $b = (Get-ItemProperty -Path $approved -Name 'TashgheelPrintAgent' -ErrorAction Stop).TashgheelPrintAgent
    if ($b -is [byte[]] -and $b[0] -eq 2) { $switchCleared = $true; break }
  } catch { }
}
Check 'the tray switches a disabled startup entry back on' $switchCleared ''

# --- 6. reboot equivalent -----------------------------------------------
Stop-Everything
$down = Get-Health
Check 'the agent is gone once its processes stop' (-not $down) ''

Start-Process -FilePath $startupLnk
$h2 = Wait-Health -Seconds 40
Check 'the Startup shortcut alone brings it back' ([bool]$h2) ''
if ($h2) { Check 'it comes back paired, with no code retyped' ($h2.paired -eq $true) ('paired ' + $h2.paired) }
$trayProcs2 = Get-TrayProcess
$trayMutex2 = Test-TrayMutex
Check 'the tray comes back with it' (($trayProcs2.Count -eq 1) -or $trayMutex2) ('count ' + $trayProcs2.Count + ', mutex ' + $trayMutex2)

# --- 7. install twice ---------------------------------------------------
$rc2 = Invoke-Bat -Bat (Join-Path $package 'INSTALL.bat') -Arguments '-Silent'
Check 'a second INSTALL.bat exits 0' ($rc2 -eq 0) ('exit ' + $rc2)
Start-Sleep -Seconds 3
$agentProcs3 = Get-AgentProcess
Check 'a second install still leaves one agent' ($agentProcs3.Count -eq 1) ('count ' + $agentProcs3.Count)
$h3 = Wait-Health -Seconds 20
Check 'the agent still answers after a second install' ([bool]$h3) ''
if ($h3) { Check 'a second install keeps the pairing' ($h3.paired -eq $true) ('paired ' + $h3.paired) }

$script:TrayLogCopy = @()
if (Test-Path -LiteralPath $trayLog) { $script:TrayLogCopy = @(Get-Content -LiteralPath $trayLog | Select-Object -Last 40) }

# --- 8. uninstall -------------------------------------------------------
$rc3 = Invoke-Bat -Bat (Join-Path $package 'UNINSTALL.bat') -Arguments '-Silent'
Check 'UNINSTALL.bat exits 0' ($rc3 -eq 0) ('exit ' + $rc3)
Start-Sleep -Seconds 1
Check 'no agent process is left' ((Get-AgentProcess).Count -eq 0) ('count ' + (Get-AgentProcess).Count)
Check 'no tray process is left' ((Get-TrayProcess).Count -eq 0) ('count ' + (Get-TrayProcess).Count)
Check 'the Startup shortcut is gone' (-not (Test-Path -LiteralPath $startupLnk))
$runLeft = ''
try { $runLeft = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'TashgheelPrintAgent' -ErrorAction Stop).TashgheelPrintAgent } catch { $runLeft = '' }
Check 'the HKCU Run key is gone too' (-not $runLeft) $runLeft
Check 'the Start menu shortcut is gone' (-not (Test-Path -LiteralPath $startMenuLnk))
Check 'every installed file is gone' (-not (Test-Path -LiteralPath $homeDir)) $homeDir

# --- 9. report ----------------------------------------------------------
Write-Host ''
Write-Host '--- agent.log (last 30 lines) ---'
$agentLog = Join-Path $homeDir 'agent.log'
if (Test-Path -LiteralPath $agentLog) { Get-Content -LiteralPath $agentLog | Select-Object -Last 30 | ForEach-Object { Write-Host $_ } } else { Write-Host '(removed with the uninstall, as expected)' }

Write-Host ''
Write-Host '--- tray.log (last 40 lines, copied before the uninstall) ---'
if ($script:TrayLogCopy) { $script:TrayLogCopy | ForEach-Object { Write-Host $_ } } else { Write-Host '(none)' }

Write-Host ''
Write-Host ('=== {0} checks, {1} failed ===' -f $script:Results.Count, $script:Failures)
if ($script:Failures -gt 0) { exit 1 }
exit 0
