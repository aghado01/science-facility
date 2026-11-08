#Requires -Version 7.2

<#
.SYNOPSIS
    Supervisor host library with JSON-RPC support (v2).

.DESCRIPTION
    Persistent supervisor module that handles JSON-RPC requests
    from TypeScript extension. Provides fast tool execution and
    spawns isolated workers for parallel jobs.

    USAGE:
    - Import this module in supervisor-host-start.ps1

    RESPONSIBILITIES:
    - JSON-RPC message loop
    - Fast tools (rg, fd, jso, lint)
    - Job worker dispatch (spawns parallel-job-worker.ps1)

.NOTES
    Domain: Supervisor
    Role: Core Library
    Pattern: JSON-RPC Server
#>

# Import JSO engine for JSON-RPC and JSONL operations
Import-Module "$PSScriptRoot/jso-engine-v2.psm1" -Force

# Import other modules
Import-Module "$PSScriptRoot/pslinter-v2.psm1" -Force -ErrorAction Stop
Import-Module "$PSScriptRoot/hashing-primitives.psm1" -Force -ErrorAction Stop
Import-Module "$PSScriptRoot/parallel-engine-v2.psm1" -Force -ErrorAction Stop

# ============================================================
# MODULE STATE
# ============================================================

$script:WorkspacePath = $null
$script:ExtensionPath = $null
$script:JobDir = $null
$script:StartTime = $null
$script:IsInitialized = $false

# ============================================================
# INITIALIZATION
# ============================================================

function Initialize-SupervisorHost {
    <#
    .SYNOPSIS
        Initialize the supervisor host environment.

    .DESCRIPTION
        Sets up the supervisor environment, imports required modules,
        and prepares the job directory.

    .PARAMETER WorkspacePath
        Path to the VS Code workspace

    .PARAMETER ExtensionPath
        Path to the extension directory

    .EXAMPLE
        Initialize-SupervisorHost -WorkspacePath "C:\Projects\MyProject" -ExtensionPath "C:\Users\...\vscodepilot"
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$WorkspacePath,

        [Parameter(Mandatory)]
        [string]$ExtensionPath
    )

    $ErrorActionPreference = 'Stop'

    # Store configuration
    $script:WorkspacePath = $WorkspacePath
    $script:ExtensionPath = $ExtensionPath
    $script:StartTime = Get-Date

    try {
        Import-Module "$PSScriptRoot\jso-engine-v2.psm1" -Force -ErrorAction Stop
        Import-Module "$PSScriptRoot\pslinter-v2.psm1" -Force -ErrorAction Stop
        Import-Module "$PSScriptRoot\parallel-engine-v2.psm1" -Force -ErrorAction Stop
    }
    catch {
        throw "Failed to import required modules: $_"
    }

    # Set up job directory (workspace-local, not system temp)
    $script:JobDir = Join-Path $WorkspacePath ".vscode\.copilot\jobs"
    if (-not (Test-Path $script:JobDir)) {
        New-Item -ItemType Directory -Path $script:JobDir -Force | Out-Null
    }

    $script:IsInitialized = $true

    # Simple initialization message
    Write-Host "[SupervisorHost] Initialized (PID: $PID)" -ForegroundColor Cyan
    Write-Debug "[SupervisorHost] Workspace: $WorkspacePath"
    Write-Debug "[SupervisorHost] Extension: $ExtensionPath"
    Write-Debug "[SupervisorHost] Job directory: $script:JobDir"
}

function Assert-Initialized {
    <#
    .SYNOPSIS
        Ensure worker is initialized before processing requests.
    #>
    if (-not $script:IsInitialized) {
        throw "CopilotWorker not initialized. Call Initialize-CopilotWorker first."
    }
}

# ============================================================
# JSON-RPC MESSAGE LOOP
# ============================================================

