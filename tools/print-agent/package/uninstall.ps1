param([switch]$Silent)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here 'TashgheelPrintCommon.ps1')

if (-not $Silent) {
  Add-Type -AssemblyName System.Windows.Forms
  $answer = [System.Windows.Forms.MessageBox]::Show('هتقفل برنامج الطباعة وتشيله من الكمبيوتر. متأكد؟', 'Tashgheel - إزالة برنامج الطباعة', [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Question)
  if ($answer -ne [System.Windows.Forms.DialogResult]::Yes) { exit 0 }
}

Write-Host 'بقفل البرنامج...'
Stop-TashgheelAll

Write-Host 'بشيل التشغيل التلقائي مع ويندوز...'
Disable-TashgheelStartup

Write-Host 'بمسح الملفات والسجلات...'
$homeDir = $script:TashgheelHomeDir
for ($i = 0; $i -lt 6; $i++) {
  if (-not (Test-Path -LiteralPath $homeDir)) { break }
  try { Remove-Item -LiteralPath $homeDir -Recurse -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 700 }
}

$leftFiles = Test-Path -LiteralPath $homeDir
$leftStartup = Test-TashgheelStartupEnabled
$leftAgent = @(Get-Process -Name 'TashgheelPrintAgent' -ErrorAction SilentlyContinue).Count
$leftTray = @(Get-TashgheelTrayProcess).Count

if ($leftFiles -or $leftStartup -or $leftAgent -gt 0 -or $leftTray -gt 0) {
  Write-Host ('فيه حاجة لسه موجودة: files=' + $leftFiles + ' startup=' + $leftStartup + ' agent=' + $leftAgent + ' tray=' + $leftTray) -ForegroundColor Red
  if (-not $Silent) {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show('الإزالة مكملتش بالكامل. جرّب تاني، ولو فضلت ابعت الصورة دي للدعم.', 'Tashgheel - إزالة برنامج الطباعة', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Warning)
  }
  exit 1
}

Write-Host 'تمت الإزالة.' -ForegroundColor Green
if (-not $Silent) {
  Add-Type -AssemblyName System.Windows.Forms
  [void][System.Windows.Forms.MessageBox]::Show('تمت إزالة برنامج الطباعة من الكمبيوتر. مش هيفتح تاني مع ويندوز.', 'Tashgheel - برنامج الطباعة', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Information)
}
exit 0
