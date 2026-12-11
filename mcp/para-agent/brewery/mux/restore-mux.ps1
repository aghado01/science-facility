#requires -Version 7.0
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'The psmux recipe is Windows-only. Use tmux on Unix.' }
. (Join-Path $PSScriptRoot '../verified-archive.ps1')
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$pin = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'pin.json') -Raw | ConvertFrom-Json -AsHashtable
$platform = 'windows-' + [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$artifact = $pin.artifacts[$platform]
if (!$artifact) { throw "No psmux archive pinned for $platform. Set PARA_MUX_BIN to an installed executable." }

$build = Join-Path $root 'build/mux'
$stage = Join-Path $build ([guid]::NewGuid().ToString('N'))
$destination = Join-Path $root 'deps/bin/mux'
$binary = Join-Path $destination $artifact.executable
New-Item -ItemType Directory -Path $stage -Force | Out-Null
try {
    $archive = Get-ParaVerifiedArchive $artifact $build $stage
    $candidate = Join-Path $stage $artifact.executable
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $stage)
    $banner = @(& $candidate -V)
    $revision = $pin.commit.Substring(0, 7)
    if ($LASTEXITCODE -ne 0 -or $banner[0] -cne "tmux $($pin.version)" -or
        !$banner[1].StartsWith("psmux $($pin.version) ($revision ")) {
        throw "Expected psmux $($pin.version) ($revision) in $archive."
    }
    # Install only the tmux-compatible entry point. Preserve any adjacent local configuration.
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    if (!(Test-Path -LiteralPath $binary -PathType Leaf) -or
        (Get-FileHash -LiteralPath $binary).Hash -ne (Get-FileHash -LiteralPath $candidate).Hash) {
        [IO.File]::Move($candidate, $binary, $true)
    }
    [pscustomobject]@{
        Version = $pin.version
        Platform = $platform
        ArchiveSHA256 = $artifact.sha256
        Executable = $binary
    }
} finally {
    Remove-Item -LiteralPath $stage -Recurse -Force
}
