# CopilotWorker.ps1 - Persistent supervisor shell for Copilot tools
#
# This is a long-running PowerShell process that handles JSON-RPC requests
# from the TypeScript extension. It provides fast, non-blocking tool execution
# and spawns isolated worker processes for parallel jobs.
#
# JSON-RPC Protocol:
# - Request:  { "jsonrpc": "2.0", "id": 1, "method": "ping", "params": {} }
# - Response: { "jsonrpc": "2.0", "id": 1, "result": {...} }
# - Error:    { "jsonrpc": "2.0", "id": 1, "error": { "code": -32000, "message": "..." } }

[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$WorkspacePath,

    [Parameter(Mandatory)]
    [string]$ExtensionPath
)

$ErrorActionPreference = 'Continue'
$DebugPreference = 'Continue'

# Pre-load vendored modules
$modulePath = Join-Path $ExtensionPath "lib\powershell"
Import-Module "$modulePath\jso-engine.psm1" -Force -ErrorAction SilentlyContinue
Import-Module "$modulePath\PSLinter.v2.psm1" -Force -ErrorAction SilentlyContinue
Import-Module "$modulePath\hashing-primitives.psm1" -Force -ErrorAction SilentlyContinue
Import-Module "$modulePath\ParForPowerShellCP.psm1" -Force -ErrorAction SilentlyContinue

# Set up job directory
$script:jobDir = Join-Path $env:TEMP "vscode-copilot-jobs"
if (-not (Test-Path $script:jobDir)) {
    New-Item -ItemType Directory -Path $script:jobDir -Force | Out-Null
}

Write-Host "[CopilotWorker] Starting supervisor at $(Get-Date)" -ForegroundColor Cyan
Write-Host "[CopilotWorker] Workspace: $WorkspacePath" -ForegroundColor Gray
Write-Host "[CopilotWorker] Extension: $ExtensionPath" -ForegroundColor Gray
Write-Host "[CopilotWorker] Job directory: $script:jobDir" -ForegroundColor Gray

# ============================================================
# JSON-RPC MESSAGE LOOP
# ============================================================

function Invoke-JsonRpcLoop {
    <#
    .SYNOPSIS
    Main JSON-RPC message loop that reads from stdin and writes to stdout.
    #>

    while ($true) {
        try {
            # Read one line from stdin (JSON-RPC request)
            $line = [Console]::ReadLine()

            if ([string]::IsNullOrWhiteSpace($line)) {
                continue
            }

            # Parse JSON-RPC request
            $request = $line | ConvertFrom-Json

            # Validate JSON-RPC structure
            if (-not $request.jsonrpc -or $request.jsonrpc -ne "2.0") {
                Send-JsonRpcError -Id $request.id -Code -32600 -Message "Invalid JSON-RPC version"
                continue
            }

            if (-not $request.method) {
                Send-JsonRpcError -Id $request.id -Code -32600 -Message "Missing method"
                continue
            }

            # Dispatch to handler
            $response = Invoke-RpcHandler -Request $request

            # Send response
            if ($response) {
                $json = $response | ConvertTo-Json -Compress -Depth 10
                [Console]::WriteLine($json)
                [Console]::Out.Flush()
            }

        } catch {
            Write-Debug "[CopilotWorker] Error in message loop: $_"

            # Try to send error response
            try {
                Send-JsonRpcError -Id $null -Code -32603 -Message "Internal error: $($_.Exception.Message)"
            } catch {
                # Can't send error, just log
                Write-Debug "[CopilotWorker] Failed to send error response: $_"
            }
        }
    }
}

# ============================================================
# RPC METHOD DISPATCHER
# ============================================================

