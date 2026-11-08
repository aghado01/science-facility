#Requires -Version 7.0

<#
.SYNOPSIS
    Command-line interface for ParForPowerShell - user-friendly parallel processing.

.DESCRIPTION
    Simple CLI wrapper that exposes parfor, parforeach, parrange commands
    for easy invocation by Copilot and interactive users.

    This provides the "simple API" that TypeScript talks to.

.NOTES
    Author: azriy
    Version: 1.0.0
    Requires: ParForPowerShellCP.psm1

.EXAMPLE
    # Parallel foreach over files
    Invoke-ParForPowerShell -Command foreach -Items 'Get-ChildItem -Recurse' -ScriptBlock '{ param($f) Get-FileHash $f.FullName }'

.EXAMPLE
    # Parallel for loop
    Invoke-ParForPowerShell -Command for -Count 100 -ScriptBlock '{ param($i) "Item $i" }'

.EXAMPLE
    # Parallel range
    Invoke-ParForPowerShell -Command range -Range '1..1000' -ScriptBlock '{ param($n) $n * $n }'
#>

param(
    [Parameter(Mandatory)]
    [ValidateSet('foreach', 'for', 'range', 'while', 'until', 'batch')]
    [string]$Command,

    # For 'foreach' command
    [string]$Items,

    # For 'for' command
    [int]$Count,

    # For 'range' command
    [string]$Range,

    # For 'while' and 'until' commands
    [scriptblock]$Condition,

    # ScriptBlock to execute (required for all commands)
    [Parameter(Mandatory)]
    [scriptblock]$ScriptBlock,

    # Optional parameters
    [int]$ThrottleLimit,

    # For batch processing
    [string]$InputPath,
    [string]$OutputPath,
    [ValidateSet('FileHash', 'LogAnalysis', 'FileStats', 'TextProcessing')]
    [string]$ProcessingType = 'FileStats',
    [switch]$ShowProgress,

    # Async job support
    [string]$JobId,
    [string]$SignalPath,
    [string]$ResultPath,
    [string]$CancelSignalPath,

    # Output format
    [ValidateSet('json', 'jsonl', 'text', 'none')]
    [string]$OutputFormat = 'json'
)

# Import the ParForPowerShell module
$module_name = "parallel-toolbox-cp"
$modulePath = Join-Path $PSScriptRoot "$module_name.psm1"
if (-not (Test-Path $modulePath)) {
    throw "Cannot find $module_name.psm1 at $modulePath"
} else {
    Import-Module $modulePath -Force
}

# Build parameters hash
$params = @{}

if ($ThrottleLimit) {
    $params.ThrottleLimit = $ThrottleLimit
}

if ($CancelSignalPath) {
    $params.CancelSignalPath = $CancelSignalPath
}

# Execute the appropriate command
$results = $null

try {
    switch ($Command) {
        'foreach' {
            if (-not $Items) {
                throw "Items parameter is required for 'foreach' command"
            }

            # Evaluate the Items expression
            $itemsArray = Invoke-Expression $Items

            $results = parforeach -Data $itemsArray -ScriptBlock $ScriptBlock @params
        }

        'for' {
            if ($Count -le 0) {
                throw "Count parameter must be greater than 0 for 'for' command"
            }

            $results = parfor -Count $Count -ScriptBlock $ScriptBlock @params
        }

        'range' {
            if (-not $Range) {
                throw "Range parameter is required for 'range' command"
            }

            # Evaluate the range expression
            $rangeArray = Invoke-Expression $Range

            $results = parrange -Range $rangeArray -ScriptBlock $ScriptBlock @params
        }

        'while' {
            if (-not $Condition) {
                throw "Condition parameter is required for 'while' command"
            }

            $params.Condition = $Condition
            $results = parwhile -Condition $Condition -ScriptBlock $ScriptBlock @params
        }

        'until' {
            if (-not $Condition) {
                throw "Condition parameter is required for 'until' command"
            }

            $results = paruntil -Condition $Condition -ScriptBlock $ScriptBlock @params
        }

        'batch' {
            if (-not $InputPath) {
                throw "InputPath parameter is required for 'batch' command"
            }

            $batchParams = @{
                InputPath = $InputPath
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

            $results = Invoke-ParallelBatchProcessing @batchParams
        }
    }

    # Output results in requested format
    if ($results -and $OutputFormat -ne 'none') {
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
        }
    }
    elseif ($results) {
        # Return raw objects
        $results
    }
}
catch {
    Write-Error "Parallel operation failed: $_"
    exit 1
}
