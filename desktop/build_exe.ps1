<#
.SYNOPSIS
    Compile le logiciel Windows léger CCMVR_Portail_Desktop.exe
.DESCRIPTION
    Empaquette l'application web et le moteur Python de synchronisation automatique
    dans un exécutable autonome dans desktop\dist\CCMVR_Portail_Desktop.exe
#>

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
$DesktopDir = $PSScriptRoot

Write-Host "=== Préparation du package web_root temporaire ===" -ForegroundColor Cyan
$StageWeb = Join-Path $DesktopDir "build\web_root"
if (Test-Path $StageWeb) { Remove-Item $StageWeb -Recurse -Force }
New-Item -ItemType Directory -Path $StageWeb -Force | Out-Null

foreach ($item in @("index.html", "logo-collectivite.png", "manifest.webmanifest", "sw.js", "css", "js", "docs", "assets", "modules")) {
    $src = Join-Path $RootDir $item
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination $StageWeb -Recurse -Force
    }
}

Write-Host "=== Compilation PyInstaller en cours ===" -ForegroundColor Cyan
Push-Location $DesktopDir
try {
    python -m PyInstaller `
        --noconfirm `
        --clean `
        --windowed `
        --onefile `
        --name "CCMVR_Portail_Desktop" `
        --icon "ccmvr_icon.ico" `
        --add-data "build\web_root;web_root" `
        --hidden-import "webview" `
        --hidden-import "clr" `
        "ccmvr_desktop.py"
    if ($LASTEXITCODE -ne 0) {
        throw "Compilation PyInstaller échouée (code retour $LASTEXITCODE)."
    }
} finally {
    Pop-Location
}

$ExePath = Join-Path $DesktopDir "dist\CCMVR_Portail_Desktop.exe"
if (-not (Test-Path $ExePath)) {
    throw "Exécutable introuvable après compilation : $ExePath"
}
Write-Host "✅ Exécutable généré : $ExePath" -ForegroundColor Green
