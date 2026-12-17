# Tashgheel Print Agent - tray icon and supervisor.
# Started hidden by launch-tray.vbs (Startup folder shortcut).
# Keeps the agent running, shows its state, and offers the log folder,
# a restart, the start-with-Windows switch and a clean quit.

$ErrorActionPreference = 'Continue'

$script:AppDir = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $script:AppDir 'TashgheelPrintCommon.ps1')

$script:HomeDir = $script:TashgheelHomeDir
$script:LogFile = Join-Path $script:HomeDir 'tray.log'
$script:Exe = Join-Path $script:AppDir 'TashgheelPrintAgent.exe'
$script:LaunchAgentVbs = Join-Path $script:AppDir 'launch-agent.vbs'
$script:IconPath = Join-Path $script:AppDir 'tray.ico'
$script:Port = Get-TashgheelPort
$script:Failures = 0
$script:Restarts = New-Object System.Collections.ArrayList
$script:GiveUp = $false
$script:Busy = $false
$script:Notify = $null
$script:UiOk = $false
$script:Timer = $null
$script:ItemStatus = $null
$script:ItemPrinters = $null
$script:ItemPaired = $null
$script:ItemStartup = $null

function Write-TrayLog {
  param([string]$Message)
  try {
    if (-not (Test-Path -LiteralPath $script:HomeDir)) { New-Item -ItemType Directory -Force -Path $script:HomeDir | Out-Null }
    $line = ('{0} {1}' -f (Get-Date).ToString('s'), $Message)
    [IO.File]::AppendAllText($script:LogFile, $line + "`r`n", (New-Object Text.UTF8Encoding($false)))
  } catch { }
}

function Show-Balloon {
  param([string]$Title, [string]$Text)
  if (-not $script:Notify) { return }
  try {
    $script:Notify.BalloonTipTitle = $Title
    $script:Notify.BalloonTipText = $Text
    $script:Notify.ShowBalloonTip(6000)
  } catch { }
}

function Set-Tooltip {
  param([string]$Text)
  if (-not $script:Notify) { return }
  $t = $Text
  if ($t.Length -gt 62) { $t = $t.Substring(0, 62) }
  try { $script:Notify.Text = $t } catch { }
}

function Start-AgentHidden {
  if (-not (Test-Path -LiteralPath $script:Exe)) {
    Write-TrayLog 'the agent exe is missing next to the tray script'
    return $false
  }
  $wscript = Join-Path $env:WINDIR 'System32\wscript.exe'
  try {
    # Own output handles, so the agent never inherits (and holds open) the console
    # or pipe the tray itself was started from.
    $agentOut = Join-Path $env:TEMP 'tashgheel-agent-launch.out'
    $agentErr = Join-Path $env:TEMP 'tashgheel-agent-launch.err'
    Start-Process -FilePath $wscript -ArgumentList ('"{0}"' -f $script:LaunchAgentVbs) -WindowStyle Hidden -RedirectStandardOutput $agentOut -RedirectStandardError $agentErr | Out-Null
  } catch {
    Write-TrayLog ('could not start the agent: ' + $_.Exception.Message)
    return $false
  }
  $h = Wait-TashgheelAgent -Port $script:Port -Seconds 20
  if ($h) {
    Write-TrayLog ('agent is up, version ' + $h.version)
    return $true
  }
  Write-TrayLog 'the agent did not answer after it was started'
  return $false
}

function Restart-Agent {
  $script:Busy = $true
  try {
    Write-TrayLog 'restarting the agent'
    Stop-TashgheelAgent
    Start-Sleep -Milliseconds 600
    [void](Start-AgentHidden)
  } finally {
    $script:Busy = $false
  }
  Update-Status
}

function Invoke-Supervise {
  if ($script:Busy) { return }
  $h = Get-TashgheelAgentHealth -Port $script:Port
  if ($h -and $h.status -eq 'ok') {
    $script:Failures = 0
    return
  }
  $script:Failures = $script:Failures + 1
  if ($script:GiveUp) { return }
  if ($script:Failures -lt 3) { return }
  if (($script:Failures -lt 6) -and (Test-TashgheelPortOpen -Port $script:Port)) {
    # Something is listening but not answering our origin: do not kill it.
    return
  }
  $now = Get-Date
  $recent = New-Object System.Collections.ArrayList
  foreach ($t in @($script:Restarts)) {
    if (($now - $t).TotalMinutes -lt 10) { [void]$recent.Add($t) }
  }
  $script:Restarts = $recent
  if ($recent.Count -ge 5) {
    $script:GiveUp = $true
    Write-TrayLog 'gave up restarting the agent: five failures in ten minutes'
    Show-Balloon 'برنامج الطباعة مش راضي يقوم' 'افتح مجلد السجلات وابعت الملفات للدعم.'
    Set-Tooltip 'برنامج الطباعة واقف - افتح السجلات'
    return
  }
  [void]$script:Restarts.Add($now)
  $script:Failures = 0
  Write-TrayLog ('the agent is not answering, restarting it (attempt {0})' -f $recent.Count)
  Restart-Agent
}