function Start-JsonRpcLoop {
    <#
    .SYNOPSIS
        Main JSON-RPC message loop that reads from stdin and writes to stdout.
    #>
    [CmdletBinding()]
    param()

    Assert-Initialized

    Write-Host "[SupervisorHost] Ready to accept JSON-RPC requests" -ForegroundColor Green

    while ($true) {
        try {
            # Read one line from stdin (JSON-RPC request)
            $line = [Console]::ReadLine()

            if ([string]::IsNullOrWhiteSpace($line)) {
                continue
            }

            # Parse JSON-RPC request (use built-in ConvertFrom-Json - it's fine for parsing)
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

            # Dispatch to handler (returns PSCustomObject)
            $response = Invoke-RpcHandler -Request $request

            # Send response using CANONICAL JSON (deterministic)
            if ($response) {
                $json = ConvertTo-CanonicalJson -InputObject $response -Compress
                [Console]::WriteLine($json)
                [Console]::Out.Flush()
            }

        }
        catch {
            Write-Debug "[SupervisorHost] Error in message loop: $_"

            try {
                Send-JsonRpcError -Id $null -Code -32603 -Message "Internal error: $($_.Exception.Message)"
            }
            catch {
                Write-Debug "[SupervisorHost] Failed to send error response: $_"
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

    .DESCRIPTION
        Routes incoming JSON-RPC method calls to the appropriate handler function
        and formats responses according to JSON-RPC 2.0 specification.

    .PARAMETER Request
        Parsed JSON-RPC request object

    .EXAMPLE
        Invoke-RpcHandler -Request $request
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [PSCustomObject]$Request
    )

    Assert-Initialized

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
                    id      = $id
                    result  = [PSCustomObject]@{
                        status    = "alive"
                        timestamp = (Get-Date).ToString("o")
                        pid       = $PID
                        uptime    = ((Get-Date) - $script:StartTime).TotalSeconds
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
                    id      = $id
                    result  = $result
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
                    id      = $id
                    result  = $result
                }
            }

            "fdList" {
                # Execute fd file listing
                $pattern = $params.pattern
                $cwd = $params.cwd

                $result = Invoke-FdList -Pattern $pattern -Cwd $cwd

                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id      = $id
                    result  = $result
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
                    id      = $id
                    result  = $result
                }
            }

            "psLint" {
                # Run PSScriptAnalyzer
                $scriptPath = $params.scriptPath

                $result = Invoke-PsLint -ScriptPath $scriptPath

                return [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id      = $id
                    result  = $result
                }
            }

            "shutdown" {
                # Graceful shutdown
                Write-Host "[CopilotWorker] Shutdown requested" -ForegroundColor Yellow

                $response = [PSCustomObject]@{
                    jsonrpc = "2.0"
                    id      = $id
                    result  = [PSCustomObject]@{
                        status    = "shutting down"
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
                    id      = $id
                    error   = [PSCustomObject]@{
                        code    = -32601
                        message = "Method not found: $method"
                    }
                }
            }
        }

    }
    catch {
        Write-Debug "[CopilotWorker] Error handling $method : $_"

        return [PSCustomObject]@{
            jsonrpc = "2.0"
            id      = $id
            error   = [PSCustomObject]@{
                code    = -32000
                message = "Handler error: $($_.Exception.Message)"
                data    = [PSCustomObject]@{
                    type       = $_.Exception.GetType().Name
                    stackTrace = $_.ScriptStackTrace
                }
            }
        }
    }
}

