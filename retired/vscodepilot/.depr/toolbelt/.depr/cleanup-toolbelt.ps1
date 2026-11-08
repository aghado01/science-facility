# cleanup-toolbelt.ps1
# Reorganizes toolbelt directory for VS Code tool integration

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

Write-Host "=== Toolbelt Directory Cleanup ===" -ForegroundColor Cyan

# 1. Move safe-shell reports to reports/
Write-Host "`n[1/8] Moving safe-shell reports..." -ForegroundColor Yellow
Move-Item "$root\SAFE-SHELL-SUMMARY.md" "$root\reports\" -Force
Move-Item "$root\SAFE-SHELL-INDEX.md" "$root\reports\" -Force
Write-Host "  ✓ Moved SAFE-SHELL-SUMMARY.md, SAFE-SHELL-INDEX.md" -ForegroundColor Green

# 2. Move safe-shell documentation to docs/
Write-Host "`n[2/8] Moving safe-shell documentation..." -ForegroundColor Yellow
Move-Item "$root\SAFE-SHELL-DESIGN.md" "$root\docs\" -Force
Move-Item "$root\SAFE-SHELL-CHEATSHEET.md" "$root\docs\" -Force
Move-Item "$root\INTEGRATION-GUIDE.md" "$root\docs\" -Force
Write-Host "  ✓ Moved SAFE-SHELL-DESIGN.md, SAFE-SHELL-CHEATSHEET.md, INTEGRATION-GUIDE.md" -ForegroundColor Green

# 3. Move planning/status docs to reports/
Write-Host "`n[3/8] Moving planning documents..." -ForegroundColor Yellow
Move-Item "$root\POWERSHELL-TOOLS-PLAN.md" "$root\reports\" -Force
Move-Item "$root\THIS-IS-BUILT.md" "$root\reports\" -Force
Move-Item "$root\Perplexity-safe-shell-access.md" "$root\reports\" -Force
Write-Host "  ✓ Moved POWERSHELL-TOOLS-PLAN.md, THIS-IS-BUILT.md, Perplexity-safe-shell-access.md" -ForegroundColor Green

# 4. Move discussion docs to .discussion/
Write-Host "`n[4/8] Moving discussion documents..." -ForegroundColor Yellow
Move-Item "$root\Perplexity-TS-Tools-discussion.md" "$root\.discussion\" -Force
Write-Host "  ✓ Moved Perplexity-TS-Tools-discussion.md" -ForegroundColor Green

# 5. Move outdated TS files to .depr/
Write-Host "`n[5/8] Moving deprecated TypeScript files..." -ForegroundColor Yellow
Move-Item "$root\tool-ready.ts" "$root\.depr\" -Force
Move-Item "$root\Perplexity-TS-Toolbelt-full.ts" "$root\.depr\" -Force
Move-Item "$root\safe-interactive-shell.ts" "$root\.depr\" -Force
Write-Host "  ✓ Moved tool-ready.ts, Perplexity-TS-Toolbelt-full.ts, safe-interactive-shell.ts" -ForegroundColor Green

# 6. List active TS files remaining
Write-Host "`n[6/8] Active TypeScript modules in root:" -ForegroundColor Yellow
$activeFiles = @(
    'copilot-toolbelt.ts',
    'jso-belt.ts',
    'safe-shell.ts',
    'safe-shell.d.ts'
)
foreach ($file in $activeFiles) {
    if (Test-Path "$root\$file") {
        Write-Host "  ✓ $file" -ForegroundColor Green
    } else {
        Write-Host "  ✗ $file (MISSING!)" -ForegroundColor Red
    }
}

# 7. List supporting files
Write-Host "`n[7/8] Supporting files in root:" -ForegroundColor Yellow
$supportFiles = @(
    'package.json',
    'tsconfig.json',
    'README.md',
    'copilot-tools-instructions.md',
    'QUICK-REFERENCE.md'
)
foreach ($file in $supportFiles) {
    if (Test-Path "$root\$file") {
        Write-Host "  ✓ $file" -ForegroundColor Green
    } else {
        Write-Host "  ✗ $file (MISSING!)" -ForegroundColor Red
    }
}

# 8. Summary
Write-Host "`n[8/8] Directory Structure Summary:" -ForegroundColor Yellow
Write-Host "  📁 Root (4 active TS modules + config files)" -ForegroundColor Cyan
Write-Host "  📁 docs/ (reference documentation)" -ForegroundColor Cyan
Write-Host "  📁 reports/ (status reports & planning docs)" -ForegroundColor Cyan
Write-Host "  📁 .depr/ (deprecated/outdated code)" -ForegroundColor Cyan
Write-Host "  📁 .discussion/ (design discussions)" -ForegroundColor Cyan

Write-Host "`n=== Cleanup Complete! ===" -ForegroundColor Green
Write-Host "`nNext Steps:" -ForegroundColor Cyan
Write-Host "  1. Review docs/VSCODE-TOOL-INTEGRATION.md (to be created)" -ForegroundColor White
Write-Host "  2. Update README.md with new structure" -ForegroundColor White
Write-Host "  3. Begin VS Code tool registration in extension.ts" -ForegroundColor White
