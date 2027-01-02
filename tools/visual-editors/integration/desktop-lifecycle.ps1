param(
    [Parameter(Mandatory)][string]$CodeCli,
    [Parameter(Mandatory)][string]$Packages,
    [Parameter(Mandatory)][string]$Profile
)
$ErrorActionPreference = 'Stop'
# All commands operate on a disposable extension directory and user-data directory.
# Retain a transcript in the profile so a failed run identifies the exact operation.
New-Item -ItemType Directory -Path $Profile -ErrorAction Stop | Out-Null
Start-Transcript -Path (Join-Path $Profile 'desktop-lifecycle.log') | Out-Null
$profileArgs = @('--user-data-dir', (Join-Path $Profile 'data'), '--extensions-dir', (Join-Path $Profile 'extensions'))
function Invoke-Code([string[]]$Arguments) {
    $output = & $CodeCli @profileArgs @Arguments
    if ($LASTEXITCODE -ne 0) { throw "VS Code command failed: $Arguments ($LASTEXITCODE). $output" }
    return $output
}
function Require-Extension([string]$Expected) {
    $installed = @(Invoke-Code @('--list-extensions', '--show-versions'))
    if ($installed -notcontains $Expected) { throw "Expected $Expected in desktop extension inventory. Found $installed" }
}
try {
    $previous = 'sempersupra.visual-editors-web@0.1.0'
    $current = 'sempersupra.visual-editors-web@0.1.2'
    $rules = 'sempersupra.oxce-ruleset-web@0.1.0'
    Invoke-Code @('--install-extension', (Join-Path $Packages 'visual-editors-web-0.1.0.vsix'), '--force')
    Require-Extension $previous
    Invoke-Code @('--install-extension', (Join-Path $Packages 'visual-editors-web-0.1.2.vsix'), '--force')
    Require-Extension $current
    Invoke-Code @('--install-extension', (Join-Path $Packages 'oxce-ruleset-web-0.1.0.vsix'), '--force')
    Require-Extension $rules
    foreach ($id in 'sempersupra.visual-editors-web', 'sempersupra.oxce-ruleset-web') {
        Invoke-Code @('--uninstall-extension', $id)
    }
    $installed = @(Invoke-Code @('--list-extensions', '--show-versions'))
    if ($installed -match '^sempersupra\.(visual-editors-web|oxce-ruleset-web)@') { throw "Uninstall left an editor registered: $installed" }
    Write-Output 'Desktop extension installation, Visual Editors upgrade and removal passed.'
} finally {
    Stop-Transcript | Out-Null
}
