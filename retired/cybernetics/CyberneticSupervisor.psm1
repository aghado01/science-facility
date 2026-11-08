

    # [PSCustomObject] GetDisciplineReport() {
    #     $totalCommands = $this.BackgroundCommands.Count
    #     $confirmedCommands = ($this.BackgroundCommands.Values | Where-Object { $_.Status -eq 'Confirmed' }).Count

    #     return [PSCustomObject]@{
    #         TotalBackgroundExecutions = $totalCommands
    #         ConfirmedExecutions = $confirmedCommands
    #         DisciplineScore = if ($totalCommands -gt 0) { $confirmedCommands / $totalCommands } else { 1.0 }
    #         SessionDuration = (Get-Date) - $this.SessionStart
    #         ConsoleHazardViolations = 0  # Track if we ever await console output
    #     }
    # }


class CyberneticSession {
    [string]$SessionId
    [string]$WorkspaceRoot
    [datetime]$Started
    [string]$SessionDirectory
    [string]$SequenceDirectory
    [string]$ProjectDirectory
    [string]$GlobalDirectory
    [string]$SessionLogPath
    [System.Collections.Generic.List[System.IDisposable]]$Disposables

    CyberneticSession([string]$workspaceRoot, [string]$memoryRoot) {
        if ([string]::IsNullOrWhiteSpace($workspaceRoot)) {
            throw [ArgumentException]::new("Workspace root cannot be empty.", 'workspaceRoot')
        }
        if ([string]::IsNullOrWhiteSpace($memoryRoot)) {
            throw [ArgumentException]::new("Memory root cannot be empty.", 'memoryRoot')
        }

        $this.WorkspaceRoot = [Path]::GetFullPath($workspaceRoot)
        $memoryRootFull = [Path]::GetFullPath($memoryRoot)

        $this.SessionDirectory  = Join-Path -Path $memoryRootFull -ChildPath 'session'
        $this.SequenceDirectory = Join-Path -Path $memoryRootFull -ChildPath 'sequence'
        $this.ProjectDirectory  = Join-Path -Path $memoryRootFull -ChildPath 'project'
        $this.GlobalDirectory   = Join-Path -Path $memoryRootFull -ChildPath 'global'
        $this.Disposables = [System.Collections.Generic.List[System.IDisposable]]::new()
    }

    [void] Start() {
        $this.SessionId = [Guid]::NewGuid().ToString('N')
        $this.Started = [DateTime]::UtcNow

        foreach ($directory in @(
            $this.SessionDirectory,
            $this.SequenceDirectory,
            $this.ProjectDirectory,
            $this.GlobalDirectory
        )) {
            if (-not (Test-Path -LiteralPath $directory)) {
                New-Item -ItemType Directory -Path $directory -Force | Out-Null
            }
        }

        $sessionFileName = "session-$($this.SessionId).jsonl"
        $this.SessionLogPath = Join-Path -Path $this.SessionDirectory -ChildPath $sessionFileName

        $this.RecordEvent(
            'SessionStarted',
            @{
                Workspace = $this.WorkspaceRoot
                Timestamp = $this.Started.ToString('o')
            }
        )

        $null = Register-EngineEvent -SourceIdentifier PowerShell.Exiting -Action {
            try {
                if ($null -ne $args[1]) {
                    $args[1].Unregister()
                }
            }
            catch {
                # Swallow errors during shutdown
            }
        } -MessageData $this | ForEach-Object {
            $this.Disposables.Add($_)
        }
    }

    [void] RecordEvent([string]$eventName, [hashtable]$payload) {
        if ([string]::IsNullOrWhiteSpace($this.SessionLogPath)) {
            throw [InvalidOperationException]::new("Session has not been started; call Start() before RecordEvent().")
        }

        $entry = @{
            sessionId = $this.SessionId
            event     = $eventName
            payload   = $payload
            recorded  = [DateTime]::UtcNow.ToString('o')
        }

        $json = $entry | ConvertTo-Json -Depth 6
        Add-Content -Path $this.SessionLogPath -Value $json
    }

    [void] Dispose() {
        foreach ($disposable in $this.Disposables) {
            try {
                if ($null -ne $disposable) {
                    $disposable.Dispose()
                }
            }
            catch {
                # Ignore disposal errors
            }
        }
        $this.Disposables.Clear()
    }
}


function Get-CyberneticSession {
    <#
    .SYNOPSIS
        Get the current cybernetic session instance

    .DESCRIPTION
        Returns the active CyberneticSession object for direct access

    .EXAMPLE
        $session = Get-CyberneticSession
        $session.RecordEvent("MyEvent", @{ Data = "value" })
    #>
    if ($null -eq $Global:CyberneticSession) {
        throw "No active session. Run Start-CyberneticSession first."
    }
    return $Global:CyberneticSession
}