function Update-Status {
  if (-not $script:UiOk) { return }
  $h = Get-TashgheelAgentHealth -Port $script:Port
  if ($h -and $h.status -eq 'ok') {
    $script:Failures = 0
    Set-Tooltip ('برنامج الطباعة شغال - إصدار {0}' -f $h.version)
    if ($script:ItemStatus) { $script:ItemStatus.Text = ('شغال - إصدار {0} - منفذ {1}' -f $h.version, $script:Port) }
    if ($script:ItemPaired) {
      if ($h.paired) { $script:ItemPaired.Text = 'مربوط بالبرنامج' } else { $script:ItemPaired.Text = 'مش مربوط - اربطه من صفحة الإعدادات' }
    }
  } else {
    Set-Tooltip 'برنامج الطباعة واقف - بحاول أشغله'
    if ($script:ItemStatus) { $script:ItemStatus.Text = 'واقف - بحاول أشغله' }
    if ($script:ItemPaired) { $script:ItemPaired.Text = 'مش مربوط' }
  }
}

# One tray per session. A second launch (Startup plus a double-click) exits.
$createdNew = $false
$script:Mutex = New-Object System.Threading.Mutex($true, 'Local\TashgheelPrintAgentTray', [ref]$createdNew)
if (-not $createdNew) {
  Write-TrayLog 'another tray is already running, this copy exits'
  exit 0
}

Write-TrayLog 'autostart self-heal: checking the startup entries'
try {
  $repair = Repair-TashgheelStartup -InstallDir $script:AppDir
  $note = 'self-heal ' + (Get-Date).ToString('s') + ': ' + $repair.Details
  Write-TrayLog $note
  Add-TashgheelAutostartNote -Text $note
} catch {
  Write-TrayLog ('autostart self-heal failed: ' + $_.Exception.Message)
}

# At logon the notification area may not exist yet, and an icon created before it
# is ready silently never appears. Give the desktop up to a minute to be there.
for ($i = 0; $i -lt 30; $i++) {
  if (Get-Process -Name 'explorer' -ErrorAction SilentlyContinue) { break }
  Start-Sleep -Seconds 2
}
if (-not (Get-Process -Name 'explorer' -ErrorAction SilentlyContinue)) {
  Write-TrayLog 'no Explorer yet after 60s, creating the icon anyway'
}

