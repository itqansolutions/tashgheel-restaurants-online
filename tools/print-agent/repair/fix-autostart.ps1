# Turns start-with-Windows back on for an already installed print agent.
# Safe to run more than once. Needs no admin rights.
#   powershell -NoProfile -ExecutionPolicy Bypass -File fix-autostart.ps1

$ErrorActionPreference = 'Continue'

$homeDir = Join-Path $env:LOCALAPPDATA 'TashgheelPrint'
$appDir = Join-Path $homeDir 'app'
$trayPs1 = Join-Path $appDir 'TashgheelPrintTray.ps1'
$trayVbs = Join-Path $appDir 'launch-tray.vbs'
$exe = Join-Path $appDir 'TashgheelPrintAgent.exe'
$logFile = Join-Path $homeDir 'autostart-fix.log'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$runName = 'TashgheelPrintAgent'
$wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Tashgheel Print Agent.lnk'

function Say { param([string]$Text, [string]$Color = 'Gray') Write-Host $Text -ForegroundColor $Color }
function Log { param([string]$Text)
  try {
    if (-not (Test-Path -LiteralPath $homeDir)) { New-Item -ItemType Directory -Force -Path $homeDir | Out-Null }
    [IO.File]::AppendAllText($logFile, ((Get-Date).ToString('s') + ' ' + $Text + "`r`n"), (New-Object Text.UTF8Encoding($false)))
  } catch { }
}

function Stop-Tray {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and ($_.CommandLine -like '*TashgheelPrintTray.ps1*') } |
    ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch { } }
  Start-Sleep -Milliseconds 800
}

function Test-Agent {
  try {
    $r = Invoke-WebRequest -Uri 'http://127.0.0.1:17777/health' -Headers @{ Origin = 'https://fb.itqansolutions.org' } -UseBasicParsing -TimeoutSec 3
    return ($r.Content | ConvertFrom-Json)
  } catch { return $null }
}

Say ''
Say 'إصلاح التشغيل التلقائي لبرنامج الطباعة'
Say '--------------------------------------------------'
Log 'fix-autostart started'

# 1. Is the program actually installed for this Windows user?
$missing = @()
foreach ($f in @($exe, $trayPs1, $trayVbs)) { if (-not (Test-Path -LiteralPath $f)) { $missing += $f } }
if ($missing.Count -gt 0) {
  Say 'البرنامج مش متثبت على حساب ويندوز ده.' 'Yellow'
  Say 'نزّله من صفحة Admin > Printing > "تحميل برنامج الطباعة"، وفك الضغط، وبعدين دبل كليك على INSTALL.bat.'
  Log ('not installed, missing: ' + ($missing -join ', '))
  Say ''
  exit 1
}
Say ('البرنامج موجود في: ' + $appDir)

# 2. Register start-with-Windows twice: the Run key (Windows applies it after the
#    desktop is up) and the Startup shortcut (the way it worked before).
try {
  if (-not (Test-Path -LiteralPath $runKey)) { New-Item -Path $runKey -Force | Out-Null }
  $cmd = ('"{0}" "{1}"' -f $wscript, $trayVbs)
  Set-ItemProperty -Path $runKey -Name $runName -Value $cmd -Force
  Log ('run key set: ' + $cmd)
} catch {
  Log ('run key failed: ' + $_.Exception.Message)
}

try {
  $shell = New-Object -ComObject WScript.Shell
  $sc = $shell.CreateShortcut($startupLnk)
  $sc.TargetPath = $wscript
  $sc.Arguments = ('"{0}"' -f $trayVbs)
  $sc.WorkingDirectory = $appDir
  $sc.WindowStyle = 7
  $sc.Description = 'Tashgheel Print Agent'
  $icon = Join-Path $appDir 'tray.ico'
  if (Test-Path -LiteralPath $icon) { $sc.IconLocation = ($icon + ',0') }
  $sc.Save()
  Log ('startup shortcut: ' + $startupLnk)
} catch {
  Log ('startup shortcut failed: ' + $_.Exception.Message)
}

# 3. Read both back, so the answer is what Windows actually has.
$runOk = $false
try { $runOk = ((Get-ItemProperty -Path $runKey -Name $runName -ErrorAction Stop).$runName -like '*launch-tray.vbs*') } catch { $runOk = $false }
$lnkOk = Test-Path -LiteralPath $startupLnk
Say ''
Say ('التشغيل مع ويندوز: ' + $(if ($runOk) { 'مسجل في الريجستري' } else { 'الريجستري مش متسجل' }) + ' + ' + $(if ($lnkOk) { 'اختصار في فولدر Startup' } else { 'مفيش اختصار' }))
Log ('verify run=' + $runOk + ' shortcut=' + $lnkOk)

if (-not $runOk -and -not $lnkOk) {
  Say 'مقدرتش أسجل التشغيل التلقائي. جرّب تشغل الملف ده كمسؤول (كليك يمين > Run as administrator).' 'Red'
  Say ''
  exit 1
}

# 4. Start it now, so he can see the icon without restarting.
Say 'بشغل البرنامج دلوقتي...'
Stop-Tray
try { Start-Process -FilePath $wscript -ArgumentList ('"{0}"' -f $trayVbs) -WindowStyle Hidden | Out-Null } catch { Log ('start failed: ' + $_.Exception.Message) }

$h = $null
for ($i = 0; $i -lt 40; $i++) {
  $h = Test-Agent
  if ($h -and $h.status -eq 'ok') { break }
  Start-Sleep -Milliseconds 500
}

Say ''
if ($h -and $h.status -eq 'ok') {
  Say ('تم. البرنامج شغال دلوقتي (إصدار ' + $h.version + ') وهيفتح لوحده مع ويندوز في كل مرة.') 'Green'
  Say 'أيقونته جنب الساعة، وممكن تكون مستخبية تحت السهم ^ وتفتحها من هناك.'
} else {
  Say 'سجلت التشغيل مع ويندوز، بس البرنامج لسه مش شغال دلوقتي.' 'Yellow'
  Say 'افتح البرنامج من قائمة ابدأ: Tashgheel Print Agent. لو ظهرت رسالة، ابعتها لي.'
}
Log ('done, health=' + ($(if ($h) { $h.status } else { 'none' })))
Say ''
exit 0
