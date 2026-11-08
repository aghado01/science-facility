#Requires -Version 7.2

<#
.SYNOPSIS
    Command-line interface for parallel-toolbox-v2 - user-friendly parallel processing.

.DESCRIPTION
    CLI wrapper that exposes parfor, parforeach, parrange, parwhile, paruntil
    commands for easy invocation by TypeScript extension and interactive users.

    Provides two execution modes:
    1. Direct execution (sync) - Returns results immediately
    2. Async job execution - Writes results to signal/result files

    Uses the v2 hybrid architecture (class-based engine with function API).

.NOTES
    Author: azriy
    Version: 2.0.0 (Hybrid Architecture)
    Requires: parallel-toolbox-v2.psm1 (PowerShell 7.2+)

.EXAMPLE
    # Direct execution - returns results as JSON
    .\Invoke-ParallelToolbox.ps1 -Command foreach -Items 'Get-ChildItem -Recurse' -ScriptBlock '{ param($f) Get-FileHash $f.FullName }'

.EXAMPLE
    # Async job execution - writes to signal/result files
    .\Invoke-ParallelToolbox.ps1 -Command for -Count 100 -ScriptBlock '{ param($i) $i * 2 }' -JobId "job_123" -SignalPath ".\job_123.signal" -ResultPath ".\job_123.jsonl"

.EXAMPLE
    # Batch processing with progress
    .\Invoke-ParallelToolbox.ps1 -Command batch -InputPath .\logs -ProcessingType LogAnalysis -ShowProgress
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

    # For 'while' and 'until' commands - condition scriptblock as string
    [string]$Condition,

    # ScriptBlock to execute (required for all non-batch commands) as string
    [string]$ScriptBlock,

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

$moduleName = "parallel-engine-v2"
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
# HELPER FUNCTIONS
# ============================================================

function Build-CommonParams {
    <#
    .SYNOPSIS
        Build common parameters for parallel functions.
    #>
    $params = @{}

    if ($ThrottleLimit) {
        $params.ThrottleLimit = $ThrottleLimit
    }

    if ($CancelSignalPath) {
        $params.CancelSignalPath = $CancelSignalPath
    }

    return $params
}

function ConvertTo-ScriptBlock {
    <#
    .SYNOPSIS
        Safely convert string to ScriptBlock.
    #>
    param([string]$ScriptString)

    if ([string]::IsNullOrWhiteSpace($ScriptString)) {
        return $null
    }

    try {
        return [scriptblock]::Create($ScriptString)
    }
    catch {
        throw "Failed to parse ScriptBlock: $_"
    }
}

function Invoke-SafeExpression {
    <#
    .SYNOPSIS
        Safely evaluate PowerShell expression with error handling.
    #>
    param(
        [string]$Expression,
        [string]$ExpressionName
    )

    if ([string]::IsNullOrWhiteSpace($Expression)) {
        throw "$ExpressionName expression cannot be empty"
    }

    try {
        # Note: Using Invoke-Expression here is intentional for CLI flexibility
        # TypeScript extension should only pass safe, validated expressions
        return Invoke-Expression $Expression
    }
    catch {
        throw "Failed to evaluate $ExpressionName expression '$Expression': $_"
    }
}

# ============================================================
# COMMAND EXECUTION BUILDER
# ============================================================

function Build-ExecutionScript {
    <#
    .SYNOPSIS
        Build the scriptblock that executes the parallel operation.
    #>

    $executionScript = {
        $params = Build-CommonParams

        switch ($Command) {
            'foreach' {
                if ([string]::IsNullOrWhiteSpace($Items)) {
                    throw "Items parameter is required for 'foreach' command"
                }

                if ([string]::IsNullOrWhiteSpace($ScriptBlock)) {
                    throw "ScriptBlock parameter is required for 'foreach' command"
                }

                # Parse scriptblock
                $sb = ConvertTo-ScriptBlock -ScriptString $ScriptBlock

                # Safely evaluate Items expression
                $itemsArray = Invoke-SafeExpression -Expression $Items -ExpressionName "Items"

                # Execute parallel foreach
                parforeach -Data $itemsArray -ScriptBlock $sb @params
            }

            'for' {
                if ($Count -le 0) {
                    throw "Count parameter must be greater than 0 for 'for' command"
                }

                if ([string]::IsNullOrWhiteSpace($ScriptBlock)) {
                    throw "ScriptBlock parameter is required for 'for' command"
                }

                # Parse scriptblock
                $sb = ConvertTo-ScriptBlock -ScriptString $ScriptBlock

                # Execute parallel for
                parfor -Count $Count -ScriptBlock $sb @params
            }

            'range' {
                if ([string]::IsNullOrWhiteSpace($Range)) {
                    throw "Range parameter is required for 'range' command"
                }

                if ([string]::IsNullOrWhiteSpace($ScriptBlock)) {
                    throw "ScriptBlock parameter is required for 'range' command"
                }

                # Parse scriptblock
                $sb = ConvertTo-ScriptBlock -ScriptString $ScriptBlock

                # Safely evaluate Range expression
                $rangeArray = Invoke-SafeExpression -Expression $Range -ExpressionName "Range"

                # Execute parallel range
                parrange -Range $rangeArray -ScriptBlock $sb @params
            }

            'while' {
                if ([string]::IsNullOrWhiteSpace($Condition)) {
                    throw "Condition parameter is required for 'while' command"
                }

                if ([string]::IsNullOrWhiteSpace($ScriptBlock)) {
                    throw "ScriptBlock parameter is required for 'while' command"
                }

                # Parse scriptblocks
                $conditionSb = ConvertTo-ScriptBlock -ScriptString $Condition
                $sb = ConvertTo-ScriptBlock -ScriptString $ScriptBlock

                # Execute parallel while
                parwhile -Condition $conditionSb -ScriptBlock $sb @params
            }

            'until' {
                if ([string]::IsNullOrWhiteSpace($Condition)) {
                    throw "Condition parameter is required for 'until' command"
                }

                if ([string]::IsNullOrWhiteSpace($ScriptBlock)) {
                    throw "ScriptBlock parameter is required for 'until' command"
                }

                # Parse scriptblocks
                $conditionSb = ConvertTo-ScriptBlock -ScriptString $Condition
                $sb = ConvertTo-ScriptBlock -ScriptString $ScriptBlock

                # Execute parallel until
                paruntil -Condition $conditionSb -ScriptBlock $sb @params
            }

            'batch' {
                if ([string]::IsNullOrWhiteSpace($InputPath)) {
                    throw "InputPath parameter is required for 'batch' command"
                }

                if (-not (Test-Path $InputPath)) {
                    throw "InputPath does not exist: $InputPath"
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

                # Execute batch processing
                Invoke-ParallelBatchProcessing @batchParams
            }

            default {
                throw "Unknown command: $Command"
            }
        }
    }

    return $executionScript
}

# ============================================================
# MAIN EXECUTION
# ============================================================

try {
    # Build the execution scriptblock
    $executionScript = Build-ExecutionScript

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
        # Execute and collect results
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
                    # Return raw PowerShell objects (for interactive use)
                    $results
                }
            }
        }

        exit 0
    }
}
catch {
    # ============================================================
    # ERROR HANDLING
    # ============================================================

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
