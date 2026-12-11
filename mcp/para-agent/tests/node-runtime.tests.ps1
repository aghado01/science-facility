$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../brewery/node/runtime.ps1')

# This suite runs in its own PowerShell process. Keep each case in that process
# so only the runtime version probes start children.
$selected = Resolve-ParaNode
$mode = Get-ParaNodeMode
$originalPath = $env:PATH
$missing = Join-Path $PSScriptRoot 'missing-node-for-test'
$passed = 0

function Test-NodeSelection([string] $NodePath, [string] $NpmPath, [string] $ExpectedError) {
    $env:NODE = $NodePath
    $env:npm_node_execpath = $NpmPath
    $message = ''
    try { $actual = Resolve-ParaNode }
    catch { $message = $_.Exception.Message }
    if ($ExpectedError) {
        if (!$message.Contains($ExpectedError)) { throw "Expected '$ExpectedError', got '$message'" }
    } elseif ($message -or $actual -ne $selected) {
        throw "Expected $selected, got '$actual' ($message)"
    }
    $script:passed++
}

$env:PARA_NODE_RUNTIME = 'system'
$env:PATH = ''
Test-NodeSelection $selected $missing
Test-NodeSelection '' $selected
$env:PATH = (Split-Path -Parent $selected) + [IO.Path]::PathSeparator + $originalPath
Test-NodeSelection '' ''
Test-NodeSelection $missing $selected 'absolute executable path'
$env:PARA_NODE_RUNTIME = 'typo'
Test-NodeSelection '' '' 'PARA_NODE_RUNTIME must be'

# A system-only install may lack the local distribution.
$env:PARA_NODE_RUNTIME = $null
$env:NODE = $missing
$env:npm_node_execpath = $missing
try {
    $local = Resolve-ParaNode
    $version = (Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../brewery/node/runtime.json') | ConvertFrom-Json).version
    $shelf = Join-Path $PSScriptRoot '../deps/bin/node'
    $relative = [IO.Path]::GetRelativePath($shelf, $local)
    if (!$relative.StartsWith("node-v$version-")) { throw "Expected the pinned local distribution, got $local." }
} catch {
    if ($mode -ne 'system' -or $_.Exception.Message -notmatch 'Local Node .* is missing|No local Node distribution') { throw }
}
$passed++

$counts = @{ schema_version = 1; discovered = $passed; completed = $passed; passed = $passed; failed = 0; skipped = 0; cancelled = 0 }
[Console]::Out.WriteLine("PARA_TEST_SUMMARY $($counts | ConvertTo-Json -Compress)")
