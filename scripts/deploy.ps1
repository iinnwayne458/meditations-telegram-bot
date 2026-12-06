$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host '[ERROR] Node.js is not installed. Download Node.js LTS from https://nodejs.org/' -ForegroundColor Red
    exit 1
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host '[ERROR] npm is not available in PATH. Reinstall Node.js LTS from https://nodejs.org/' -ForegroundColor Red
    exit 1
}

& node (Join-Path $PSScriptRoot 'deploy.mjs')
exit $LASTEXITCODE
