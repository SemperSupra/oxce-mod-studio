param(
    [Parameter(Mandatory)][string]$Root,
    [Parameter(Mandatory)][string]$Checkpoint,
    [Parameter(Mandatory)][string]$Evidence,
    [Parameter(Mandatory)][ValidateSet('audible','muted')][string]$Mode
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Evidence | Out-Null
$engine = Join-Path $Root 'oxce-stock-windows-x64'
$user = Join-Path $Root 'user'
$profile = Join-Path $user 'signal-frontier'
$config = Join-Path $Root 'cfg'
$audio = Join-Path $Root 'geoscape.pcm'
$log = Join-Path $user 'openxcom.log'
New-Item -ItemType Directory -Force $profile,$config | Out-Null
if ((Get-FileHash -LiteralPath $Checkpoint).Hash -ine '35a0c346b5fec8d0966fbfa918219cf4dd029f92069e1a4acb5039aa05da8e59') {
    throw 'The publicly generated stock checkpoint changed'
}
Copy-Item -LiteralPath $Checkpoint -Destination (Join-Path $profile '_quick_.asav')
python (Join-Path $PSScriptRoot 'check-disk-audio.py') fixture (Join-Path $engine 'data/SF_ORIGINAL/SOUND/gmgeo1.wav')
if ($LASTEXITCODE -ne 0) { throw 'Synthetic music fixture generation failed' }
$volume = if ($Mode -eq 'audible') { 96 } else { 0 }
@"
mods:
  - active: true
    id: signal-frontier
options:
  fullscreen: false
  displayWidth: 960
  displayHeight: 600
  autosave: false
  audioSampleRate: 22050
  audioBitDepth: 16
  musicVolume: $volume
  soundVolume: 0
  uiVolume: 0
"@ | Set-Content (Join-Path $config 'options.cfg')
$env:SDL_AUDIODRIVER = 'disk'
$env:SDL_DISKAUDIOFILE = $audio
$arguments = "-data `"$engine/data`" -user `"$user`" -cfg `"$config`" -master signal-frontier -load _quick_.asav"
$game = Start-Process -FilePath (Join-Path $engine 'OpenXcom.exe') -WorkingDirectory $Root -ArgumentList $arguments -PassThru
try {
    $deadline = (Get-Date).AddSeconds(65)
    do {
        $game.Refresh()
        if ($game.HasExited) { throw "Stock OXCE exited while opening the audio test: $($game.ExitCode)" }
        $ready = (Test-Path -LiteralPath $log) -and (Select-String -Quiet -LiteralPath $log -Pattern 'OpenXcom started successfully!')
        if (!$ready) { Start-Sleep -Milliseconds 500 }
    } until ($ready -or (Get-Date) -ge $deadline)
    if (!$ready) { throw 'Stock engine startup marker was missing' }
    Start-Sleep -Seconds 10
    $game.Refresh()
    if ($game.HasExited) { throw "Stock OXCE exited during capture: $($game.ExitCode)" }
} finally {
    if (!$game.HasExited) {
        [void]$game.CloseMainWindow()
        if (!$game.WaitForExit(3000)) { Stop-Process -Id $game.Id }
    }
}
$lines = @(Get-Content -LiteralPath $log)
$summary = @{
    runtime = 'OpenXcom Extended 8.6.5'
    audio_backend = 'SDL disk'
    purpose = 'Synthetic geoscape audio control'
    warnings = @($lines | Select-String '\[WARN(?:ING)?\]').Count
    errors = @($lines | Select-String '\[(ERROR|FATAL)\]').Count
}
$summary | ConvertTo-Json | Set-Content (Join-Path $Evidence 'runtime.json')
if ($summary.errors) { throw 'The stock engine logged an audio control error' }
python (Join-Path $PSScriptRoot 'check-disk-audio.py') $Mode $audio |
    Tee-Object -FilePath (Join-Path $Evidence 'pcm-verification.json')
if ($LASTEXITCODE -ne 0) { throw 'Synthetic PCM did not match the requested control' }
if ((Get-Item -LiteralPath $audio).Length -gt 4MB) { throw 'Synthetic capture exceeds the evidence limit' }
Copy-Item -LiteralPath $audio -Destination $Evidence
