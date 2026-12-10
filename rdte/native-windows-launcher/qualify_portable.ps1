param(
    [Parameter(Mandatory)][string]$Work,
    [Parameter(Mandatory)][string]$Evidence
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Evidence | Out-Null
$resultFile = Join-Path $Work 'evidence/package-result.json'
$package = Get-Content -Raw -LiteralPath $resultFile | ConvertFrom-Json
$archive = Join-Path $Work $package.portable.path
$homeRoot = Join-Path $Work 'player'
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\OXCE-SignalFrontier'
if ($package.installation -ne 'PORTABLE_ONLY' -or
    (Get-FileHash -LiteralPath $archive).Hash -ne $package.portable.sha256 -or
    (Test-Path -LiteralPath $uninstallKey)) {
    throw 'The verified portable archive requires a clean runner with no existing installation'
}
Copy-Item -LiteralPath $resultFile -Destination $Evidence

$originalManifest = Join-Path $Work 'OXCE-SignalFrontier/package-manifest.json'
$manifestHash = (Get-FileHash -LiteralPath $originalManifest).Hash
$manifest = Get-Content -Raw -LiteralPath $originalManifest | ConvertFrom-Json

function Assert-PortableTree([string]$Root) {
    if ((Get-FileHash -LiteralPath (Join-Path $Root 'package-manifest.json')).Hash -ne $manifestHash -or
        @(Get-ChildItem -LiteralPath $Root -Recurse -Force -File).Count -ne $package.files) {
        throw 'The portable manifest or member inventory changed'
    }
    foreach ($entry in $manifest.files) {
        $file = Get-Item -LiteralPath (Join-Path $Root $entry.path)
        if ($file.Length -ne $entry.bytes -or (Get-FileHash -LiteralPath $file.FullName).Hash -ne $entry.sha256) {
            throw "Portable member differs from the package manifest: $($entry.path)"
        }
    }
}

$firstPath = Join-Path $Work 'First portable location'
$relocatedPath = Join-Path $Work 'Relocated portable location'
Expand-Archive -LiteralPath $archive -DestinationPath $firstPath
$firstRoot = Join-Path $firstPath 'OXCE-SignalFrontier'
$replay = Join-Path $PSScriptRoot '../stock-chapter-windows/native.ps1'
$first = Join-Path $Evidence 'first'
$reopen = Join-Path $Evidence 'reopen'
& $replay -Root $homeRoot -Evidence $first -LauncherRoot $firstRoot -Target 'second-signal'
Assert-PortableTree $firstRoot

Expand-Archive -LiteralPath $archive -DestinationPath $relocatedPath
$relocatedRoot = Join-Path $relocatedPath 'OXCE-SignalFrontier'
& $replay -Root $homeRoot -Evidence $reopen -LauncherRoot $relocatedRoot -Target 'second-signal' -Resume
Assert-PortableTree $relocatedRoot
$original = Get-Content -Raw (Join-Path $first 'installed-session.json') | ConvertFrom-Json
$restored = Get-Content -Raw (Join-Path $reopen 'installed-session.json') | ConvertFrom-Json
if ($restored.parent_save_version -ne $original.save_version -or
    (Test-Path -LiteralPath $uninstallKey)) {
    throw 'The relocated launcher did not restore the previous save cleanly'
}

@{
    portable_archive_sha256 = $package.portable.sha256
    portable_members = $package.files
    used_stock_launcher = $true
    reopened_from_a_different_extraction = $true
    both_extracted_trees_unchanged = $true
    installation_registry_entry = $false
    save_sha256 = $restored.save_sha256
    game_sha256 = $restored.game_sha256
    engine_sha256 = $restored.engine_sha256
} | ConvertTo-Json | Set-Content (Join-Path $Evidence 'portable-verification.json')
