param(
    [Parameter(Mandatory)][string]$Root,
    [Parameter(Mandatory)][string]$Evidence,
    [ValidateSet('relay','second-signal','expiry')][string]$Target = 'relay',
    [ValidateSet('stock','modlab')][string]$Runtime = 'stock',
    [string]$InitialCampaign,
    [switch]$CaptureInitialCampaign,
    [switch]$ObserverTrace
)
$ErrorActionPreference = 'Stop'
if ($CaptureInitialCampaign -and $InitialCampaign) { throw 'Choose a fresh capture or an initial campaign' }
if ($ObserverTrace -and $Runtime -ne 'modlab') { throw 'Observer tracing requires ModLab' }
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
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref Point p);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, ref Rect p);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint data, UIntPtr extra);
}
"@
[ChapterInput]::SetProcessDPIAware() | Out-Null
$engine = Join-Path $Root "oxce-$Runtime-windows-x64"
$config = Join-Path $Root 'config'
$user = Join-Path $Root 'user'
$profile = Join-Path $user 'signal-frontier'
$save = Join-Path $profile '_quick_.asav'
$log = Join-Path $user 'openxcom.log'
New-Item -ItemType Directory -Force $config,$profile | Out-Null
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

function Click-Game([int]$X, [int]$Y, [switch]$Right) {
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
$trace = Join-Path $Root 'compile-trace.jsonl'
$correlation = 'sf-windows-chapter-parity'
$env:OXCE_COMPILE_TRACE = if ($ObserverTrace) { $trace } else { $null }
$env:OXCE_CORRELATION_ID = if ($ObserverTrace) { $correlation } else { $null }
$env:OXCE_VALIDATE_RULESETS = $null
$arguments = "-data `"$engine/data`" -user `"$user`" -cfg `"$config`" -master signal-frontier"
if ($InitialCampaign) {
    Copy-Item -LiteralPath $InitialCampaign -Destination $save
    (Get-FileHash -LiteralPath $save -Algorithm SHA256).Hash.ToLowerInvariant() |
        Set-Content (Join-Path $Evidence 'initial-campaign-sha256.txt')
    $arguments += ' -load _quick_.asav'
}
$game = Start-Process -FilePath (Join-Path $engine 'OpenXcom.exe') -WorkingDirectory $Root -ArgumentList $arguments -PassThru
try {
    $deadline = (Get-Date).AddSeconds(65)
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

    Save-Image '01-engine-entry'
    if (!$InitialCampaign) {
        Click-Game 350 360
        Click-Game 505 186
        Press-Game '{ENTER}'
        Click-Game 432 400
        Press-Game 'Aster{ENTER}'
    }
    Assert-Stage 'start'
    if ($CaptureInitialCampaign) {
        Copy-Item -LiteralPath $save -Destination (Join-Path $Evidence 'initial-campaign.asav')
        return
    }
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
} finally {
    if (!$game.HasExited) { Stop-Process -Id $game.Id }
    if (Test-Path -LiteralPath $log) {
        $lines = @(Get-Content -LiteralPath $log)
        @{
            warnings = @($lines | Select-String '\[WARN(?:ING)?\]').Count
            errors = @($lines | Select-String '\[(ERROR|FATAL)\]').Count
            runtime = $Runtime
            engine_executable_sha256 = (Get-FileHash -LiteralPath (Join-Path $engine 'OpenXcom.exe') -Algorithm SHA256).Hash.ToLowerInvariant()
            observer_trace_requested = [bool]$ObserverTrace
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
    if ($InitialCampaign) {
        & python (Join-Path $PSScriptRoot 'check-trace.py') $trace $correlation $Evidence ([int][bool]$ObserverTrace)
        if ($LASTEXITCODE -ne 0) { throw 'Observer trace did not match the requested mode' }
    }
}
