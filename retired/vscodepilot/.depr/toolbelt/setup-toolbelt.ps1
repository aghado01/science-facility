#Requires -Version 7.0
<#
.SYNOPSIS
Setup script to copy toolbelt modules into the VS Code extension project.

.DESCRIPTION
Copies necessary TypeScript files and PowerShell modules from the copilot-toolbelt
repository into the extension's src/toolbelt/ directory.

.PARAMETER ToolbeltPath
Path to the copilot-toolbelt source directory. Defaults to relative path.

.PARAMETER Force
Overwrite existing files.

.EXAMPLE
.\setup-toolbelt.ps1

.EXAMPLE
.\setup-toolbelt.ps1 -ToolbeltPath "C:\path\to\toolbelt" -Force
#>
[CmdletBinding()]
param(
    [Parameter()]
    [string]$ToolbeltPath = ".\src\toolbelt",

    [Parameter()]
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

Write-Host "🔧 Setting up toolbelt modules for VS Code extension..." -ForegroundColor Cyan

# Resolve paths
$toolbeltSrc = Resolve-Path $ToolbeltPath -ErrorAction SilentlyContinue
if (-not $toolbeltSrc) {
    Write-Host "❌ Toolbelt source not found at: $ToolbeltPath" -ForegroundColor Red
    Write-Host "   Please provide correct path with -ToolbeltPath parameter" -ForegroundColor Yellow
    exit 1
}

$extensionToolbeltDir = Join-Path $PSScriptRoot "src\toolbelt"

Write-Host "📁 Source: $toolbeltSrc" -ForegroundColor Gray
Write-Host "📁 Target: $extensionToolbeltDir" -ForegroundColor Gray

# Create target directory
if (-not (Test-Path $extensionToolbeltDir)) {
    New-Item -ItemType Directory -Path $extensionToolbeltDir -Force | Out-Null
    Write-Host "   ✅ Created src/toolbelt/ directory" -ForegroundColor Green
}

# Files to copy
$filesToCopy = @(
    'copilot-toolbelt.ts',
    'copilot-toolbelt.d.ts',
    'jso-blackbelt.ts',
    'jso-blackbelt.d.ts',
    'power-tools.ts',
    'power-tools.d.ts',
    'safe-shell.ts',
    'safe-shell.d.ts',
    'jso-engine.psm1'
)

Write-Host "`n📦 Copying toolbelt files..." -ForegroundColor Yellow

$copiedCount = 0
$skippedCount = 0

foreach ($file in $filesToCopy) {
    $sourcePath = Join-Path $toolbeltSrc $file
    $targetPath = Join-Path $extensionToolbeltDir $file

    if (-not (Test-Path $sourcePath)) {
        Write-Host "   ⚠️  Source file not found: $file" -ForegroundColor Yellow
        continue
    }

    if ((Test-Path $targetPath) -and -not $Force) {
        Write-Host "   ⏭️  Skipped (exists): $file" -ForegroundColor Gray
        $skippedCount++
        continue
    }

    Copy-Item -Path $sourcePath -Destination $targetPath -Force
    Write-Host "   ✅ Copied: $file" -ForegroundColor Green
    $copiedCount++
}

Write-Host "`n📊 Summary:" -ForegroundColor Cyan
Write-Host "   Copied: $copiedCount files" -ForegroundColor Green
Write-Host "   Skipped: $skippedCount files" -ForegroundColor Gray

Write-Host "`n✨ Setup complete!" -ForegroundColor Green
Write-Host "`n💡 Next steps:" -ForegroundColor Yellow
Write-Host "   1. npm install" -ForegroundColor Gray
Write-Host "   2. npm run watch" -ForegroundColor Gray
Write-Host "   3. Press F5 to launch extension" -ForegroundColor Gray
