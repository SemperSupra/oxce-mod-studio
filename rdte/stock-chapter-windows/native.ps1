param(
    [Parameter(Mandatory)][string]$Root,
    [Parameter(Mandatory)][string]$Evidence,
    [ValidateSet('relay','second-signal','expiry')][string]$Target = 'relay',
    [Alias('LauncherRoot')][string]$InstalledRoot,
    [switch]$Resume
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Evidence | Out-Null
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ChapterInput {
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int height, bool repaint);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref Point p);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, ref Rect p);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint data, UIntPtr extra);
}
"@
[ChapterInput]::SetProcessDPIAware() | Out-Null
$engine = Join-Path $Root 'oxce-stock-windows-x64'
$config = Join-Path $Root 'config'
$user = Join-Path $Root 'user'
$profile = Join-Path $user 'signal-frontier'
$save = Join-Path $profile '_quick_.asav'
$log = Join-Path $user 'openxcom.log'
if ($InstalledRoot) {
    $config = Join-Path $Root 'settings/stock/chapter'
    New-Item -ItemType Directory -Force $config | Out-Null
} else {
    New-Item -ItemType Directory -Force $config,$profile | Out-Null
}
if (!$Resume) {
    @'
mods:
  - active: true
    id: signal-frontier
options:
  fullscreen: false
  displayWidth: 960
  displayHeight: 600
  geoscapeScale: 0
  battlescapeScale: 0
  keepAspectRatio: true
  autosave: false
  musicVolume: 0
  soundVolume: 0
  uiVolume: 0
'@ | Set-Content (Join-Path $config 'options.cfg')
}

function Confirm-GameForeground {
    if (!$script:guardGameInput -or [ChapterInput]::GetForegroundWindow() -eq $script:gameWindow) { return }
    $script:focusRecoveryCount++
    Save-Image "runner-focus-interruption-$script:focusRecoveryCount"
    [ChapterInput]::SetForegroundWindow($script:gameWindow) | Out-Null
    Start-Sleep -Milliseconds 250
    if ([ChapterInput]::GetForegroundWindow() -eq $script:gameWindow) { return }
    # Click the visible game title bar only if the OS confirms the hit targets the game.
    $title = [ChapterInput+Point]::new()
    $title.x = $script:origin.x + 15
    $title.y = $script:origin.y - 12
    if ([ChapterInput]::GetAncestor([ChapterInput]::WindowFromPoint($title), 2) -eq $script:gameWindow) {
        [ChapterInput]::SetCursorPos($title.x,$title.y) | Out-Null
        [ChapterInput]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
        [ChapterInput]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
        Start-Sleep -Milliseconds 300
    }
    if ([ChapterInput]::GetForegroundWindow() -ne $script:gameWindow) {
        throw 'A runner window blocked gameplay input. See the focus interruption capture.'
    }
}

function Click-Game([int]$X, [int]$Y, [switch]$Right) {
    Confirm-GameForeground
    $left = 2
    $up = 4
    if ($Right) { $left = 8; $up = 16 }
    [ChapterInput]::SetCursorPos($script:origin.x + $X - 27, $script:origin.y + $Y - 64) | Out-Null
    [ChapterInput]::mouse_event($left,0,0,0,[UIntPtr]::Zero)
    Start-Sleep -Milliseconds 90
    [ChapterInput]::mouse_event($up,0,0,0,[UIntPtr]::Zero)
    Start-Sleep -Milliseconds 420
}

function Press-Game([string]$Keys) {
    Confirm-GameForeground
    [System.Windows.Forms.SendKeys]::SendWait($Keys)
    Start-Sleep -Milliseconds 550
}

