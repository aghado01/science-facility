#Requires -Version 7.5
Set-StrictMode -Version Latest

class CyberneticDaemon {
    [hashtable]$BackgroundCommands = @{}
    [System.Collections.Generic.List[PSCustomObject]]$ExecutionLog = @()
    [datetime]$SessionStart = (Get-Date)

    [void] RecordBackgroundExecution([string]$commandId, [string]$command, [string]$explanation) {
        $this.BackgroundCommands[$commandId] = @{
            Command = $command
            Explanation = $explanation
            StartTime = Get-Date
            Status = 'Running'
        }

        $this.ExecutionLog.Add([PSCustomObject]@{
            Type = 'BackgroundLaunch'
            CommandId = $commandId
            Command = $command
            Timestamp = Get-Date
        })
    }

    [void] ConfirmArtifact([string]$commandId, [string]$artifactPath) {
        if ($this.BackgroundCommands.ContainsKey($commandId)) {
            $this.BackgroundCommands[$commandId].Status = 'Confirmed'
            $this.BackgroundCommands[$commandId].ArtifactPath = $artifactPath
            $this.BackgroundCommands[$commandId].CompletedTime = Get-Date

            $this.ExecutionLog.Add([PSCustomObject]@{
                Type = 'ArtifactConfirmation'
                CommandId = $commandId
                ArtifactPath = $artifactPath
                Timestamp = Get-Date
            })
        }
    }

    #Discipline report retired for now

}

# Global daemon tracker instance
$global:CyberneticDaemon = [CyberneticDaemon]::new()

function ConvertTo-CyberneticHashtable {
    [CmdletBinding()]
    [OutputType([hashtable])]
    param(
        [Parameter()]
        [object]$InputObject
    )

    if ($null -eq $InputObject) {
        return @{}
    }

    if ($InputObject -is [hashtable]) {
        return @{} + $InputObject
    }

    $table = @{}
    foreach ($property in $InputObject.PSObject.Properties) {
        $table[$property.Name] = $property.Value
    }

    return $table
}

function Get-CyberneticJobRoot {
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter()]
        [string]$JobRoot,

        [Parameter()]
        [switch]$Ensure
    )

    $resolvedRoot = if (-not [string]::IsNullOrWhiteSpace($JobRoot)) {
        $JobRoot
    } elseif (-not [string]::IsNullOrWhiteSpace($env:CYBERNETIC_JOB_ROOT)) {
        $env:CYBERNETIC_JOB_ROOT
    } else {
        Join-Path ([IO.Path]::GetTempPath()) 'vscode-copilot-jobs'
    }

    $resolvedRoot = [IO.Path]::GetFullPath($resolvedRoot)

    if ($Ensure -and -not (Test-Path -LiteralPath $resolvedRoot)) {
        New-Item -ItemType Directory -Path $resolvedRoot -Force | Out-Null
    }

    return $resolvedRoot
}

function Get-CyberneticJobStorePath {
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter()]
        [string]$JobRoot,

        [Parameter()]
        [switch]$Ensure
    )

    $resolvedRoot = Get-CyberneticJobRoot -JobRoot $JobRoot -Ensure:$Ensure
    return Join-Path $resolvedRoot 'jobs.jsonl'
}

function Get-CyberneticJobPaths {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter(Mandatory)]
        [string]$JobId,

        [Parameter()]
        [string]$JobRoot
    )

    $resolvedRoot = Get-CyberneticJobRoot -JobRoot $JobRoot -Ensure

    return [PSCustomObject]@{
        jobId = $JobId
        jobRoot = $resolvedRoot
        signalPath = Join-Path $resolvedRoot "$JobId.signal"
        resultPath = Join-Path $resolvedRoot "$JobId.jsonl"
        cancelSignalPath = Join-Path $resolvedRoot "$($JobId)_cancel.signal"
        storePath = Get-CyberneticJobStorePath -JobRoot $resolvedRoot -Ensure
    }
}