class CyberneticFeedback {
    [System.Collections.Generic.List[hashtable]]$Events

    CyberneticFeedback() {
        $this.Events = [System.Collections.Generic.List[hashtable]]::new()
    }

    [void] Push([string]$category, [string]$message, [hashtable]$metadata) {
        $this.Events.Add(@{
            category = $category
            message  = $message
            metadata = $metadata
            recorded = [DateTime]::UtcNow.ToString('o')
        })
    }

    [hashtable[]] Flush() {
        $snapshot = $this.Events.ToArray()
        $this.Events.Clear()
        return $snapshot
    }
}

function Add-CyberneticEvent {
    <#
    .SYNOPSIS
        Record an event in the cybernetic session

    .DESCRIPTION
        Delegates to the session's RecordEvent method

    .PARAMETER EventName
        Name of the event to record

    .PARAMETER Payload
        Hashtable of event data

    .EXAMPLE
        Add-CyberneticEvent -EventName "UserAction" -Payload @{ Action = "FileOpened"; File = "test.ps1" }
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$EventName,

        [hashtable]$Payload = @{}
    )

    $session = Get-CyberneticSession
    $session.RecordEvent($EventName, $Payload)

    Write-Verbose "Event recorded: $EventName"
}



function Get-SessionStats {
    <#
    .SYNOPSIS
        Get statistics about the current cybernetic session

    .DESCRIPTION
        Returns session information including ID, duration, paths, etc.

    .EXAMPLE
        Get-SessionStats

    .EXAMPLE
        qstats  # Using alias
    #>
    [CmdletBinding()]
    param()

    $session = Get-CyberneticSession

    return [PSCustomObject]@{
        PSTypeName = 'CyberneticSession.Stats'
        SessionId = $session.SessionId
        Started = $session.Started
        Duration = (Get-Date) - $session.Started
        WorkspaceRoot = $session.WorkspaceRoot
        SessionLog = $session.SessionLogPath
        TranscriptPath = if ($Global:ConsoleUI) { $Global:ConsoleUI.TranscriptPath } else { "N/A" }
        MemoryLocations = [PSCustomObject]@{
            Session = $session.SessionDirectory
            Sequence = $session.SequenceDirectory
            Project = $session.ProjectDirectory
            Global = $session.GlobalDirectory
        }
    }
}

function Get-SessionHistory {
    <#
    .SYNOPSIS
        Query the session log for recorded events

    .DESCRIPTION
        Parses the JSONL session log and returns filtered events

    .PARAMETER Type
        Filter by event type (All, Event, Error, Warning, etc.)

    .PARAMETER Last
        Return only the last N entries

    .EXAMPLE
        Get-SessionHistory -Last 10

    .EXAMPLE
        qhist -Type Error  # Using alias
    #>
    [CmdletBinding()]
    param(
        [ValidateSet('All', 'Event', 'Error', 'Warning', 'Info')]
        [string]$Type = 'All',

        [int]$Last = 0
    )

    $session = Get-CyberneticSession
    $logPath = $session.SessionLogPath

    if (-not (Test-Path $logPath)) {
        Write-Warning "Session log not found: $logPath"
        return @()
    }

    # Parse JSONL (one JSON object per line)
    $entries = Get-Content $logPath | ForEach-Object {
        try {
            $_ | ConvertFrom-Json
        } catch {
            Write-Warning "Failed to parse log entry: $_"
        }
    }

    if ($Type -ne 'All' -and $entries) {
        $entries = $entries | Where-Object { $_.Type -eq $Type -or $_.Level -eq $Type }
    }

    if ($Last -gt 0 -and $entries) {
        $entries = $entries | Select-Object -Last $Last
    }

    return $entries
}

function Test-SessionHealth {
    <#
    .SYNOPSIS
        Perform health check on the cybernetic system session

    .DESCRIPTION
        Validates that all components are functioning correctly

    #>
    [CmdletBinding()]
    param()

    $health = @{
        SessionActive = $false
        TranscriptWorking = $false
        MemoryAccessible = $false
        LoggingWorking = $false
    }

    try {
        $session = Get-CyberneticSession
        $health.SessionActive = $true

        # Check transcript (optional - Console's responsibility)
        if ($Global:ConsoleUI -and $Global:ConsoleUI.TranscriptPath) {
            if (Test-Path $Global:ConsoleUI.TranscriptPath) {
                $health.TranscriptWorking = $true
            }
        }

        # Check memory directories
        if ((Test-Path $session.SessionDirectory) -and
            (Test-Path $session.SequenceDirectory) -and
            (Test-Path $session.ProjectDirectory) -and
            (Test-Path $session.GlobalDirectory)) {
            $health.MemoryAccessible = $true
        }

        # Check logging
        if (Test-Path $session.SessionLogPath) {
            $health.LoggingWorking = $true
        }

    } catch {
        # Health check failed
    }

    $allHealthy = ($health.Values | Where-Object { $_ -eq $false }).Count -eq 0

    return [PSCustomObject]@{
        Healthy = $allHealthy
        Details = $health
        Timestamp = Get-Date
    }
}



