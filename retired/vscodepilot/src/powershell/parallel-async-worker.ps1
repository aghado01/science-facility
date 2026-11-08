#Requires -Version 7.2

<#
.SYNOPSIS
    Isolated job worker for asynchronous parallel operations.

.DESCRIPTION
    Worker script spawned by supervisor-host for background parallel jobs.
    Runs in complete isolation with its own runspace pool.

    COMMUNICATION: Signal files (*.signal, *.jsonl)
    LIFECYCLE: Per-job (self-terminates on completion)
    SPAWNED BY: supervisor-host-v2.psm1 (Start-JobWorker function)

.NOTES
    Domain: Parallel Processing
    Role: Job Worker (Asynchronous)
    Pattern: Background Execution
#>


[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$JobId,

    [Parameter(Mandatory)]
    [string]$Script,

    [Parameter(Mandatory)]
    [string]$ResultPath,

    [Parameter(Mandatory)]
    [string]$SignalPath,

    [Parameter(Mandatory)]
    [string]$CancelPath,

    [Parameter(Mandatory)]
    [string]$ExtensionPath
)

$ErrorActionPreference = 'Continue'

Write-Host "[JobWorker:$JobId] Starting at $(Get-Date)" -ForegroundColor Cyan

try {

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

    Write-Host "[JobWorker:$JobId] Module loaded: $moduleName" -ForegroundColor Gray

    # Execute the job script using Invoke-ParallelJobWithSignal
    Invoke-ParallelJobWithSignal `
        -ScriptBlock ([scriptblock]::Create($Script)) `
        -JobId $JobId `
        -SignalPath $SignalPath `
        -ResultPath $ResultPath `
        -CancelSignalPath $CancelPath

    Write-Host "[JobWorker:$JobId] Completed successfully at $(Get-Date)" -ForegroundColor Green

}
catch {
    Write-Host "[JobWorker:$JobId] FAILED: $_" -ForegroundColor Red
    Write-Host $_.ScriptStackTrace -ForegroundColor Red

    # Ensure error signal is written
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
        Write-Host "[JobWorker:$JobId] Could not write error signal: $_" -ForegroundColor Red
    }

    exit 1
}

exit 0