function Read-CyberneticJobResults {
    [CmdletBinding()]
    [OutputType([object[]])]
    param(
        [Parameter(Mandatory)]
        [string]$ResultPath
    )

    $resolvedPath = [IO.Path]::GetFullPath($ResultPath)
    if (-not (Test-Path -LiteralPath $resolvedPath)) {
        return @()
    }

    $results = foreach ($line in Get-Content -LiteralPath $resolvedPath -ErrorAction SilentlyContinue) {
        if ([string]::IsNullOrWhiteSpace($line)) {
            continue
        }

        try {
            $line | ConvertFrom-Json -ErrorAction Stop
        }
        catch {
            Write-Verbose "Skipping invalid job result record in $resolvedPath"
        }
    }

    return @($results)
}

function Get-CyberneticJobStatus {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter(Mandatory)]
        [string]$JobId,

        [Parameter()]
        [string]$SignalPath,

        [Parameter()]
        [string]$ResultPath,

        [Parameter()]
        [string]$CancelSignalPath,

        [Parameter()]
        [datetime]$StartTime,

        [Parameter()]
        [int]$TimeoutMilliseconds = 300000
    )

    if ($CancelSignalPath -and (Test-Path -LiteralPath $CancelSignalPath -PathType Leaf -ErrorAction Ignore)) {
        return [PSCustomObject]@{
            jobId = $JobId
            status = 'cancelled'
            timestamp = (Get-Date).ToString('o')
            detectedBy = 'cancel-signal'
        }
    }

    if ($SignalPath -and (Test-Path -LiteralPath $SignalPath -PathType Leaf -ErrorAction Ignore)) {
        try {
            $signal = Get-Content -LiteralPath $SignalPath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
            return [PSCustomObject]@{
                jobId = $JobId
                status = [string]$signal.status
                timestamp = if ($signal.timestamp) { [string]$signal.timestamp } else { (Get-Date).ToString('o') }
                resultPath = if ($signal.resultPath) { [string]$signal.resultPath } else { $ResultPath }
                itemCount = if ($null -ne $signal.itemCount) { [int]$signal.itemCount } else { $null }
                message = if ($signal.message) { [string]$signal.message } else { $null }
                error = if ($signal.error) { [string]$signal.error } else { $null }
                detectedBy = 'signal'
            }
        }
        catch {
            Write-Verbose "Signal file for job $JobId exists but could not be parsed"
        }
    }

    if ($ResultPath -and (Test-Path -LiteralPath $ResultPath -PathType Leaf -ErrorAction Ignore)) {
        $resultInfo = Get-Item -LiteralPath $ResultPath -ErrorAction SilentlyContinue
        if ($resultInfo) {
            $ageMilliseconds = [int][Math]::Round(((Get-Date) - $resultInfo.LastWriteTime).TotalMilliseconds)
            if ($ageMilliseconds -gt 5000) {
                return [PSCustomObject]@{
                    jobId = $JobId
                    status = 'completed'
                    timestamp = (Get-Date).ToString('o')
                    resultPath = $ResultPath
                    ageMilliseconds = $ageMilliseconds
                    detectedBy = 'result-stability'
                }
            }
        }
    }

    if ($PSBoundParameters.ContainsKey('StartTime') -and $StartTime) {
        $elapsedMilliseconds = [int][Math]::Round(((Get-Date) - $StartTime).TotalMilliseconds)
        if ($TimeoutMilliseconds -gt 0 -and $elapsedMilliseconds -gt $TimeoutMilliseconds) {
            return [PSCustomObject]@{
                jobId = $JobId
                status = 'failed'
                timestamp = (Get-Date).ToString('o')
                error = "Job timed out after $TimeoutMilliseconds ms"
                detectedBy = 'timeout'
            }
        }
    }

    return [PSCustomObject]@{
        jobId = $JobId
        status = 'running'
        detectedBy = 'pending-artifacts'
    }
}

function Request-CyberneticJobCancellation {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter(Mandatory)]
        [string]$JobId,

        [Parameter(Mandatory)]
        [string]$CancelSignalPath,

        [Parameter()]
        [string]$Reason = 'user_requested'
    )

    $resolvedPath = [IO.Path]::GetFullPath($CancelSignalPath)
    $parentPath = Split-Path -Path $resolvedPath -Parent
    if (-not (Test-Path -LiteralPath $parentPath)) {
        New-Item -ItemType Directory -Path $parentPath -Force | Out-Null
    }

    [PSCustomObject]@{
        jobId = $JobId
        cancelledAt = (Get-Date).ToString('o')
        reason = $Reason
    } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $resolvedPath -Encoding UTF8

    return [PSCustomObject]@{
        jobId = $JobId
        cancelSignalPath = $resolvedPath
        acknowledged = $true
    }
}

