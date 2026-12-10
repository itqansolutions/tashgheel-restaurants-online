# Builds the till-PC package from tools/print-agent, tests it on this Windows
# machine, zips it, and publishes it as a GitHub release.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File build-and-package.ps1
#   powershell ... -NoPublish        build, test and zip only
#   powershell ... -SkipTest         skip the install/uninstall test
#
# Needs TashgheelPrintAgent.exe in tools/print-agent (the workflow builds it),
# and GH_TOKEN in the environment to publish.

param(
  [switch]$NoPublish,
  [switch]$SkipTest
)

$ErrorActionPreference = 'Stop'

$agentDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent (Split-Path -Parent $agentDir)
$packageSrc = Join-Path $agentDir 'package'
$exe = Join-Path $agentDir 'TashgheelPrintAgent.exe'
$sumatra = Join-Path $agentDir 'SumatraPDF.exe'

function Step { param([string]$Text) Write-Host ''; Write-Host ('=== ' + $Text + '  (' + (Get-Date).ToString('HH:mm:ss') + ')') }

Step 'version'
$agentSource = Get-Content -LiteralPath (Join-Path $agentDir 'agent.js') -Raw
$m = [regex]::Match($agentSource, "const VERSION = '([^']+)'")
if (-not $m.Success) { throw 'no VERSION line in agent.js' }
$version = $m.Groups[1].Value
Write-Host ('version ' + $version)

if (-not (Test-Path -LiteralPath $exe)) { throw 'TashgheelPrintAgent.exe is not built yet' }
if (-not (Test-Path -LiteralPath $sumatra)) { throw 'SumatraPDF.exe is missing from tools/print-agent' }

Step 'every PowerShell script parses'
$bad = 0
foreach ($f in (Get-ChildItem -Path $agentDir -Recurse -Include *.ps1)) {
  $errors = $null
  [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$null, [ref]$errors)
  if ($errors -and $errors.Count -gt 0) {
    $bad = 1
    foreach ($e in $errors) { Write-Host ('{0}: {1}' -f $f.Name, $e.Message) }
  } else {
    Write-Host ('OK   ' + $f.FullName)
  }
}
if ($bad -ne 0) { throw 'a PowerShell script does not parse' }

Step 'assemble the package'
$buildRoot = Join-Path $root 'build'
$pkgName = 'Tashgheel-Print-Agent-' + $version
$pkg = Join-Path $buildRoot $pkgName
if (Test-Path -LiteralPath $pkg) { Remove-Item -LiteralPath $pkg -Recurse -Force }
New-Item -ItemType Directory -Force -Path $pkg | Out-Null
Copy-Item -Path (Join-Path $packageSrc '*') -Destination $pkg -Force
Copy-Item -LiteralPath $exe -Destination (Join-Path $pkg 'TashgheelPrintAgent.exe') -Force
Copy-Item -LiteralPath $sumatra -Destination (Join-Path $pkg 'SumatraPDF.exe') -Force
$icon = Join-Path $root 'icon.ico'
if (Test-Path -LiteralPath $icon) { Copy-Item -LiteralPath $icon -Destination (Join-Path $pkg 'tray.ico') -Force }
$readme = Join-Path $pkg 'README-FIRST.txt'
$text = (Get-Content -LiteralPath $readme -Raw).Replace('__VERSION__', $version)
[IO.File]::WriteAllText($readme, $text, (New-Object Text.UTF8Encoding($true)))
Get-ChildItem -Path $pkg | Select-Object Name, Length | Format-Table -AutoSize | Out-String | Write-Host
foreach ($needed in @('TashgheelPrintAgent.exe', 'SumatraPDF.exe', 'INSTALL.bat', 'UNINSTALL.bat', 'TashgheelPrintTray.ps1', 'launch-tray.vbs', 'launch-agent.vbs', 'tray.ico')) {
  if (-not (Test-Path -LiteralPath (Join-Path $pkg $needed))) { throw ($needed + ' is missing from the package') }
}