function Save-Image([string]$Name) {
    $bitmap = [System.Drawing.Bitmap]::new(960,600)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
        $graphics.CopyFromScreen($script:origin.x,$script:origin.y,0,0,$bitmap.Size)
        $bitmap.Save((Join-Path $Evidence "$Name.png"),[System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}

function Save-Check([string]$Stage) {
    $receipt = Join-Path $Evidence "$Stage.json"
    $before = if (Test-Path -LiteralPath $save) { (Get-Item -LiteralPath $save).LastWriteTimeUtc }
    Press-Game '{F5}'
    if (!(Test-Path -LiteralPath $save) -or (Get-Item -LiteralPath $save).LastWriteTimeUtc -eq $before) {
        return $false
    }
    $clockArgument = if ($Stage -eq 'expired') { @('--not-before', $script:expiryMinimum) } else { @() }
    & python (Join-Path $PSScriptRoot 'check-save.py') $save $Stage $receipt $Target @clockArgument
    if ($LASTEXITCODE -eq 0) { return $true }
    if ($LASTEXITCODE -eq 3) { return $false }
    throw "Unable to parse the stock save at $Stage"
}

function Assert-Stage([string]$Stage) {
    if (!(Save-Check $Stage)) { throw "The stock save did not reach $Stage" }
}

function Start-Project([string]$Name) {
    Click-Game 874 118
    Click-Game 781 452
    Click-Game 267 616
    Save-Image "available-$Name"
    Click-Game 491 236
    foreach ($scientist in 1..4) { Click-Game 631 385 }
    Save-Image "staffed-$Name"
    Click-Game 673 524
    Click-Game 673 524
    Click-Game 742 616
    Click-Game 785 648
}

function Wait-Research([string]$Stage) {
    for ($step = 1; $step -le 12; $step++) {
        Click-Game 935 502
        Start-Sleep -Milliseconds 350
        Save-Image "$Stage-clock-$step"
        Click-Game 409 532
        Click-Game 409 532
        Click-Game 509 566
        Click-Game 842 419
        # A completion dialog can open Current Research when a new project is available.
        Click-Game 742 616
        if ($Stage -eq 'expired') { Click-Game 507 622 }
        if (Save-Check $Stage) { return }
    }
    throw "The stock clock did not reach $Stage"
}

$env:SDL_AUDIODRIVER = 'dummy'
$game = $null
$launcher = $null
$replayComplete = $false
try {
    $deadline = (Get-Date).AddSeconds(65)
    if ($InstalledRoot) {
        $receiptName = if ($Resume) { 'reopen.json' } else { 'first-open.json' }
        $launchReceipt = Join-Path $Root $receiptName
        $arguments = "--data-home `"$Root`" --mode play --variant stock --slot chapter --result `"$launchReceipt`""
        if ($Resume) { $arguments += ' --load _quick_.asav' }
        $launcher = Start-Process -FilePath (Join-Path $InstalledRoot 'Launcher.exe') -ArgumentList $arguments -PassThru
        while (!(Test-Path -LiteralPath $launchReceipt) -and (Get-Date) -lt $deadline) {
            if ($launcher.HasExited) { throw "Installed launcher exited during startup ($($launcher.ExitCode))" }
            Start-Sleep -Milliseconds 250
        }
        $started = Get-Content -Raw -LiteralPath $launchReceipt | ConvertFrom-Json
        if ($started.status -ne 'running' -or
            $started.engine_sha256 -ne '705f4aacbc15c8c28c01818617187454a077b8dfd432adfd95bb77e8443dab8c') {
            throw 'The installed launcher did not start the pinned stock engine'
        }
        $game = Get-Process -Id $started.pid
        $user = Join-Path $started.profile 'user'
        $save = Join-Path $user 'signal-frontier/_quick_.asav'
        $log = Join-Path $user 'openxcom.log'
    } else {
        $game = Start-Process -FilePath (Join-Path $engine 'OpenXcom.exe') -WorkingDirectory $Root -ArgumentList "-data `"$engine/data`" -user `"$user`" -cfg `"$config`" -master signal-frontier" -PassThru
    }
    do {
        $game.Refresh()
        if ($game.HasExited) { throw "OpenXcom exited during startup ($($game.ExitCode))" }
        $ready = $game.MainWindowHandle -ne 0 -and (Test-Path -LiteralPath $log) -and (Select-String -Quiet -LiteralPath $log -Pattern 'OpenXcom started successfully!')
        if (!$ready) { Start-Sleep -Milliseconds 500 }
    } until ($ready -or (Get-Date) -ge $deadline)
    if (!$ready) { throw 'The stock engine did not finish starting' }
    $window = $game.MainWindowHandle
    [ChapterInput]::MoveWindow($window,15,12,990,670,$true) | Out-Null
    [ChapterInput]::SetForegroundWindow($window) | Out-Null
    Start-Sleep -Milliseconds 850
    $script:origin = [ChapterInput+Point]::new()
    $rect = [ChapterInput+Rect]::new()
    if (![ChapterInput]::ClientToScreen($window,[ref]$script:origin) -or
        ![ChapterInput]::GetClientRect($window,[ref]$rect) -or $rect.right -lt 960 -or $rect.bottom -lt 600) {
        throw 'The Windows runner could not provide a complete stock game viewport'
    }

    if ($Resume) {
        $script:gameWindow = $window
        $script:guardGameInput = $env:WINDOWS11_ARM_RDTE -eq 'true'
        Assert-Stage 'withdrawn'
        Save-Image '01-restored-campaign'
        $replayComplete = $true
        return
    }

    $foreground = [ChapterInput]::GetForegroundWindow()
    if ($env:WINDOWS11_ARM_RDTE -eq 'true' -and $foreground -ne $window) {
        [uint32]$owner = 0
        [ChapterInput]::GetWindowThreadProcessId($foreground, [ref]$owner) | Out-Null
        $process = Get-Process -Id $owner -ErrorAction SilentlyContinue
        # The clean Windows 11 runner can launch its privacy page after setup.
        if ($process.ProcessName -eq 'WWAHost' -and $process.SessionId -eq $game.SessionId) {
            Save-Image '00-runner-privacy-overlay'
            Stop-Process -InputObject $process -Force
            Start-Sleep -Milliseconds 1200
            [ChapterInput]::SetForegroundWindow($window) | Out-Null
            Start-Sleep -Milliseconds 850
            $foreground = [ChapterInput]::GetForegroundWindow()
            $owner = 0
            [ChapterInput]::GetWindowThreadProcessId($foreground, [ref]$owner) | Out-Null
            $process = Get-Process -Id $owner -ErrorAction SilentlyContinue
        }
        if ($process.ProcessName -in @('SearchHost', 'StartMenuExperienceHost')) {
            Save-Image '00-runner-start-menu'
            Press-Game '{ESC}'
            [ChapterInput]::SetForegroundWindow($window) | Out-Null
            Start-Sleep -Milliseconds 850
            $foreground = [ChapterInput]::GetForegroundWindow()
        }
    }
    Save-Image '01-stock-menu'
    if ($foreground -ne $window) {
        [uint32]$owner = 0
        [ChapterInput]::GetWindowThreadProcessId($foreground, [ref]$owner) | Out-Null
        $process = Get-Process -Id $owner -ErrorAction SilentlyContinue
        throw "The stock game did not receive foreground input. Foreground process: $($process.ProcessName)"
    }
    $script:gameWindow = $window
    $script:guardGameInput = $env:WINDOWS11_ARM_RDTE -eq 'true'
    Click-Game 350 360
    Click-Game 505 186
    Press-Game '{ENTER}'
    Click-Game 432 400
    Press-Game 'Aster{ENTER}'
    Assert-Stage 'start'
    Press-Game '{F9}'
    Assert-Stage 'start'
    Save-Image '02-reloaded-fresh-campaign'

    Start-Project 'calibration'
    Wait-Research 'calibrated'
    Start-Project 'passive-survey'
    Wait-Research 'surveyed'
    Start-Project 'relay'
    Wait-Research 'followups'
    Save-Image '03-both-followup-sites'
    Press-Game '{F9}'
    Assert-Stage 'followups'
    Save-Image '04-reloaded-research-and-sites'

    $state = Get-Content -Raw (Join-Path $Evidence 'followups.json') | ConvertFrom-Json
    if ($Target -eq 'expiry') {
        $time = $state.time
        $detectedAt = [datetime]::new($time.year,$time.month,$time.day,$time.hour,$time.minute,$time.second)
        $script:expiryMinimum = $detectedAt.AddHours(60).ToString('s')
        Wait-Research 'expired'
        Copy-Item -LiteralPath (Join-Path $Evidence 'expired.json') -Destination (Join-Path $Evidence 'expired-before-reload.json')
        Save-Image '05-expired-before-reload'
        Press-Game '{F9}'
        Assert-Stage 'expired'
        Save-Image '06-expired-after-reload'
        return
    }

    for ($turn = 0; !$state.target_marker.visible -and $turn -lt 3; $turn++) {
        $centerX = if ($state.target_marker.center_toward -eq 'east') { 602 } else { 220 }
        Click-Game $centerX 363 -Right
        Assert-Stage 'followups'
        $state = Get-Content -Raw (Join-Path $Evidence 'followups.json') | ConvertFrom-Json
    }
    if (!$state.target_marker.visible) { throw "The $Target site is outside the visible globe" }
    Click-Game $state.target_marker.x $state.target_marker.y
    Click-Game 409 453
    Click-Game 152 310
    Click-Game 305 394
    Click-Game 931 461
    Start-Sleep -Milliseconds 1100
    Save-Image '05-landing'
    Click-Game 267 545
    Save-Image '06-briefing'
    Click-Game 507 583
    Save-Image '06b-inventory'
    Click-Game 792 100
    Press-Game '{ENTER}'
    Assert-Stage 'tactical'
    Press-Game '{F9}'
    Assert-Stage 'tactical'
    Save-Image '07-tactical-reload'
    Press-Game 'a'
    Click-Game 251 418
    Save-Image '08-withdrawal-debrief'
    Click-Game 135 621
    Assert-Stage 'withdrawn'
    Save-Image '09-return-with-other-site-available'
    $replayComplete = $true
} finally {
    if (Test-Path -LiteralPath $log) {
        $lines = @(Get-Content -LiteralPath $log)
        @{
            warnings = @($lines | Select-String '\[WARN(?:ING)?\]').Count
            errors = @($lines | Select-String '\[(ERROR|FATAL)\]').Count
            stock = 'OpenXcom Extended 8.6.5'
            scope = if ($Target -eq 'expiry') {
                'fresh campaign, passive research, both follow-up sites, expiry and reload'
            } else {
                'fresh campaign, passive research, both follow-up sites, tactical reload and withdrawal'
            }
            target = $Target
            audio = 'not evaluated'
            tactical = 'see tactical and withdrawal state receipts'
        } | ConvertTo-Json | Set-Content (Join-Path $Evidence 'runtime-summary.json')
    }
    if ($launcher -and $replayComplete) {
        if (!$game.CloseMainWindow() -or !$game.WaitForExit(20000) -or !$launcher.WaitForExit(30000)) {
            throw 'The installed game and launcher did not close normally'
        }
        $finished = Get-Content -Raw -LiteralPath $launchReceipt | ConvertFrom-Json
        if ($finished.exit_code -ne 0 -or $launcher.ExitCode -ne 0 -or $finished.status -ne 'exited') {
            throw 'The installed launcher did not commit a normal session'
        }
        $persisted = Join-Path $Root "saves/signal-frontier/chapter/versions/$($finished.save_version)/_quick_.asav"
        $receipt = Get-Content -Raw (Join-Path $Evidence 'withdrawn.json') | ConvertFrom-Json
        if ((Get-FileHash -LiteralPath $persisted).Hash -ne $receipt.save_sha256) {
            throw 'The installer save store did not preserve the checked native save bytes'
        }
        @{
            engine_sha256 = $finished.engine_sha256
            game_sha256 = $finished.game_sha256
            parent_save_version = $finished.parent_save_version
            save_version = $finished.save_version
            save_sha256 = $receipt.save_sha256
            engine_exit = $finished.exit_code
            warnings = $finished.engine_warning_lines
            errors = $finished.engine_error_fatal_lines
        } | ConvertTo-Json | Set-Content (Join-Path $Evidence 'installed-session.json')
    } elseif ($game -and !$game.HasExited) {
        Stop-Process -Id $game.Id
    }
}
