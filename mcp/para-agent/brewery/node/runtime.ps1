# Shared by the stdio launchers, the bounded test runner and the restore recipe.
function Get-ParaNodeMode {
    if ([string]::IsNullOrEmpty($env:PARA_NODE_RUNTIME)) { return 'local' }
    if ($env:PARA_NODE_RUNTIME -notin 'local', 'system') {
        throw "PARA_NODE_RUNTIME must be 'local' or 'system'."
    }
    return $env:PARA_NODE_RUNTIME
}

function Get-ParaLocalNode {
    $pin = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'runtime.json') | ConvertFrom-Json -AsHashtable
    $os = if ($IsWindows) { 'win' } elseif ($IsMacOS) { 'darwin' } elseif ($IsLinux) { 'linux' }
    $arch = [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
    $target = "$os-$arch"
    if (!$pin.sha256.Contains($target)) { throw "No local Node distribution for $target. Use PARA_NODE_RUNTIME=system." }
    $name = "node-v$($pin.version)-$target"
    $distribution = Join-Path $PSScriptRoot '../../deps/bin/node' $name
    $executable = if ($IsWindows) { 'node.exe' } else { 'bin/node' }
    @{
        Name = $name
        Version = $pin.version
        Sha256 = $pin.sha256[$target]
        Directory = [IO.Path]::GetFullPath($distribution)
        Executable = $executable
    }
}

function Resolve-ParaNode {
    $mode = Get-ParaNodeMode
    if ($mode -eq 'local') {
        $local = Get-ParaLocalNode
        $candidate = Join-Path $local.Directory $local.Executable
        if (!(Test-Path -LiteralPath $candidate -PathType Leaf)) {
            throw "Local Node $($local.Version) is missing. Run brewery/node/restore-node.ps1 or select PARA_NODE_RUNTIME=system."
        }
    } else {
        $candidate = $env:NODE
        if (!$candidate) { $candidate = $env:npm_node_execpath }
        if (!$candidate) { $candidate = (Get-Command node -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source }
        if (![IO.Path]::IsPathFullyQualified($candidate) -or !(Test-Path -LiteralPath $candidate -PathType Leaf)) {
            throw "The selected system Node must be an absolute executable path: $candidate"
        }
    }
    $observed = & $candidate --version
    if ($LASTEXITCODE -ne 0 -or $observed -notmatch '^v(\d+\.\d+\.\d+)$') { throw "Cannot identify the Node runtime at $candidate." }
    if ($mode -eq 'local') {
        if ($observed -ne "v$($local.Version)") { throw "Expected local Node $($local.Version), found $observed. Restore the pinned distribution." }
    } else {
        $manifest = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../../package.json') | ConvertFrom-Json
        $minimum = [version]$manifest.engines.node.Substring(2)
        if ([version]$observed.Substring(1) -lt $minimum) { throw "System Node $observed is too old. Para-agent requires Node $minimum or newer." }
    }
    return $candidate
}

function Invoke-ParaNodeEntry([string]$ScriptName, [string[]]$Arguments) {
    # Inherit the MCP client's stdio handles directly, including stdin and EOF.
    $start = [Diagnostics.ProcessStartInfo]::new((Resolve-ParaNode))
    $start.UseShellExecute = $false
    $start.ArgumentList.Add((Join-Path $PSScriptRoot '../../src' $ScriptName))
    foreach ($argument in $Arguments) { $start.ArgumentList.Add($argument) }
    $child = [Diagnostics.Process]::Start($start)
    try {
        $child.WaitForExit()
        return $child.ExitCode
    } finally { $child.Dispose() }
}
