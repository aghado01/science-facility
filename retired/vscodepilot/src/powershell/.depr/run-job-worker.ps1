# run-job-worker.ps1 - Isolated worker for a single parallel job
#
# This script is spawned by CopilotWorker.ps1 for each parallel job.
# It runs in complete isolation - its own process, its own runspace pool.
# Results are written to JSONL file, completion is signaled via signal file.
#
# Communication Protocol (File-based):
# - Reads: CancelPath (checked periodically for cancellation request)
# - Writes: ResultPath (JSONL - one result per line)
# - Writes: SignalPath (JSON - completion status)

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
    # Import parallel processing module
    $modulePath = Join-Path $ExtensionPath "lib\powershell\ParForPowerShellCP.psm1"

    if (-not (Test-Path $modulePath)) {
        throw "ParForPowerShellCP module not found at: $modulePath"
    }

    Import-Module $modulePath -Force -ErrorAction Stop
    Write-Host "[JobWorker:$JobId] Loaded ParForPowerShellCP module" -ForegroundColor Gray

    # Execute the job script
    # The script should contain parallel operations (parfor, parforeach, etc.)
    Write-Host "[JobWorker:$JobId] Executing script..." -ForegroundColor Gray

    $scriptBlock = [ScriptBlock]::Create($Script)
    $results = & $scriptBlock

    # Check if cancelled during execution
    if (Test-Path $CancelPath) {
        Write-Host "[JobWorker:$JobId] Cancellation detected" -ForegroundColor Yellow

        # Write cancellation signal
        $signal = @{
            jobId = $JobId
            status = "cancelled"
            timestamp = (Get-Date).ToString("o")
            message = "Job was cancelled by user"
            itemCount = 0
        }

        $signal | ConvertTo-Json -Compress | Set-Content $SignalPath -Force

        Write-Host "[JobWorker:$JobId] Cancelled at $(Get-Date)" -ForegroundColor Yellow
        exit 0
    }

    # Write results to JSONL file (one JSON object per line)
    if ($results) {
        Write-Host "[JobWorker:$JobId] Writing $($results.Count) results..." -ForegroundColor Gray

        $results | ForEach-Object {
            try {
                $_ | ConvertTo-Json -Compress -Depth 10 | Add-Content $ResultPath -Force
            } catch {
                # If individual result fails to serialize, write error object
                @{
                    Error = $_.Exception.Message
                    Type = "SerializationError"
                } | ConvertTo-Json -Compress | Add-Content $ResultPath -Force
            }
        }
    } else {
        Write-Host "[JobWorker:$JobId] No results to write" -ForegroundColor Gray
    }

    # Write completion signal
    $signal = @{
        jobId = $JobId
        status = "completed"
        timestamp = (Get-Date).ToString("o")
        resultPath = $ResultPath
        itemCount = if ($results) { ($results | Measure-Object).Count } else { 0 }
        message = "Job completed successfully"
    }

    $signal | ConvertTo-Json -Compress | Set-Content $SignalPath -Force

    Write-Host "[JobWorker:$JobId] Completed at $(Get-Date) - $($signal.itemCount) items" -ForegroundColor Green

} catch {
    # Write error signal
    Write-Host "[JobWorker:$JobId] ERROR: $_" -ForegroundColor Red

    $signal = @{
        jobId = $JobId
        status = "failed"
        timestamp = (Get-Date).ToString("o")
        error = $_.Exception.Message
        errorType = $_.Exception.GetType().Name
        stackTrace = $_.ScriptStackTrace
        itemCount = 0
    }

    $signal | ConvertTo-Json -Compress | Set-Content $SignalPath -Force

    Write-Host "[JobWorker:$JobId] Failed at $(Get-Date)" -ForegroundColor Red
    exit 1
}
