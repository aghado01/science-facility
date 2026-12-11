#requires -Version 7.0
# Adapted from science-facility's nushell-mcp restore-nushell.ps1. Keep the
# platform map, archive hashes, staging area and smoke test local to this package.
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$pin = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'pin.json') -Raw | ConvertFrom-Json -AsHashtable
$os = if ($IsWindows) { 'windows' } elseif ($IsMacOS) { 'darwin' } elseif ($IsLinux) { 'linux' }
$arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
$platform = "$os-$arch"
$artifact = $pin.artifacts[$platform]
if (!$artifact) { throw "No Nushell archive pinned for $platform." }

function Test-NuDistribution([string] $Directory) {
    $binary = Join-Path $Directory $artifact.executable
    $version = & $binary --version
    if ($LASTEXITCODE -ne 0 -or $version -cne $pin.version) {
        throw "Expected Nu $($pin.version), found '$version' in $Directory."
    }
    $answer = & $binary --no-config-file -c '[20 22] | math sum'
    if ($LASTEXITCODE -ne 0 -or $answer -cne '42') { throw "Nu command failed in $Directory." }
}

$build = Join-Path $root 'build/nu'
$destination = Join-Path $root 'deps/bin/nu'
$archive = Join-Path $build ([IO.Path]::GetFileName($artifact.url))
$stage = Join-Path $build ([guid]::NewGuid().ToString('N'))
$extract = Join-Path $stage 'extract'
$previous = Join-Path $stage 'previous'
$installed = $false
$verified = $false
New-Item -ItemType Directory -Path $extract -Force | Out-Null
try {
    $download = !(Test-Path -LiteralPath $archive -PathType Leaf)
    $candidate = $archive
    if ($download) {
        $candidate = Join-Path $stage 'download'
        Invoke-WebRequest -Uri $artifact.url -OutFile $candidate
    }
    $hash = (Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -ne $artifact.sha256) {
        throw "Archive SHA-256 mismatch for $candidate (expected $($artifact.sha256), got $hash)."
    }
    if ($download) { Move-Item -LiteralPath $candidate -Destination $archive }

    switch ($artifact.archive) {
        'zip' { Expand-Archive -LiteralPath $archive -DestinationPath $extract }
        'tar.gz' {
            & tar -xzf $archive -C $extract
            if ($LASTEXITCODE -ne 0) { throw "tar extraction failed with exit code $LASTEXITCODE." }
        }
        default { throw "Unsupported Nu archive format '$($artifact.archive)'." }
    }
    $binaries = @(Get-ChildItem -LiteralPath $extract -File -Recurse -Filter $artifact.executable)
    if ($binaries.Count -ne 1) { throw "Expected one $($artifact.executable) in $archive." }
    $distribution = $binaries[0].Directory.FullName
    Test-NuDistribution $distribution

    # Replace the whole distribution so old plugins cannot survive a version change.
    New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
    if (Test-Path -LiteralPath $destination) {
        [IO.Directory]::Move($destination, $previous)
    }
    try {
        [IO.Directory]::Move($distribution, $destination)
        $installed = $true
        Test-NuDistribution $destination
        $verified = $true
    } catch {
        if ($installed) {
            [IO.Directory]::Move($destination, $distribution)
        }
        if (Test-Path -LiteralPath $previous) { [IO.Directory]::Move($previous, $destination) }
        throw
    }
    [pscustomobject]@{
        Version = $pin.version
        Platform = $platform
        ArchiveSHA256 = $hash
        Executable = Join-Path $destination $artifact.executable
    }
} finally {
    if ($verified -or !(Test-Path -LiteralPath $previous)) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    } else {
        Write-Warning "Previous Nu distribution retained in $previous after rollback failed."
    }
}