function Send-JsonRpcError {
    <#
    .SYNOPSIS
        Send a JSON-RPC error response to stdout.
    #>
    [CmdletBinding()]
    param(
        $Id,
        [int]$Code,
        [string]$Message
    )

    $error = @{
        jsonrpc = "2.0"
        id      = $Id
        error   = @{
            code    = $Code
            message = $Message
        }
    }

    # Use canonical JSON for error responses too
    $json = ConvertTo-CanonicalJson -InputObject $error -Compress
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

    .DESCRIPTION
        Creates a new PowerShell process to execute a parallel job in complete isolation.
        Uses run-job-worker.ps1 as the worker script.

    .PARAMETER JobId
        Unique job identifier

    .PARAMETER Script
        PowerShell script to execute (should contain parallel operations)

    .PARAMETER Options
        Job options hashtable (e.g., @{ visible = $true })

    .EXAMPLE
        Start-JobWorker -JobId "job_123" -Script "parfor 100 { param($i) $i * 2 }"
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$JobId,

        [Parameter(Mandatory)]
        [string]$Script,

        [hashtable]$Options = @{}
    )

    Assert-Initialized

    $resultPath = Join-Path $script:JobDir "$JobId.jsonl"
    $signalPath = Join-Path $script:JobDir "$JobId.signal"
    $cancelPath = Join-Path $script:JobDir "$($JobId)_cancel.signal"

    # Build worker command
    $wrapperScript = Join-Path $script:ExtensionPath "lib\powershell\run-job-worker.ps1"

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
        "-ExtensionPath", "`"$script:ExtensionPath`""
    )

    # Check if visible mode requested
    $visible = $Options.visible -eq $true

    if ($visible) {
        # Launch in visible terminal (for debugging)
        $args[2] = "Normal"  # Override WindowStyle

        Write-Host "[CopilotWorker] Spawning VISIBLE worker for job $JobId" -ForegroundColor Yellow
    }
    else {
        Write-Host "[CopilotWorker] Spawning headless worker for job $JobId" -ForegroundColor Gray
    }

    try {
        # Spawn detached worker process
        $process = Start-Process pwsh -ArgumentList $args -PassThru -NoNewWindow:(-not $visible)

        return [PSCustomObject]@{
            jobId      = $JobId
            pid        = $process.Id
            resultPath = $resultPath
            signalPath = $signalPath
            cancelPath = $cancelPath
            visible    = $visible
            spawnedAt  = (Get-Date).ToString("o")
            status     = "running"
        }

    }
    catch {
        Write-Debug "[CopilotWorker] Error spawning worker: $_"
        throw
    }
}

# ============================================================
# TOOL IMPLEMENTATIONS
# ============================================================

function Invoke-RipgrepSearch {
    <#
    .SYNOPSIS
        Execute ripgrep search.

    .PARAMETER Pattern
        Search pattern (regex)

    .PARAMETER Cwd
        Working directory for search

    .PARAMETER Glob
        Optional glob pattern to filter files

    .EXAMPLE
        Invoke-RipgrepSearch -Pattern "function.*test" -Cwd "C:\Projects" -Glob "*.ps1"
    #>
    [CmdletBinding()]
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
            output  = $output
            pattern = $Pattern
            cwd     = $Cwd
        }

    }
    catch {
        return @{
            success = $false
            error   = $_.Exception.Message
        }
    }
    finally {
        Pop-Location
    }
}

function Invoke-FdList {
    <#
    .SYNOPSIS
        Execute fd file listing.

    .PARAMETER Pattern
        Search pattern for file names

    .PARAMETER Cwd
        Working directory for search

    .EXAMPLE
        Invoke-FdList -Pattern "*.ps1" -Cwd "C:\Projects"
    #>
    [CmdletBinding()]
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
            files   = $output
            pattern = $Pattern
            cwd     = $Cwd
        }

    }
    catch {
        return @{
            success = $false
            error   = $_.Exception.Message
        }
    }
    finally {
        Pop-Location
    }
}

function Read-JsonlWindow {
    <#
    .SYNOPSIS
        Read a window of lines from a JSONL file.

    .PARAMETER FilePath
        Path to JSONL file

    .PARAMETER Skip
        Number of lines to skip

    .PARAMETER Take
        Number of lines to read

    .EXAMPLE
        Read-JsonlWindow -FilePath "C:\data.jsonl" -Skip 100 -Take 50
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$FilePath,

        [int]$Skip = 0,

        [int]$Take = 100
    )
    $enumerator = Get-JsonlEnumerator -FilePath $FilePath -Skip $Skip -Take $Take
    $items = @()
    foreach ($item in $enumerator) {
        $items += $item
    }

    return @{
        success = $true
        items   = $items
        count   = $items.Count
        skip    = $Skip
        take    = $Take
    }
}

function Invoke-PsLint {
    <#
    .SYNOPSIS
        Run PSScriptAnalyzer on a script.

    .PARAMETER ScriptPath
        Path to PowerShell script to analyze

    .EXAMPLE
        Invoke-PsLint -ScriptPath "C:\Scripts\test.ps1"
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$ScriptPath
    )

    try {
        if (-not (Test-Path $ScriptPath)) {
            return @{
                success = $false
                error   = "Script not found: $ScriptPath"
            }
        }

        $results = Invoke-ScriptAnalyzer -Path $ScriptPath -ErrorAction Stop

        return @{
            success    = $true
            findings   = $results
            count      = $results.Count
            scriptPath = $ScriptPath
        }

    }
    catch {
        return @{
            success = $false
            error   = $_.Exception.Message
        }
    }
}

# ============================================================
# MODULE EXPORTS
# ============================================================

Export-ModuleMember -Function @(
    'Initialize-CopilotWorker',
    'Start-JsonRpcLoop',
    'Invoke-RpcHandler',
    'Start-JobWorker',
    'Invoke-RipgrepSearch',
    'Invoke-FdList',
    'Read-JsonlWindow',
    'Invoke-PsLint'
)
