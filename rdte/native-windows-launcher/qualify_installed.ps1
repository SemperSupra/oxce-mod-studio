param(
    [Parameter(Mandatory)][string]$Work,
    [Parameter(Mandatory)][string]$Evidence
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Evidence | Out-Null
$installed = Join-Path $Work 'installed'
$homeRoot = Join-Path $Work 'player'
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier'
$setup = Join-Path $Work 'oxce-signal-frontier-setup-x64.exe'
Copy-Item -LiteralPath (Join-Path $Work 'evidence/package-result.json') -Destination $Evidence

$install = Start-Process -FilePath $setup -ArgumentList "/S /D=$installed" -PassThru
if (!$install.WaitForExit(90000) -or $install.ExitCode -ne 0) { throw 'Per-user installation failed' }
if ((Get-ItemProperty -LiteralPath $uninstallKey).InstallLocation -ne $installed) {
    throw 'The installed location did not match the current-user registry entry'
}

$replay = Join-Path $PSScriptRoot '../stock-chapter-windows/native.ps1'
$first = Join-Path $Evidence 'first'
$reopen = Join-Path $Evidence 'reopen'
& $replay -Root $homeRoot -Evidence $first -InstalledRoot $installed
& $replay -Root $homeRoot -Evidence $reopen -InstalledRoot $installed -Resume
$original = Get-Content -Raw (Join-Path $first 'installed-session.json') | ConvertFrom-Json
$restored = Get-Content -Raw (Join-Path $reopen 'installed-session.json') | ConvertFrom-Json
if ($restored.parent_save_version -ne $original.save_version) {
    throw 'The fresh installed process did not reopen its previous native save version'
}

$uninstall = Start-Process -FilePath (Join-Path $installed 'Uninstall.exe') -ArgumentList "/S _?=$installed" -PassThru
if (!$uninstall.WaitForExit(90000) -or $uninstall.ExitCode -ne 0) { throw 'Uninstall failed' }
$saveRoot = Join-Path $homeRoot 'saves/signal-frontier/chapter'
$pointer = Get-Content -Raw (Join-Path $saveRoot 'current.json') | ConvertFrom-Json
$preserved = Join-Path $saveRoot "versions/$($pointer.version)/_quick_.asav"
if ((Test-Path -LiteralPath $uninstallKey) -or
    (Test-Path -LiteralPath (Join-Path $installed 'Launcher.exe')) -or
    (Test-Path -LiteralPath (Join-Path $installed 'engines/stock/OpenXcom.exe')) -or
    $pointer.version -ne $restored.save_version -or
    (Get-FileHash -LiteralPath $preserved).Hash -ne $restored.save_sha256) {
    throw 'Uninstall did not remove the application and preserve the exact latest campaign save'
}

@{
    per_user_install = $true
    used_stock_launcher = $true
    cold_reopen = $true
    removed_application = $true
    latest_save_preserved = $true
    save_sha256 = $restored.save_sha256
    game_sha256 = $restored.game_sha256
    engine_sha256 = $restored.engine_sha256
} | ConvertTo-Json | Set-Content (Join-Path $Evidence 'installer-verification.json')
