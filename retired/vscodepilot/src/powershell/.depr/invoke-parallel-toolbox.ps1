#Requires -Version 7.2

<#
.SYNOPSIS
    Command-line interface for parallel-toolbox-cp - user-friendly parallel processing.

.DESCRIPTION
    CLI wrapper that exposes parfor, parforeach, parrange, parwhile, paruntil
    commands for easy invocation by TypeScript extension and interactive users.

    Provides two execution modes:
    1. Direct execution (sync) - Returns results immediately
    2. Async job execution - Writes results to signal/result files

.NOTES
    Author: azriy
    Version: 2.0.0
    Requires: parallel-toolbox-cp.psm1 (PowerShell 7.2+)

.EXAMPLE
    # Direct execution - returns results as JSON
    Invoke-ParallelToolbox.ps1 -Command foreach -Items 'Get-ChildItem -Recurse' -ScriptBlock '{ param($f) Get-FileHash $f.FullName }'

.EXAMPLE
    # Async job execution - writes to signal/result files
    Invoke-ParallelToolbox.ps1 -Command for -Count 100 -ScriptBlock '{ param($i) $i * 2 }' -JobId "job_123" -SignalPath ".\job_123.signal" -ResultPath ".\job_123.jsonl"

.EXAMPLE
    # Batch processing with progress
    Invoke-ParallelToolbox.ps1 -Command batch -InputPath .\logs -ProcessingType LogAnalysis -ShowProgress

.USAGE (Async Job Execution)
// TypeScript spawns this script with job parameters
const ps = spawn('pwsh', [
  '-NoProfile',
  '-File', 'Invoke-ParallelToolbox.ps1',
  '-Command', 'foreach',
  '-Items', 'Get-ChildItem -Recurse',
  '-ScriptBlock', '{ param($f) Get-FileHash $f.FullName }',
  '-JobId', jobId,
  '-SignalPath', signalPath,
  '-ResultPath', resultPath,
  '-CancelSignalPath', cancelPath
]);

.USAGE (Direct Execution)
# Get results as JSON
.\Invoke-ParallelToolbox.ps1 -Command for -Count 100 -ScriptBlock { param($i) $i * 2 } -OutputFormat json

# Get results as PowerShell objects
$results = .\Invoke-ParallelToolbox.ps1 -Command foreach -Items 'Get-Process' -ScriptBlock { param($p) $p.Name } -OutputFormat objects

#>

[CmdletBinding()]
param(
    # Command to execute
    [Parameter(Mandatory)]
    [ValidateSet('foreach', 'for', 'range', 'while', 'until', 'batch')]
    [string]$Command,

    # For 'foreach' command - PowerShell expression that returns items
    [string]$Items,

    # For 'for' command - iteration count
    [ValidateRange(1, [int]::MaxValue)]
    [int]$Count,

    # For 'range' command - PowerShell range expression (e.g., "1..100")
    [string]$Range,

    # For 'while' and 'until' commands - condition scriptblock
    [scriptblock]$Condition,

    # ScriptBlock to execute (required for all non-batch commands)
    [scriptblock]$ScriptBlock,

    # Optional: Throttle limit (defaults to processor count)
    [ValidateRange(1, 128)]
    [int]$ThrottleLimit,

    # For batch processing
    [string]$InputPath,
    [string]$OutputPath,
    [ValidateSet('FileHash', 'LogAnalysis', 'FileStats', 'TextProcessing')]
    [string]$ProcessingType = 'FileStats',
    [switch]$ShowProgress,

    # Async job support (for TypeScript extension)
    [string]$JobId,
    [string]$SignalPath,
    [string]$ResultPath,
    [string]$CancelSignalPath,

    # Output format (only used in direct execution mode)
    [ValidateSet('json', 'jsonl', 'text', 'objects')]
    [string]$OutputFormat = 'json'
)

# ============================================================
# MODULE IMPORT
# ============================================================

$ErrorActionPreference = 'Stop'

$moduleName = "parallel-toolbox-cp"
$modulePath = Join-Path $PSScriptRoot "$moduleName.psm1"

if (-not (Test-Path $modulePath -PathType Leaf)) {
    throw "Cannot find module $moduleName.psm1 at: $modulePath"
}

try {
    Import-Module $modulePath -Force -ErrorAction Stop
}
catch {
    throw "Failed to import module $moduleName : $_"
}

# ============================================================
# EXECUTION MODE DETECTION
# ============================================================

# Determine if this is async job mode (has JobId + SignalPath + ResultPath)
$isAsyncJob = -not [string]::IsNullOrWhiteSpace($JobId) -and
              -not [string]::IsNullOrWhiteSpace($SignalPath) -and
              -not [string]::IsNullOrWhiteSpace($ResultPath)

# ============================================================
# PARAMETER BUILDING
# ============================================================

function Build-CommonParams {
    $params = @{}

    if ($ThrottleLimit) {
        $params.ThrottleLimit = $ThrottleLimit
    }

    if ($CancelSignalPath) {
        $params.CancelSignalPath = $CancelSignalPath
    }

    return $params
}