if (-not $SkipTest) {
  Step 'install, reboot equivalent, uninstall'
  & (Join-Path $agentDir 'tests/package-test.ps1') -PackageDir $pkg -Version $version
  if ($LASTEXITCODE -ne 0) { throw ('the packaging test failed with exit code ' + $LASTEXITCODE) }
}

Step 'zip'
$zip = Join-Path $buildRoot ($pkgName + '.zip')
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
# The archive holds the files themselves, not a folder named after the version, so
# after Extract All the manager sees INSTALL.bat straight away.
Compress-Archive -Path (Join-Path $pkg '*') -DestinationPath $zip -CompressionLevel Optimal
Write-Host ('zip: ' + $zip + ' (' + (Get-Item -LiteralPath $zip).Length + ' bytes)')

if ($NoPublish) {
  Step 'done, not published (-NoPublish)'
  exit 0
}
if (-not $env:GH_TOKEN) {
  Step 'done, not published (no GH_TOKEN)'
  exit 0
}

Step 'publish the release'
$tag = 'print-agent-' + $version
$title = 'Tashgheel Print Agent ' + $version
$sha = $env:GITHUB_SHA
$notes = @"
Print agent $version, built from $sha.

التثبيت (مرة واحدة): فك ضغط الملف، وبعدها دبل كليك على INSTALL.bat.
البرنامج بيتثبت في حساب المستخدم، بيفتح لوحده مع ويندوز، من غير أي شباك،
ومن غير كود ربط تكتبه. أيقونته جنب الساعة فيها الحالة والطابعات والسجلات
وإعادة التشغيل والإزالة. UNINSTALL.bat بيشيل كل حاجة.

Install (one time): unzip, then double-click INSTALL.bat. It copies the agent
into %LOCALAPPDATA%\TashgheelPrint\app, adds a per-user Startup shortcut so it
starts with Windows, and starts it now. No admin rights, no UAC prompt, no
console window, no pairing code to type. A tray icon shows the state, the port
and the printers, and can open the log folder, restart the agent, turn
start-with-Windows on or off, and quit. UNINSTALL.bat removes the shortcut,
the processes and every file it made.

The cash drawer has its own test now: Admin > Printing opens it with one press.
The pulse goes straight to the printer's network address when that is known, so
it no longer depends on the Windows driver passing raw ESC/POS bytes through,
and the app says out loud when a pulse did not go out.
"@
$notesFile = Join-Path $buildRoot 'release-notes.txt'
[IO.File]::WriteAllText($notesFile, $notes, (New-Object Text.UTF8Encoding($false)))

# gh writes its progress to stderr, and with ErrorActionPreference Stop Windows
# PowerShell turns that into a terminating error - which is what made this step
# fail on "release not found" before it ever tried to create the release. Run the
# gh calls with the default preference and decide by exit code instead.
$ErrorActionPreference = 'Continue'
$exists = $false
$null = & gh release view $tag --json tagName 2>&1
if ($LASTEXITCODE -eq 0) { $exists = $true }

# A second copy with no version in its name, so the admin page can link one
# address that never changes:
#   https://github.com/<owner>/<repo>/releases/latest/download/Tashgheel-Print-Agent.zip
# It rides on the same release as the versioned zip, so both always match.
$stableZip = Join-Path $buildRoot 'Tashgheel-Print-Agent.zip'
Copy-Item -LiteralPath $zip -Destination $stableZip -Force

if ($exists) {
  Write-Host ('release ' + $tag + ' exists, replacing its assets')
  & gh release upload $tag $zip $stableZip --clobber
  if ($LASTEXITCODE -ne 0) { throw 'gh release upload failed' }
} else {
  $ghArgs = @('release', 'create', $tag, $zip, $stableZip, '--title', $title, '--notes-file', $notesFile)
  if ($sha) { $ghArgs += @('--target', $sha) }
  & gh @ghArgs
  if ($LASTEXITCODE -ne 0) { throw 'gh release create failed' }
}
Write-Host ('published ' + $tag + ' with ' + (Split-Path -Leaf $zip) + ' and Tashgheel-Print-Agent.zip')
exit 0
