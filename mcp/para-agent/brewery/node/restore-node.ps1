<# Restore the selected Node runtime, then install local packages or verify system packages. #>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'runtime.ps1')

$packageRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$deps = Join-Path $packageRoot 'deps'
$build = Join-Path $packageRoot 'build/node'
$cache = Join-Path $build 'npm-cache'
$runtimeMode = Get-ParaNodeMode
$moduleMode = $env:PARA_NODE_MODULES
if (!$moduleMode) { $moduleMode = 'local' }
if ($moduleMode -notin 'local', 'system') { throw "PARA_NODE_MODULES must be 'local' or 'system'." }

function Install-LocalNode {
    $local = Get-ParaLocalNode
    if (Test-Path -LiteralPath $local.Directory -PathType Container) { return }

    $stage = Join-Path $build ([guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $stage | Out-Null
    try {
        $extension = if ($IsWindows) { 'zip' } else { 'tar.gz' }
        $archiveName = "$($local.Name).$extension"
        $archive = Join-Path $stage $archiveName
        $uri = "https://nodejs.org/dist/v$($local.Version)/$archiveName"
        Invoke-WebRequest -Uri $uri -OutFile $archive
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash -ne $local.Sha256) {
            throw "Node archive checksum mismatch for $archiveName."
        }
        if ($extension -eq 'zip') {
            # The first tar on PATH can be GNU tar (Git Bash), which reads C: as a remote host.
            [IO.Compression.ZipFile]::ExtractToDirectory($archive, $stage)
        } else {
            & tar -xf $archive -C $stage
            if ($LASTEXITCODE -ne 0) { throw "Could not extract $archiveName." }
        }

        $unpacked = Join-Path $stage $local.Name
        $candidate = Join-Path $unpacked $local.Executable
        if ((& $candidate --version) -ne "v$($local.Version)" -or $LASTEXITCODE -ne 0) {
            throw "Unexpected Node executable in $archiveName."
        }
        $shelf = Join-Path $deps 'bin/node'
        New-Item -ItemType Directory -Force -Path $shelf | Out-Null
        if ([IO.Path]::GetDirectoryName($local.Directory) -ne [IO.Path]::GetFullPath($shelf) -or
            [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($unpacked)) -ne $stage) { throw 'Invalid runtime staging path.' }
        [IO.Directory]::Move($unpacked, $local.Directory)
    } finally {
        if ([IO.Path]::GetDirectoryName((Resolve-Path -LiteralPath $stage).Path) -ne $build) { throw 'Invalid cleanup path.' }
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}

$lock = $null
$originalPath = $env:PATH
try {
    if ($runtimeMode -eq 'local' -or $moduleMode -eq 'local') {
        New-Item -ItemType Directory -Force -Path $build | Out-Null
        $lock = [IO.File]::Open((Join-Path $build 'restore.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    }
    if ($runtimeMode -eq 'local') { Install-LocalNode }
    $node = Resolve-ParaNode
    if ($moduleMode -eq 'system') {
        foreach ($module in 'src/deps.ts', 'src/schema-validator.ts') {
            & $node (Join-Path $packageRoot $module)
            if ($LASTEXITCODE -ne 0) { throw "Para-agent dependency resolution failed for $module." }
        }
        Write-Host "Verified system packages with $node"
        return
    }
    New-Item -ItemType Directory -Force -Path $deps, $cache | Out-Null
    $nodeDir = Split-Path -Parent $node
    # npm lifecycle scripts can invoke bare node. Give them the selected runtime too.
    $env:PATH = "$nodeDir$([IO.Path]::PathSeparator)$originalPath"
    $npmRelative = if ($IsWindows) { 'node_modules/npm/bin/npm-cli.js' } else { '../lib/node_modules/npm/bin/npm-cli.js' }
    $npmCli = Join-Path $nodeDir $npmRelative
    if (!(Test-Path -LiteralPath $npmCli -PathType Leaf)) {
        # Some system package managers install npm separately from Node.
        if ($runtimeMode -eq 'local') { throw "Bundled npm CLI missing at $npmCli." }
        $npmName = if ($IsWindows) { 'npm.cmd' } else { 'npm' }
        $npmCommand = (Get-Command $npmName -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
        $npmCli = if ($IsWindows) { Join-Path (Split-Path -Parent $npmCommand) $npmRelative } else { $npmCommand }
    }

    $canonicalLock = Join-Path $PSScriptRoot 'package-lock.json'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'package.json'), $canonicalLock -Destination $deps -Force
    Push-Location $deps
    try {
        & $node $npmCli ci --cache $cache --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed with exit code $LASTEXITCODE." }
    } finally { Pop-Location }

    if ((Get-FileHash -LiteralPath (Join-Path $deps 'package-lock.json')).Hash -ne (Get-FileHash -LiteralPath $canonicalLock).Hash) {
        throw 'npm rewrote the staged lockfile. Review the canonical recipe before restoring again.'
    }
    Write-Host "Restored deps/node_modules with $node"
} finally {
    $env:PATH = $originalPath
    if ($lock) { $lock.Dispose() }
}