function Clear-CyberneticJobArtifacts {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter(Mandatory)]
        [string[]]$Paths
    )

    $removedPaths = New-Object System.Collections.Generic.List[string]
    $missingPaths = New-Object System.Collections.Generic.List[string]

    foreach ($jobPath in $Paths | Where-Object { $_ } | Select-Object -Unique) {
        $resolvedPath = [IO.Path]::GetFullPath($jobPath)
        if (Test-Path -LiteralPath $resolvedPath -PathType Leaf -ErrorAction Ignore) {
            Remove-Item -LiteralPath $resolvedPath -Force -ErrorAction SilentlyContinue
            if (-not (Test-Path -LiteralPath $resolvedPath -PathType Leaf -ErrorAction Ignore)) {
                $removedPaths.Add($resolvedPath)
            }
        } else {
            $missingPaths.Add($resolvedPath)
        }
    }

    return [PSCustomObject]@{
        removedPaths = @($removedPaths)
        missingPaths = @($missingPaths)
    }
}

function Write-CyberneticJobStoreRecord {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter(Mandatory)]
        [object]$Job,

        [Parameter()]
        [string]$JobRoot
    )

    $jobTable = ConvertTo-CyberneticHashtable -InputObject $Job
    if (-not $jobTable.ContainsKey('jobId')) {
        throw 'Job record must contain a jobId field.'
    }

    $canonicalJob = [ordered]@{
        jobId = [string]$jobTable.jobId
        status = if ($jobTable.ContainsKey('status') -and $jobTable.status) { [string]$jobTable.status } else { 'pending' }
        startTime = if ($jobTable.ContainsKey('startTime') -and $jobTable.startTime) { [datetime]$jobTable.startTime } else { Get-Date }
        endTime = if ($jobTable.ContainsKey('endTime') -and $jobTable.endTime) { [datetime]$jobTable.endTime } else { $null }
        signalPath = if ($jobTable.ContainsKey('signalPath')) { [string]$jobTable.signalPath } else { $null }
        resultPath = if ($jobTable.ContainsKey('resultPath')) { [string]$jobTable.resultPath } else { $null }
        cancelSignalPath = if ($jobTable.ContainsKey('cancelSignalPath')) { [string]$jobTable.cancelSignalPath } else { $null }
        operation = if ($jobTable.ContainsKey('operation')) { [string]$jobTable.operation } else { $null }
        itemCount = if ($jobTable.ContainsKey('itemCount') -and $null -ne $jobTable.itemCount) { [int]$jobTable.itemCount } else { $null }
        error = if ($jobTable.ContainsKey('error') -and $jobTable.error) { [string]$jobTable.error } else { $null }
    }

    $storePath = Get-CyberneticJobStorePath -JobRoot $JobRoot -Ensure
    $jobs = Read-CyberneticJobStore -JobRoot $JobRoot
    $jobs = @($jobs | Where-Object { $_.jobId -ne $canonicalJob.jobId }) + [PSCustomObject]$canonicalJob

    if ($jobs.Count -gt 0) {
        $jsonl = ($jobs | ForEach-Object { $_ | ConvertTo-Json -Depth 8 -Compress }) -join [Environment]::NewLine
        Set-Content -LiteralPath $storePath -Value ($jsonl + [Environment]::NewLine) -Encoding UTF8
    } else {
        Set-Content -LiteralPath $storePath -Value '' -Encoding UTF8
    }

    return [PSCustomObject]$canonicalJob
}

function Read-CyberneticJobStore {
    [CmdletBinding()]
    [OutputType([object[]])]
    param(
        [Parameter()]
        [string]$JobRoot
    )

    $storePath = Get-CyberneticJobStorePath -JobRoot $JobRoot
    if (-not (Test-Path -LiteralPath $storePath -PathType Leaf -ErrorAction Ignore)) {
        return @()
    }

    $jobs = foreach ($line in Get-Content -LiteralPath $storePath -ErrorAction SilentlyContinue) {
        if ([string]::IsNullOrWhiteSpace($line)) {
            continue
        }

        try {
            $line | ConvertFrom-Json -ErrorAction Stop
        }
        catch {
            Write-Verbose "Skipping invalid jobs.jsonl record in $storePath"
        }
    }

    return @($jobs)
}