function Invoke-RpcHandler {
    <#
    .SYNOPSIS
    Dispatch JSON-RPC requests to appropriate handlers.
    #>
    param(
        [Parameter(Mandatory)]
        [PSCustomObject]$Request
    )

    $method = $Request.method
    $params = $Request.params
    $id = $Request.id

    Write-Debug "[CopilotWorker] Handling method: $method (id: $id)"

    try {
        switch ($method) {
            "ping" {
                # Health check
                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id = $id
                    result = [PSCustomObject]@{
                        status = "alive"
                        timestamp = (Get-Date).ToString("o")
                        pid = $PID
                        uptime = ((Get-Date) - $script:startTime).TotalSeconds
                    }
                }
            }

            "startParallelJob" {
                # Start a parallel job (non-blocking dispatch)
                $jobId = $params.jobId
                $script = $params.script
                $options = $params.options

                $result = Start-JobWorker -JobId $jobId -Script $script -Options $options

                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id = $id
                    result = $result
                }
            }

            "rgSearch" {
                # Execute ripgrep search
                $pattern = $params.pattern
                $cwd = $params.cwd
                $glob = $params.glob

                $result = Invoke-RipgrepSearch -Pattern $pattern -Cwd $cwd -Glob $glob

                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id = $id
                    result = $result
                }
            }

            "fdList" {
                # Execute fd file listing
                $pattern = $params.pattern
                $cwd = $params.cwd

                $result = Invoke-FdList -Pattern $pattern -Cwd $cwd

                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id = $id
                    result = $result
                }
            }

            "readJsonlWindow" {
                # Read JSONL window
                $filePath = $params.filePath
                $skip = $params.skip
                $take = $params.take

                $result = Read-JsonlWindow -FilePath $filePath -Skip $skip -Take $take

                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id = $id
                    result = $result
                }
            }

            "psLint" {
                # Run PSScriptAnalyzer
                $scriptPath = $params.scriptPath

                $result = Invoke-PsLint -ScriptPath $scriptPath

                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id = $id
                    result = $result
                }
            }

            "shutdown" {
                # Graceful shutdown
                Write-Host "[CopilotWorker] Shutdown requested" -ForegroundColor Yellow

                $response = [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id = $id
                    result = [PSCustomObject]@{
                        status = "shutting down"
                        timestamp = (Get-Date).ToString("o")
                    }
                }

                # Send response
                $json = $response | ConvertTo-Json -Compress
                [Console]::WriteLine($json)
                [Console]::Out.Flush()

                # Exit process
                exit 0
            }

            default {
                # Unknown method
                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id = $id
                    error = [PSCustomObject]@{
                        code = -32601
                        message = "Method not found: $method"
                    }
                }
            }
        }

    } catch {
        Write-Debug "[CopilotWorker] Error handling $method : $_"

        return [PSCustomObject]@{
            jsonrpc = "2.0"
            id = $id
            error = [PSCustomObject]@{
                code = -32000
                message = "Handler error: $($_.Exception.Message)"
                data = [PSCustomObject]@{
                    type = $_.Exception.GetType().Name
                    stackTrace = $_.ScriptStackTrace
                }
            }
        }
    }
}

function Send-JsonRpcError {
    <#
    .SYNOPSIS
    Send a JSON-RPC error response.
    #>
    param(
        [int]$Id,
        [int]$Code,
        [string]$Message
    )

    $error = @{
        jsonrpc = "2.0"
        id = $Id
        error = @{
            code = $Code
            message = $Message
        }
    }

    $json = $error | ConvertTo-Json -Compress
    [Console]::WriteLine($json)
    [Console]::Out.Flush()
}

# ============================================================
# JOB WORKER SPAWNER
# ============================================================