function Register-ConsoleContextHook {
    # Register PSReadLine hooks for command-triggered assistance
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$TriggerCommand,

        [Parameter(Mandatory)]
        [string]$AssistantAgent,

        [Parameter()]
        [ValidateSet('testing', 'building', 'deploying', 'debugging', 'general')]
        [string]$ContextType = 'general',

        [Parameter()]
        [int]$MonitorDuration = 60
    )

    if (-not (Get-Command Set-PSReadLineOption -ErrorAction SilentlyContinue)) {
        Write-Warning "PSReadLine not available. Context hooks require PSReadLine."
        return
    }

    $hookDefinition = @{
        TriggerCommand    = $TriggerCommand
        AssistantAgent    = $AssistantAgent
        ContextType       = $ContextType
        MonitorDuration   = $MonitorDuration
        Registered        = Get-Date
        ConsoleAware      = $true
        AutoTrigger       = $true
    }

    # Initialize global context hook registry
    if ($null -eq $Global:ConsoleContextHooks) {
        $Global:ConsoleContextHooks = @{}
    }

    $hookKey = "$ContextType`:$TriggerCommand"
    $Global:ConsoleContextHooks[$hookKey] = $hookDefinition

    # Record in cybernetic feedback if available
    if ($Global:CyberneticConsoleState) {
        $Global:CyberneticConsoleState.Feedback.Push(
            'context_hook_registered',
            "Registered hook: $TriggerCommand → $AssistantAgent",
            $hookDefinition
        )
    }

    Write-Host "✅ Console context hook registered: $TriggerCommand → $AssistantAgent [$ContextType]" -ForegroundColor Green
}

function Register-ConsoleAwareAssistanceHook {
    # Register console-aware assistance hook for proactive monitoring
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$TriggerCommand,

        [Parameter(Mandatory)]
        [string]$TetheredAgent,

        [Parameter(Mandatory)]
        [string]$ConsoleContext,

        [int]$MonitoringDuration = 60
    )

    if (-not $script:ConsoleAssistanceHooks) {
        $script:ConsoleAssistanceHooks = @{}
    }

    $descriptor = [ordered]@{
        TriggerCommand     = $TriggerCommand
        TetheredAgent      = $TetheredAgent
        ConsoleContext     = $ConsoleContext
        MonitoringDuration = $MonitoringDuration
        ConsoleAware       = $true
        AutoTrigger        = $true
        Registered         = [DateTime]::UtcNow
    }

    $script:ConsoleAssistanceHooks[$ConsoleContext] = $descriptor

    if ($Global:CyberneticConsoleState) {
        try {
            Write-CopilotSessionLog -Action 'console_hook_registered' -Metadata @{
                context = $ConsoleContext
                trigger = $TriggerCommand
                agent   = $TetheredAgent
            }
        }
        catch {
            Write-Verbose "Console hook registration logged without session context: $ConsoleContext"
        }
    }

    Write-Verbose "Console-aware assistance hook registered: $ConsoleContext"
    return [PSCustomObject]$descriptor
}


# ==================== CONVENIENT ALIASES ====================

Set-Alias -Name 'qstats' -Value Get-SessionStats -Scope Global -Force
Set-Alias -Name 'qhist' -Value Get-SessionHistory -Scope Global -Force
Set-Alias -Name 'qevent' -Value Add-CyberneticEvent -Scope Global -Force
Set-Alias -Name 'qfeedback' -Value Write-CyberneticFeedback -Scope Global -Force
Set-Alias -Name 'qhealth' -Value Test-SessionHealth -Scope Global -Force

# ==================== EXPORTS ====================

Export-ModuleMember -Function @(
    'Get-CyberneticSession'
    'Add-CyberneticEvent'
    'Get-SessionStats'
    'Get-SessionHistory'
    'Write-CyberneticFeedback'
    'Test-SessionHealth'
) -Alias @('qstats', 'qhist', 'qevent', 'qfeedback', 'qstop', 'qhealth')