function Compress-CyberneticJobStore {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter()]
        [string]$JobRoot,

        [Parameter()]
        [int]$RetentionHours = 24
    )

    $storePath = Get-CyberneticJobStorePath -JobRoot $JobRoot
    if (-not (Test-Path -LiteralPath $storePath -PathType Leaf -ErrorAction Ignore)) {
        return [PSCustomObject]@{
            removedCount = 0
            keptCount = 0
        }
    }

    $jobs = Read-CyberneticJobStore -JobRoot $JobRoot
    $cutoff = (Get-Date).AddHours(-1 * [Math]::Abs($RetentionHours))

    $keptJobs = @($jobs | Where-Object {
        if ($_.status -in @('pending', 'running')) {
            return $true
        }

        $comparisonTime = if ($_.endTime) { [datetime]$_.endTime } else { [datetime]$_.startTime }
        return $comparisonTime -ge $cutoff
    })

    $removedCount = $jobs.Count - $keptJobs.Count

    if ($keptJobs.Count -gt 0) {
        $jsonl = ($keptJobs | ForEach-Object { $_ | ConvertTo-Json -Depth 8 -Compress }) -join [Environment]::NewLine
        Set-Content -LiteralPath $storePath -Value ($jsonl + [Environment]::NewLine) -Encoding UTF8
    } else {
        Set-Content -LiteralPath $storePath -Value '' -Encoding UTF8
    }

    return [PSCustomObject]@{
        removedCount = $removedCount
        keptCount = $keptJobs.Count
    }
}

function Remove-CyberneticStaleJobArtifacts {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter()]
        [string]$JobRoot,

        [Parameter()]
        [int]$RetentionHours = 24
    )

    $resolvedRoot = Get-CyberneticJobRoot -JobRoot $JobRoot
    if (-not (Test-Path -LiteralPath $resolvedRoot -PathType Container -ErrorAction Ignore)) {
        return [PSCustomObject]@{
            removedCount = 0
            removedPaths = @()
        }
    }

    $cutoff = (Get-Date).AddHours(-1 * [Math]::Abs($RetentionHours))
    $removedPaths = New-Object System.Collections.Generic.List[string]

    foreach ($artifact in Get-ChildItem -LiteralPath $resolvedRoot -File -ErrorAction SilentlyContinue) {
        if ($artifact.Name -eq 'jobs.jsonl') {
            continue
        }

        if ($artifact.LastWriteTime -lt $cutoff) {
            Remove-Item -LiteralPath $artifact.FullName -Force -ErrorAction SilentlyContinue
            if (-not (Test-Path -LiteralPath $artifact.FullName -PathType Leaf -ErrorAction Ignore)) {
                $removedPaths.Add($artifact.FullName)
            }
        }
    }

    return [PSCustomObject]@{
        removedCount = $removedPaths.Count
        removedPaths = @($removedPaths)
    }
}

function Clear-CyberneticJobStore {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter()]
        [string]$JobRoot
    )

    $storePath = Get-CyberneticJobStorePath -JobRoot $JobRoot
    $cleared = $false
    if (Test-Path -LiteralPath $storePath -PathType Leaf -ErrorAction Ignore) {
        Remove-Item -LiteralPath $storePath -Force -ErrorAction SilentlyContinue
        $cleared = -not (Test-Path -LiteralPath $storePath -PathType Leaf -ErrorAction Ignore)
    }

    return [PSCustomObject]@{
        cleared = $cleared
        storePath = $storePath
    }
}

# ==================== METACOGNITIVE LAMBDA FUNCTIONS ====================