function Start-JobWorker {
    <#
    .SYNOPSIS
    Spawn an isolated worker process for a parallel job (non-blocking).
    #>
    param(
        [Parameter(Mandatory)]
        [string]$JobId,

        [Parameter(Mandatory)]
        [string]$Script,

        [hashtable]$Options = @{}
    )

    $resultPath = Join-Path $script:jobDir "$JobId.jsonl"
    $signalPath = Join-Path $script:jobDir "$JobId.signal"
    $cancelPath = Join-Path $script:jobDir "$($JobId)_cancel.signal"

    # Build worker command
    $wrapperScript = Join-Path $ExtensionPath "lib\powershell\run-job-worker.ps1"

    $args = @(
        "-NoProfile"
        "-NonInteractive"
        "-WindowStyle", "Hidden"
        "-File", "`"$wrapperScript`""
        "-JobId", "`"$JobId`""
        "-Script", "`"$Script`""
        "-ResultPath", "`"$resultPath`""
        "-SignalPath", "`"$signalPath`""
        "-CancelPath", "`"$cancelPath`""
        "-ExtensionPath", "`"$ExtensionPath`""
    )

    # Check if visible mode requested
    $visible = $Options.visible -eq $true

    if ($visible) {
        # Launch in visible terminal (for debugging)
        $args[2] = "Normal"  # Override WindowStyle

        Write-Host "[CopilotWorker] Spawning VISIBLE worker for job $JobId" -ForegroundColor Yellow
    } else {
        Write-Host "[CopilotWorker] Spawning headless worker for job $JobId" -ForegroundColor Gray
    }

    try {
        # Spawn detached worker process
        $process = Start-Process pwsh -ArgumentList $args -PassThru -NoNewWindow:(-not $visible)

        return [PSCustomObject]@{
            jobId = $JobId
            pid = $process.Id
            resultPath = $resultPath
            signalPath = $signalPath
            cancelPath = $cancelPath
            visible = $visible
            spawnedAt = (Get-Date).ToString("o")
            status = "running"
        }

    } catch {
        Write-Debug "[CopilotWorker] Error spawning worker: $_"
        throw
    }
}

# ============================================================
# TOOL IMPLEMENTATIONS
# ============================================================

function Invoke-RgSearch {
    <#
    .SYNOPSIS
    Execute ripgrep search.
    #>
    param(
        [Parameter(Mandatory)]
        [string]$Pattern,

        [Parameter(Mandatory)]
        [string]$Cwd,

        [string]$Glob
    )

    $rgArgs = @('--json', $Pattern)

    if ($Glob) {
        $rgArgs += @('--glob', $Glob)
    }

    try {
        Push-Location $Cwd

        $output = & rg @rgArgs 2>&1 | Where-Object { $_ }

        return @{
            success = $true
            output = $output
            pattern = $Pattern
            cwd = $Cwd
        }

    } catch {
        return @{
            success = $false
            error = $_.Exception.Message
        }
    } finally {
        Pop-Location
    }
}

function Invoke-FdList {
    <#
    .SYNOPSIS
    Execute fd file listing.
    #>
    param(
        [Parameter(Mandatory)]
        [string]$Pattern,

        [Parameter(Mandatory)]
        [string]$Cwd
    )

    try {
        Push-Location $Cwd

        $output = & fd $Pattern 2>&1 | Where-Object { $_ }

        return @{
            success = $true
            files = $output
            pattern = $Pattern
            cwd = $Cwd
        }

    } catch {
        return @{
            success = $false
            error = $_.Exception.Message
        }
    } finally {
        Pop-Location
    }
}

function Read-JsonlWindow {
    <#
    .SYNOPSIS
    Read a window of lines from a JSONL file.
    #>
    param(
        [Parameter(Mandatory)]
        [string]$FilePath,

        [int]$Skip = 0,

        [int]$Take = 100
    )

    try {
        if (-not (Test-Path $FilePath)) {
            return @{
                success = $false
                error = "File not found: $FilePath"
            }
        }

        $lines = Get-Content $FilePath | Select-Object -Skip $Skip -First $Take
        $items = $lines | ForEach-Object { $_ | ConvertFrom-Json }

        return @{
            success = $true
            items = $items
            count = $items.Count
            skip = $Skip
            take = $Take
        }

    } catch {
        return @{
            success = $false
            error = $_.Exception.Message
        }
    }
}

function Invoke-PsLint {
    <#
    .SYNOPSIS
    Run PSScriptAnalyzer on a script.
    #>
    param(
        [Parameter(Mandatory)]
        [string]$ScriptPath
    )

    try {
        if (-not (Test-Path $ScriptPath)) {
            return @{
                success = $false
                error = "Script not found: $ScriptPath"
            }
        }

        $results = Invoke-ScriptAnalyzer -Path $ScriptPath -ErrorAction Stop

        return @{
            success = $true
            findings = $results
            count = $results.Count
            scriptPath = $ScriptPath
        }

    } catch {
        return @{
            success = $false
            error = $_.Exception.Message
        }
    }
}




# This main entry point needs to be adapted for module context (changed file to psm1 and exported functions)
# ============================================================
# MAIN ENTRY POINT
# ============================================================

# Track start time for uptime
$script:startTime = Get-Date

# Start the JSON-RPC loop
Write-Host "[CopilotWorker] Ready to accept JSON-RPC requests" -ForegroundColor Green
Invoke-JsonRpcLoop


Export-ModuleMember -Function @(
    'Invoke-JsonRpcLoop'
    'Invoke-RpcHandler'
    'Start-JobWorker'
    'Invoke-RgSearch'
    'Invoke-FdList'
    'Read-JsonlWindow'
    'Invoke-PsLint'
)
