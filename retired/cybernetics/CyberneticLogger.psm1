class CyberneticLogger {
    [string]$ProjectRoot
    [string]$GlobalRoot
    [string]$CurrentSequence

    CyberneticLogger([string]$projectRoot) {
        $this.ProjectRoot = $projectRoot
        $this.GlobalRoot = if ($env:COPILOT_GLOBAL_HOME) {
            Join-Path $env:COPILOT_GLOBAL_HOME 'cybernetic-interface\logs'
        } elseif ($env:COPILOT_CORE_PATH) {
            Join-Path $env:COPILOT_CORE_PATH 'logs'
        } else {
            Join-Path $projectRoot '.copilot\logs'
        }
        $this.EnsureLogDirectories()
    }

    [void]LogSession([string]$command, [string]$output) {
        # Session-level logging (your current memory orchestrator)
        $sessionLog = "$($this.ProjectRoot)\.copilot\logs\session\$(Get-Date -f yyyy-MM-dd).jsonl"
        $entry = @{
            timestamp = Get-Date -f "yyyy-MM-ddTHH:mm:ss.fffZ"
            type      = "session"
            command   = $command
            output    = $output.Substring(0, [Math]::Min(500, $output.Length))
        } | ConvertTo-Json -Compress

        Add-Content -Path $sessionLog -Value $entry
    }

    [void]LogSequenceStep([string]$sequenceName, [string]$step, [hashtable]$result) {
        # Instruction set execution logging
        $sequenceLog = "$($this.ProjectRoot)\.copilot\logs\sequences\$sequenceName\execution.jsonl"
        $entry = @{
            timestamp = Get-Date -f "yyyy-MM-ddTHH:mm:ss.fffZ"
            type      = "sequence_step"
            sequence  = $sequenceName
            step      = $step
            result    = $result
        } | ConvertTo-Json -Compress

        Add-Content -Path $sequenceLog -Value $entry
    }

    [void]LogProjectEvent([string]$event, [hashtable]$metadata) {
        # Cross-session project logging
        $projectLog = "$($this.ProjectRoot)\.copilot\logs\project\events.jsonl"
        $entry = @{
            timestamp = Get-Date -f "yyyy-MM-ddTHH:mm:ss.fffZ"
            type      = "project_event"
            event     = $event
            metadata  = $metadata
        } | ConvertTo-Json -Compress

        Add-Content -Path $projectLog -Value $entry

        # Also archive to global repository
        $this.ArchiveToGlobal($entry, "project_events")
    }

    [void]ArchiveToGlobal([string]$logEntry, [string]$category) {
        # Global cross-project logging
        $globalLog = "$($this.GlobalRoot)\$category\$(Get-Date -f yyyy-MM).jsonl"
        Add-Content -Path $globalLog -Value $logEntry
    }

    [void]EnsureLogDirectories() {
        @(
            "$($this.ProjectRoot)\.copilot\logs\session",
            "$($this.ProjectRoot)\.copilot\logs\sequences",
            "$($this.ProjectRoot)\.copilot\logs\project",
            $this.GlobalRoot
        ) | ForEach-Object {
            if (-not (Test-Path $_)) {
                New-Item -ItemType Directory -Path $_ -Force | Out-Null
            }
        }
    }
}


function Write-CopilotSessionLog {
    # Log events to session JSONL (alias: clog)
    [CmdletBinding()]
    [Alias('clog')]
    param(
        [Parameter(Mandatory, Position = 0)]
        [string]$Action,

        [Parameter(Position = 1)]
        [hashtable]$Metadata = @{},

        [string]$Command = "",
        [string]$Output = ""
    )

    if (-not $Global:CyberneticConsoleState) {
        Write-Warning "Cybernetic Console not initialized. Run Start-CyberneticConsole first."
        return
    }

    try {
        $payload = $Metadata.Clone()
        if ($Command) { $payload.command = $Command }
        if ($Output) { $payload.output = $Output.Substring(0, [Math]::Min(500, $Output.Length)) }

        $Global:CyberneticConsoleState.Session.RecordEvent($Action, $payload)
        Write-Verbose "Session event logged: $Action"
    }
    catch {
        Write-Warning "Session logging failed: $($_.Exception.Message)"
    }
}

function Write-CopilotSequenceLog {
    # Log multi-step sequence execution to memory
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Sequence,

        [Parameter(Mandatory)]
        [ValidateSet('started', 'in_progress', 'completed', 'failed')]
        [string]$Status,

        [hashtable]$Results = @{},
        [string]$Step = ""
    )

    if (-not $Global:CyberneticConsoleState) {
        Write-Verbose "Cybernetic Console not initialized, skipping sequence log"
        return
    }

    try {
        $metadata = @{
            sequence = $Sequence
            status = $Status
            results = $Results
        }

        if ($Step) {
            $metadata.step = $Step
        }

        $Global:CyberneticConsoleState.Memory.WriteSequenceEntry(
            $Global:CyberneticConsoleState.Session.SessionId,
            "Sequence: $Sequence - Status: $Status",
            $metadata
        )

        Write-Verbose "Sequence logged: $Sequence ($Status)"
    }
    catch {
        Write-Warning "Sequence logging failed: $($_.Exception.Message)"
    }
}