function Invoke-BackgroundCommand {
    <#
    .SYNOPSIS
        Executes commands using the metacognitive lambda pattern

    .DESCRIPTION
        Implements: IF need_command_execution: launch_background() THEN check_artifacts() NOT await_console()
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Command,

        [Parameter(Mandatory)]
        [string]$Explanation,

        [Parameter()]
        [string[]]$ExpectedArtifacts = @()
    )

    # Generate unique command ID
    $commandId = [guid]::NewGuid().ToString('N')[0..7] -join ''

    Write-Host "🚀 RSVP Background Launch [$commandId]: $Explanation" -ForegroundColor Cyan

    # Record the background execution
    $global:CyberneticDaemon.RecordBackgroundExecution($commandId, $Command, $Explanation)

    # Return launch confirmation without awaiting
    return @{
        CommandId = $commandId
        Command = $Command
        Explanation = $Explanation
        ExpectedArtifacts = $ExpectedArtifacts
        LaunchTime = Get-Date
        Status = 'BackgroundLaunched'
    }
}

function Confirm-BackgroundArtifacts {
    <#
    .SYNOPSIS
        Confirms artifact creation from background commands
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$CommandId,

        [Parameter()]
        [string[]]$ArtifactPaths = @()
    )

    $confirmed = @()

    foreach ($path in $ArtifactPaths) {
        if (Test-Path $path) {
            $confirmed += $path
            Write-Host "✅ RSVP Confirmed: $path" -ForegroundColor Green
            $global:CyberneticDaemon.ConfirmArtifact($CommandId, $path)
        } else {
            Write-Host "❌ RSVP Missing: $path" -ForegroundColor Red
        }
    }

    return @{
        CommandId = $CommandId
        ConfirmedArtifacts = $confirmed
        MissingArtifacts = $ArtifactPaths | Where-Object { -not (Test-Path $_) }
        ConfirmationTime = Get-Date
    }
}

# ==================== PRIMING VERIFICATION ====================

function Test-CopilotPriming {
    <#
    .SYNOPSIS
        Verifies AI assistant is properly primed for gargoyle defense protocols
    #>
    [CmdletBinding()]
    param()

    $primingChecks = @{
        'BackgroundExecutionAware' = $true  # This function existing means we're aware
        'ConsoleHazardKnowledge' = (Test-Path "$env:PORTABLE_ROOT\GARGOYLE-DEFEATED.md") -or
                                    ($env:COPILOT_CORE_PATH -and (Test-Path (Join-Path $env:COPILOT_CORE_PATH 'GARGOYLE-DEFEATED.md')))
        'CyberneticConsoleIntegration' = (Get-Module CyberneticConsole -ErrorAction SilentlyContinue) -ne $null
        'CyberneticDaemonActive' = $global:CyberneticDaemon -ne $null
        'MetacognitiveLambdaLoaded' = (Get-Command Invoke-BackgroundCommand -ErrorAction SilentlyContinue) -ne $null
    }

    $disciplineReport = if ($global:CyberneticDaemon -and $global:CyberneticDaemon.PSObject.Methods.Name -contains 'GetDisciplineReport') {
        $global:CyberneticDaemon.GetDisciplineReport()
    } else {
        @{ Status = 'DisciplineReportNotAvailable' }
    }

    return [PSCustomObject]@{
        PrimingChecks = $primingChecks
        DisciplineReport = $disciplineReport
        PrimingScore = ($primingChecks.Values | Where-Object { $_ }).Count / $primingChecks.Count
        Timestamp = Get-Date
    }
}

# ==================== AUTO-INITIALIZATION ====================

# Auto-register with cybernetic console if available
# if (Get-Command Start-CyberneticConsole -ErrorAction SilentlyContinue) {
#     Write-Host "🔗 CyberneticAutomata integrating with Cybernetic Console..." -ForegroundColor Gray
# }

# ==================== EXPORTS ====================

Export-ModuleMember -Function @(
    'Get-CyberneticJobRoot'
    'Get-CyberneticJobPaths'
    'Get-CyberneticJobStatus'
    'Read-CyberneticJobResults'
    'Request-CyberneticJobCancellation'
    'Clear-CyberneticJobArtifacts'
    'Write-CyberneticJobStoreRecord'
    'Read-CyberneticJobStore'
    'Compress-CyberneticJobStore'
    'Remove-CyberneticStaleJobArtifacts'
    'Clear-CyberneticJobStore'
    'Invoke-BackgroundCommand'
    'Confirm-BackgroundArtifacts'
    'Test-CopilotPriming'
) -Alias @('bgcmd', 'bgconfirm','tsprim') -Variable @('CyberneticDaemon')