# ============================================================
# COMMAND EXECUTION
# ============================================================

try {
    $results = $null

    # Build scriptblock that executes the parallel operation
    $executionScript = {
        $params = Build-CommonParams

        switch ($Command) {
            'foreach' {
                if ([string]::IsNullOrWhiteSpace($Items)) {
                    throw "Items parameter is required for 'foreach' command"
                }

                if (-not $ScriptBlock) {
                    throw "ScriptBlock parameter is required for 'foreach' command"
                }

                # Safely evaluate Items expression
                # Note: This is still Invoke-Expression but limited to this CLI context
                # TypeScript should pass safe expressions only
                try {
                    $itemsArray = Invoke-Expression $Items
                }
                catch {
                    throw "Failed to evaluate Items expression '$Items': $_"
                }

                parforeach -Data $itemsArray -ScriptBlock $ScriptBlock @params
            }

            'for' {
                if ($Count -le 0) {
                    throw "Count parameter must be greater than 0 for 'for' command"
                }

                if (-not $ScriptBlock) {
                    throw "ScriptBlock parameter is required for 'for' command"
                }

                parfor -Count $Count -ScriptBlock $ScriptBlock @params
            }

            'range' {
                if ([string]::IsNullOrWhiteSpace($Range)) {
                    throw "Range parameter is required for 'range' command"
                }

                if (-not $ScriptBlock) {
                    throw "ScriptBlock parameter is required for 'range' command"
                }

                # Safely evaluate Range expression
                try {
                    $rangeArray = Invoke-Expression $Range
                }
                catch {
                    throw "Failed to evaluate Range expression '$Range': $_"
                }

                parrange -Range $rangeArray -ScriptBlock $ScriptBlock @params
            }

            'while' {
                if (-not $Condition) {
                    throw "Condition parameter is required for 'while' command"
                }

                if (-not $ScriptBlock) {
                    throw "ScriptBlock parameter is required for 'while' command"
                }

                parwhile -Condition $Condition -ScriptBlock $ScriptBlock @params
            }

            'until' {
                if (-not $Condition) {
                    throw "Condition parameter is required for 'until' command"
                }

                if (-not $ScriptBlock) {
                    throw "ScriptBlock parameter is required for 'until' command"
                }

                paruntil -Condition $Condition -ScriptBlock $ScriptBlock @params
            }

            'batch' {
                if ([string]::IsNullOrWhiteSpace($InputPath)) {
                    throw "InputPath parameter is required for 'batch' command"
                }

                $batchParams = @{
                    InputPath      = $InputPath
                    ProcessingType = $ProcessingType
                }

                if ($OutputPath) {
                    $batchParams.OutputPath = $OutputPath
                }

                if ($ThrottleLimit) {
                    $batchParams.ThrottleLimit = $ThrottleLimit
                }

                if ($ShowProgress) {
                    $batchParams.ShowProgress = $true
                }

                Invoke-ParallelBatchProcessing @batchParams
            }

            default {
                throw "Unknown command: $Command"
            }
        }
    }

    # ============================================================
    # ASYNC JOB MODE (for TypeScript extension)
    # ============================================================

    if ($isAsyncJob) {
        # Use Invoke-ParallelJobWithSignal for async execution
        Invoke-ParallelJobWithSignal `
            -ScriptBlock $executionScript `
            -SignalPath $SignalPath `
            -ResultPath $ResultPath `
            -CancelSignalPath $CancelSignalPath `
            -JobId $JobId

        # No output to stdout in async mode (signal files are the communication channel)
        exit 0
    }

    # ============================================================
    # DIRECT EXECUTION MODE (returns results immediately)
    # ============================================================

    else {
        $results = & $executionScript

        # Output results in requested format
        if ($null -ne $results) {
            switch ($OutputFormat) {
                'json' {
                    $results | ConvertTo-Json -Depth 10
                }
                'jsonl' {
                    $results | ForEach-Object {
                        $_ | ConvertTo-Json -Compress -Depth 10
                    }
                }
                'text' {
                    $results | Out-String
                }
                'objects' {
                    # Return raw PowerShell objects
                    $results
                }
            }
        }

        exit 0
    }
}
catch {
    # In async mode, write error to signal file
    if ($isAsyncJob -and $SignalPath) {
        $errorSignal = @{
            jobId     = $JobId
            status    = 'failed'
            timestamp = (Get-Date).ToString('o')
            error     = $_.Exception.Message
            stack     = $_.ScriptStackTrace
        }

        try {
            $errorSignal | ConvertTo-Json | Set-Content $SignalPath -Encoding UTF8
        }
        catch {
            # Best effort - if we can't write signal file, at least write to stderr
            Write-Error "Failed to write error signal: $_"
        }
    }

    # Always write to stderr for logging
    Write-Error "Parallel operation failed: $_"
    Write-Error $_.ScriptStackTrace

    exit 1
}
