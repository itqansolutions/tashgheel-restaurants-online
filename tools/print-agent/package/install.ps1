param([switch]$Silent)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'TashgheelPrintCommon.ps1')

$installDir = Get-TashgheelInstallDir
$port = Get-TashgheelPort
$ok = $false
$detail = ''

Write-Host ''
Write-Host 'Tashgheel Print Agent - install'
Write-Host 'برنامج الطباعة - التثبيت'
Write-Host '--------------------------------------------------'

try {
  Write-Host '[1/5] بقفل أي نسخة شغالة دلوقتي...'
  Stop-TashgheelAll

  # A copy started elevated, or under another Windows account, cannot be stopped
  # from here. Installing around it leaves two agents fighting for port 17777 and a
  # tray that never appears, so stop before touching a single file and say exactly
  # what to do instead of failing halfway with an English Windows error.
  $stuck = @()
  foreach ($p in @(Get-Process -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue)) {
    $acct = ''
    try { $acct = (Get-CimInstance Win32_Process -Filter ('ProcessId=' + $p.Id) -ErrorAction Stop).GetOwner().User } catch { }
    $stuck += ('PID ' + $p.Id + $(if ($acct) { ' على حساب ' + $acct } else { '' }))
  }
  foreach ($p in @(Get-TashgheelTrayProcess)) {
    $acct = ''
    try { $acct = (Get-CimInstance Win32_Process -Filter ('ProcessId=' + $p.ProcessId) -ErrorAction Stop).GetOwner().User } catch { }
    $stuck += ('الأيقونة PID ' + $p.ProcessId + $(if ($acct) { ' على حساب ' + $acct } else { '' }))
  }
  if ($stuck.Count -gt 0) {
    throw ('البرنامج شغال ومش قادر أقفله من هنا: ' + ($stuck -join '، ') + '. اقفله من Command Prompt كمسؤول بالأمر taskkill /F /IM TashgheelPrintAgent.exe وبعده taskkill /F /IM wscript.exe لو لزم، وبعدين شغّل INSTALL.bat تاني بدبل كليك عادي (مش Run as administrator).')
  }

  Write-Host '[2/5] بنسخ ملفات البرنامج...'
  New-Item -ItemType Directory -Force -Path $installDir | Out-Null
  $files = @(
    'TashgheelPrintAgent.exe',
    'SumatraPDF.exe',
    'TashgheelPrintTray.ps1',
    'TashgheelPrintCommon.ps1',
    'launch-tray.vbs',
    'launch-agent.vbs',
    'tray.ico',
    'README-FIRST.txt',
    'INSTALL.bat',
    'SETUP.bat',
    'UNINSTALL.bat',
    'START-PRINT-AGENT.bat',
    'install.ps1',
    'uninstall.ps1'
  )
  foreach ($name in $files) {
    $src = Join-Path $here $name
    $dst = Join-Path $installDir $name
    if (-not (Test-Path -LiteralPath $src)) { continue }
    if ($src -eq $dst) { continue }
    Copy-Item -LiteralPath $src -Destination $dst -Force
  }
  if (-not (Test-Path -LiteralPath (Join-Path $installDir 'TashgheelPrintAgent.exe'))) {
    throw 'TashgheelPrintAgent.exe is missing from the package'
  }
  # Copying keeps the "came from the internet" mark, and Windows then blocks the
  # installed exe the same way it blocked the download. Clear it here so the copy
  # that actually runs is never in that state.
  Get-ChildItem -LiteralPath $installDir -File -ErrorAction SilentlyContinue |
    Unblock-File -ErrorAction SilentlyContinue

  Write-Host '[3/5] بظبط التشغيل التلقائي مع ويندوز...'
  Enable-TashgheelStartup -InstallDir $installDir
  $startupShortcutOk = Test-Path -LiteralPath (Get-TashgheelStartupShortcutPath)
  $startupRunOk = Test-TashgheelRunKey -InstallDir $installDir
  Write-TashgheelAutostartReport -InstallDir $installDir -ShortcutOk $startupShortcutOk -RunKeyOk $startupRunOk
  Write-Host ('    shortcut: ' + $startupShortcutOk + ', run key: ' + $startupRunOk)
  if (-not $startupShortcutOk -and -not $startupRunOk) { throw 'start-with-Windows could not be registered: neither the Startup shortcut nor the HKCU Run key is in place' }

  Write-Host '[4/5] بشغّل البرنامج...'
  $wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
  $trayVbs = Join-Path $installDir 'launch-tray.vbs'
  # Give the tray its own output handles: without this it inherits whatever console
  # or pipe started the install (a CI log pipe, for one) and holds it open forever.
  $trayOut = Join-Path $env:TEMP 'tashgheel-tray-launch.out'
  $trayErr = Join-Path $env:TEMP 'tashgheel-tray-launch.err'
  Start-Process -FilePath $wscript -ArgumentList ('"{0}"' -f $trayVbs) -WindowStyle Hidden -RedirectStandardOutput $trayOut -RedirectStandardError $trayErr | Out-Null
  $h = Wait-TashgheelAgent -Port $port -Seconds 30
  if (-not $h) {
    # The previous tray may still have held its single-instance lock.
    Start-Sleep -Seconds 2
    Start-Process -FilePath $wscript -ArgumentList ('"{0}"' -f $trayVbs) -WindowStyle Hidden -RedirectStandardOutput $trayOut -RedirectStandardError $trayErr | Out-Null
    $h = Wait-TashgheelAgent -Port $port -Seconds 30
  }
  if (-not $h) { throw ('the print agent did not answer on 127.0.0.1:' + $port) }

  Write-Host '[5/5] تمام.'
  $ok = $true
  $detail = ('الإصدار ' + $h.version)
} catch {
  $detail = $_.Exception.Message
  Write-Host ('FAILED: ' + $detail) -ForegroundColor Red
}

if ($ok) {
  $pairLine = 'افتح البرنامج على Admin > Printing واضغط "اربط هذا الكمبيوتر".'
  $h2 = Get-TashgheelAgentHealth -Port $port
  if ($h2 -and $h2.paired) { $pairLine = 'الكمبيوتر ده مربوط بالبرنامج بالفعل، مش محتاج تعمل حاجة.' }
  Write-Host ''
  Write-Host ('تم التثبيت. البرنامج شغال دلوقتي (' + $detail + ')، وهيفتح لوحده مع ويندوز.') -ForegroundColor Green
  Write-Host $pairLine
  Write-Host ('السجلات في: ' + $script:TashgheelHomeDir)
  if (-not $Silent) {
    Add-Type -AssemblyName System.Windows.Forms
    $body = "تم تثبيت برنامج الطباعة.`r`n`r`nالبرنامج شغال دلوقتي وهيفتح لوحده مع ويندوز، وهتلاقي أيقونته جنب الساعة.`r`n`r`n" + $pairLine
    [void][System.Windows.Forms.MessageBox]::Show($body, 'Tashgheel - برنامج الطباعة', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Information)
  }
  exit 0
}

Write-Host ''
Write-Host ('التثبيت مكملش: ' + $detail) -ForegroundColor Red
Write-Host ('السجلات في: ' + $script:TashgheelHomeDir)
if (-not $Silent) {
  Add-Type -AssemblyName System.Windows.Forms
  $body = "التثبيت مكملش.`r`n`r`n" + $detail + "`r`n`r`nابعت الصورة دي للدعم."
  [void][System.Windows.Forms.MessageBox]::Show($body, 'Tashgheel - مشكلة في التثبيت', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error)
}
exit 1