try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing

  $icon = $null
  if (Test-Path -LiteralPath $script:IconPath) {
    try { $icon = New-Object System.Drawing.Icon($script:IconPath) } catch { $icon = $null }
  }
  if (-not $icon) { $icon = [System.Drawing.SystemIcons]::Application }

  $script:Notify = New-Object System.Windows.Forms.NotifyIcon
  $script:Notify.Icon = $icon
  $script:Notify.Text = 'Tashgheel Print Agent'

  $menu = New-Object System.Windows.Forms.ContextMenuStrip
  $script:ItemStatus = New-Object System.Windows.Forms.ToolStripMenuItem
  $script:ItemStatus.Enabled = $false
  $script:ItemPrinters = New-Object System.Windows.Forms.ToolStripMenuItem
  $script:ItemPrinters.Enabled = $false
  $script:ItemPaired = New-Object System.Windows.Forms.ToolStripMenuItem
  $script:ItemPaired.Enabled = $false
  $itemLogs = New-Object System.Windows.Forms.ToolStripMenuItem
  $itemLogs.Text = 'فتح مجلد السجلات'
  $itemRestart = New-Object System.Windows.Forms.ToolStripMenuItem
  $itemRestart.Text = 'إعادة تشغيل برنامج الطباعة'
  $script:ItemStartup = New-Object System.Windows.Forms.ToolStripMenuItem
  $script:ItemStartup.Text = 'تشغيل مع ويندوز'
  $itemQuit = New-Object System.Windows.Forms.ToolStripMenuItem
  $itemQuit.Text = 'إيقاف برنامج الطباعة والخروج'

  [void]$menu.Items.Add($script:ItemStatus)
  [void]$menu.Items.Add($script:ItemPrinters)
  [void]$menu.Items.Add($script:ItemPaired)
  [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
  [void]$menu.Items.Add($itemLogs)
  [void]$menu.Items.Add($itemRestart)
  [void]$menu.Items.Add($script:ItemStartup)
  [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
  [void]$menu.Items.Add($itemQuit)

  $script:Notify.ContextMenuStrip = $menu
  $script:Notify.Visible = $true
  $script:UiOk = $true

  $menu.add_Opening({
    $h = Get-TashgheelAgentHealth -Port $script:Port
    if ($h -and $h.status -eq 'ok') {
      $script:ItemStatus.Text = ('شغال - إصدار {0} - منفذ {1}' -f $h.version, $script:Port)
      if ($h.elevated) {
        # A copy started as administrator cannot be stopped by the till's own user and
        # its autostart lands in the wrong place, so say it where he will see it.
        $script:ItemStatus.Text = ('شغال بصلاحيات مسؤول على حساب {0} - اقفله وشغّله بدبل كليك عادي' -f $h.user)
      }
      if ($h.paired) { $script:ItemPaired.Text = 'مربوط بالبرنامج' } else { $script:ItemPaired.Text = 'مش مربوط - اربطه من صفحة الإعدادات' }
    } else {
      $script:ItemStatus.Text = 'واقف - بحاول أشغله'
      $script:ItemPaired.Text = 'مش مربوط'
    }
    $count = 0
    try { $count = @(Get-Printer -ErrorAction Stop).Count } catch { $count = 0 }
    $script:ItemPrinters.Text = ('الطابعات على الكمبيوتر: {0}' -f $count)
    $script:ItemStartup.Checked = Test-TashgheelStartupEnabled
  })

  $itemLogs.add_Click({
    $dir = $script:HomeDir
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    Start-Process -FilePath explorer.exe -ArgumentList ('"{0}"' -f $dir)
  })

  $itemRestart.add_Click({
    Write-TrayLog 'restart from the tray menu'
    $script:GiveUp = $false
    $script:Restarts = New-Object System.Collections.ArrayList
    Restart-Agent
  })

  $script:ItemStartup.add_Click({
    if (Test-TashgheelStartupEnabled) {
      Disable-TashgheelStartup
      Write-TrayLog 'start with Windows turned off'
    } else {
      $installDir = Get-TashgheelInstallDir
      if ($script:AppDir.TrimEnd('\') -eq $installDir.TrimEnd('\')) {
        Enable-TashgheelStartup -InstallDir $script:AppDir
        Write-TrayLog 'start with Windows turned on'
      } else {
        Show-Balloon 'ثبّت البرنامج الأول' 'شغّل INSTALL.bat من فولدر النسخة، وبعد كده الخيار ده يشتغل.'
      }
    }
    $script:ItemStartup.Checked = Test-TashgheelStartupEnabled
  })

  $itemQuit.add_Click({
    Write-TrayLog 'quit from the tray menu'
    if ($script:Timer) { $script:Timer.Stop() }
    Stop-TashgheelAgent
    if ($script:Notify) {
      $script:Notify.Visible = $false
      $script:Notify.Dispose()
      $script:Notify = $null
    }
    [System.Windows.Forms.Application]::ExitThread()
  })

  $script:Timer = New-Object System.Windows.Forms.Timer
  $script:Timer.Interval = 5000
  $script:Timer.add_Tick({
    Invoke-Supervise
    try {
      # Registry reads only, on every tick: a startup entry that disappears, or
      # that Windows switches off, is repaired before the next restart instead of
      # after it. Repair itself is only called when one of these is wrong.
      $lnkName = (Split-Path -Leaf (Get-TashgheelStartupShortcutPath))
      $needsHeal = (-not (Test-TashgheelStartupEnabled -InstallDir $script:AppDir))
      if (-not $needsHeal) {
        $needsHeal = (Test-TashgheelStartupApprovedDisabled -Kind 'Run' -Name $script:TashgheelRunName)
      }
      if (-not $needsHeal) {
        $needsHeal = (Test-TashgheelStartupApprovedDisabled -Kind 'StartupFolder' -Name $lnkName)
      }
      if ($needsHeal) {
        Write-TrayLog 'autostart self-heal: the startup entry went missing while running'
        $again = Repair-TashgheelStartup -InstallDir $script:AppDir
        $line = 'self-heal ' + (Get-Date).ToString('s') + ': ' + $again.Details
        Write-TrayLog $line
        Add-TashgheelAutostartNote -Text $line
      }
    } catch {
      # Never again silently: a broken check here is invisible otherwise, and the
      # only symptom is that autostart quietly stops being repaired.
      if (-not $script:HealErrorLogged) {
        $script:HealErrorLogged = $true
        Write-TrayLog ('autostart check failed: ' + $_.Exception.Message)
      }
    }
  })
  $script:Timer.Start()

  Write-TrayLog ('tray started, app dir ' + $script:AppDir + ', port ' + $script:Port)
  Write-TrayLog 'tray icon is visible'
} catch {
  Write-TrayLog ('the tray icon is unavailable: ' + $_.Exception.Message + ' - running as a plain supervisor')
  $script:UiOk = $false
}

if (-not (Get-TashgheelAgentHealth -Port $script:Port)) {
  [void](Start-AgentHidden)
  if ($script:UiOk) { Show-Balloon 'برنامج الطباعة شغال' 'الطباعة بتروح على طول للطابعة، من غير أي نوافذ.' }
}

if ($script:UiOk) {
  Update-Status
  [System.Windows.Forms.Application]::Run()
  Write-TrayLog 'tray message loop ended'
} else {
  while ($true) {
    Invoke-Supervise
    Start-Sleep -Seconds 10
  }
}
