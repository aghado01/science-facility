using namespace System
using namespace System.IO
using namespace System.Text
using namespace System.Security.Cryptography

#Requires -Version 7.2

Set-StrictMode -Version Latest

# Import prompt template (templates/ is a child of cybernetics/)
$promptTemplatePath = Join-Path $PSScriptRoot "templates\PromptContext.ps1"
if (Test-Path $promptTemplatePath) {
    . $promptTemplatePath
} else {
    function Get-PromptContextTemplate {
        return "param()
`$context = `$script:CyberneticPromptContext
if (-not `$context) {
    return '> '
}

`$workspaceName = `$context.WorkspaceName
`$sessionId = `$context.SessionId
`$template = `$context.Template

`$gitInfo = ''
try {
    if (Get-Command git -ErrorAction SilentlyContinue) {
        `$status = & git status --short --branch 2>`$null
        if (`$status) {
            `$lines = `$status -split [Environment]::NewLine
            `$gitInfo = `$lines[0]
        }
    }
}
catch {
    `$gitInfo = ''
}

`$promptText = [string]::Format(`$template, `$workspaceName, `$sessionId)
if (`$gitInfo) {
    `$promptText = "`$promptText (git: `$gitInfo)"
}
return `$promptText"
    }
}

# Import CyberneticLogger for session/sequence logging
$loggerPath = Join-Path $PSScriptRoot "CyberneticLogger.psm1"
if (-not (Test-Path $loggerPath)) {
    throw "CyberneticLogger.psm1 not found at: $loggerPath"
}
Import-Module $loggerPath -Force -ErrorAction Stop


class CyberneticConsole {
    [string]$WorkspaceRoot
    [string]$PromptTemplate
    [string]$TranscriptPath
    [scriptblock]$OriginalPrompt
    [bool]$IsCapturing

    CyberneticConsole([string]$workspaceRoot, [string]$transcriptPath) {
        $this.WorkspaceRoot = $workspaceRoot
        $this.TranscriptPath = $transcriptPath
        $this.PromptTemplate = '({0}) [{1}] > '
    }

    [void] InstallPrompt([string]$sessionId) {
        if ($null -eq $this.OriginalPrompt) {
            # Get the current prompt function directly as a scriptblock
            $promptFunction = Get-Content function:\prompt
            $this.OriginalPrompt = if ($promptFunction) {
                [ScriptBlock]::Create($promptFunction)
            } else {
                { "PS $($executionContext.SessionState.Path.CurrentLocation)$('>' * ($nestedPromptLevel + 1)) " }
            }
        }

        $workspaceName = Split-Path -Path $this.WorkspaceRoot -Leaf
        $template = $this.PromptTemplate

        $script:CyberneticPromptContext = @{
            Template      = $template
            WorkspaceName = $workspaceName
            SessionId     = $sessionId
        }

        # Load prompt template from external function
        $promptScriptText = Get-PromptContextTemplate
        Set-Item -Path function:\prompt -Value ([ScriptBlock]::Create($promptScriptText))
    }

    [void] RestorePrompt() {
        if ($null -ne $this.OriginalPrompt) {
            Set-Item -Path function:\prompt -Value $this.OriginalPrompt
        }
    }

    [void] StartCapture() {
        if ($this.IsCapturing) {
            return
        }
        try {
            if (-not (Test-Path -LiteralPath (Split-Path -Path $this.TranscriptPath -Parent))) {
                New-Item -ItemType Directory -Path (Split-Path -Path $this.TranscriptPath -Parent) -Force | Out-Null
            }
            Start-Transcript -Append -Path $this.TranscriptPath | Out-Null
            $this.IsCapturing = $true
        }
        catch {
            throw [InvalidOperationException]::new("Failed to start transcript capture at $($this.TranscriptPath): $($_.Exception.Message)")
        }
    }

    [void] StopCapture() {
        if (-not $this.IsCapturing) {
            return
        }
        try {
            Stop-Transcript | Out-Null
            $this.IsCapturing = $false
        }
        catch {
            # Ignore failures when stopping transcript
        }
    }
}

function Start-CyberneticConsole {
    # Initialize cybernetic console session with transcript and memory
    [CmdletBinding()]
    param(
        [Parameter(Position = 0)]
        [string]$WorkspaceRoot = (Get-Location).ProviderPath,

        [Parameter()]
        [string]$MemoryRoot = (Join-Path -Path (Get-Location).ProviderPath -ChildPath '.copilot\memory')
    )

    Write-Host "🤖 Initializing Cybernetic Console..." -ForegroundColor Cyan

    try {
        if (-not (Test-Path -LiteralPath $WorkspaceRoot)) {
            throw [ItemNotFoundException]::new("Workspace root not found at $WorkspaceRoot.")
        }

        $memoryRootFull = [Path]::GetFullPath($MemoryRoot)
        if (-not (Test-Path -LiteralPath $memoryRootFull)) {
            New-Item -ItemType Directory -Path $memoryRootFull -Force | Out-Null
        }

        $Global:CyberneticConsoleState = [Cybernetics]::new(
            ([Path]::GetFullPath($WorkspaceRoot)),
            $memoryRootFull
        )
        $Global:CyberneticConsoleState.Initialize()

        # Set environment variable for other modules to detect
        $env:CYBERNETIC_CONSOLE_ACTIVE = "true"
        $env:CYBERNETIC_SESSION_ID = $Global:CyberneticConsoleState.Session.SessionId

        Write-Host "✅ Cybernetic console ready. Session: $($Global:CyberneticConsoleState.Session.SessionId.Substring(0,8))" -ForegroundColor Green
    }
    catch {
        Write-Error "Failed to initialize cybernetic console: $($_.Exception.Message)"
        throw
    }
}

function Stop-CyberneticConsole {
    # Gracefully shutdown console, restore prompt, clear state
    [CmdletBinding()]
    param()

    if ($null -eq $Global:CyberneticConsoleState) {
        Write-Warning "No active Cybernetic Console session found."
        return
    }

    Write-Host "🛑 Shutting down Cybernetic Console..." -ForegroundColor Yellow

    try {
        $Global:CyberneticConsoleState.Shutdown()
        Remove-Variable -Name CyberneticConsoleState -Scope Global -Force
        $env:CYBERNETIC_CONSOLE_ACTIVE = $null
        $env:CYBERNETIC_SESSION_ID = $null

        Write-Host "✅ Cybernetic console shutdown complete." -ForegroundColor Green
    }
    catch {
        Write-Error "Error during shutdown: $($_.Exception.Message)"
    }
}


# Reporting

function Get-CyberneticStatus {
    # Get current session status, uptime, paths, and hook counts
    [CmdletBinding()]
    [OutputType([hashtable])]
    param()

    if ($null -eq $Global:CyberneticConsoleState) {
        return @{
            Active = $false
            Message = "No active Cybernetic Console session"
        }
    }

    $session = $Global:CyberneticConsoleState.Session
    $uptime = [DateTime]::UtcNow - $session.Started

    $status = @{
        Active            = $Global:CyberneticConsoleState.Initialized
        SessionId         = $session.SessionId
        SessionIdShort    = $session.SessionId.Substring(0, 8)
        WorkspaceRoot     = $session.WorkspaceRoot
        Started           = $session.Started
        Uptime            = $uptime
        UptimeFormatted   = "{0:hh\:mm\:ss}" -f $uptime
        TranscriptActive  = $Global:CyberneticConsoleState.Console.IsCapturing
        TranscriptPath    = $Global:CyberneticConsoleState.Console.TranscriptPath
        MemoryPaths       = @{
            Session  = $session.SessionDirectory
            Sequence = $session.SequenceDirectory
            Project  = $session.ProjectDirectory
            Global   = $session.GlobalDirectory
        }
        PendingFeedback   = $Global:CyberneticConsoleState.Feedback.Events.Count
        RegisteredHooks   = if ($Global:ConsoleContextHooks) { $Global:ConsoleContextHooks.Count } else { 0 }
    }

    return $status
}

function Get-CyberneticCopilotRoot {
    [CmdletBinding()]
    [OutputType([string])]
    param()

    if (Get-Command Find-CopilotRoot -ErrorAction SilentlyContinue) {
        return Find-CopilotRoot
    }

    $currentPath = (Get-Location).ProviderPath
    while (-not [string]::IsNullOrEmpty($currentPath)) {
        $candidate = Join-Path $currentPath '.copilot'
        if (Test-Path $candidate) {
            return $candidate
        }

        $parentPath = Split-Path $currentPath -Parent
        if ([string]::IsNullOrEmpty($parentPath) -or $parentPath -eq $currentPath) {
            break
        }

        $currentPath = $parentPath
    }

    return $null
}

function Get-CyberneticDumpFiles {
    [CmdletBinding()]
    [OutputType([string[]])]
    param(
        [Parameter()]
        [datetime]$Date = (Get-Date),

        [Parameter()]
        [string]$CopilotRoot = (Get-CyberneticCopilotRoot)
    )

    $dateText = $Date.ToString('yyyy-MM-dd')
    $candidateFiles = New-Object System.Collections.Generic.List[string]

    if ($env:COPILOT_GLOBAL_HOME) {
        $candidateFiles.Add((Join-Path $env:COPILOT_GLOBAL_HOME "dumps\$dateText.jsonl"))
    }

    if ($CopilotRoot) {
        $candidateFiles.Add((Join-Path $CopilotRoot "dumps\$dateText.jsonl"))
    }

    $artifactDirs = @()
    if ($CopilotRoot) {
        $artifactDirs += Join-Path $CopilotRoot 'console-artifacts'
        $artifactDirs += Join-Path (Split-Path $CopilotRoot -Parent) '.copilot-sup\console-artifacts'
    }
    if ($env:COPILOT_CORE_PATH) {
        $artifactDirs += Join-Path $env:COPILOT_CORE_PATH 'console-artifacts'
    }

    foreach ($artifactDir in ($artifactDirs | Where-Object { $_ } | Select-Object -Unique)) {
        if (-not (Test-Path $artifactDir)) {
            continue
        }

        $candidateFiles.AddRange(@(
            Get-ChildItem -Path $artifactDir -Filter "${dateText}*_dumps.jsonl" -ErrorAction SilentlyContinue |
                Select-Object -ExpandProperty FullName
        ))

        $dumpsSubdir = Join-Path $artifactDir 'dumps'
        if (Test-Path $dumpsSubdir) {
            $candidateFiles.AddRange(@(
                Get-ChildItem -Path $dumpsSubdir -Filter "${dateText}*.jsonl" -ErrorAction SilentlyContinue |
                    Select-Object -ExpandProperty FullName
            ))
        }
    }

    return @($candidateFiles | Where-Object { $_ } | Select-Object -Unique)
}

function Get-CyberneticDumpPath {
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter()]
        [datetime]$Date = (Get-Date),

        [Parameter()]
        [string]$CopilotRoot = (Get-CyberneticCopilotRoot)
    )

    $dateText = $Date.ToString('yyyy-MM-dd')

    if ($env:COPILOT_GLOBAL_HOME) {
        return Join-Path $env:COPILOT_GLOBAL_HOME "dumps\$dateText.jsonl"
    }

    if ($CopilotRoot) {
        return Join-Path $CopilotRoot "dumps\$dateText.jsonl"
    }

    throw 'Cannot determine console dump path: COPILOT_GLOBAL_HOME not set and no .copilot root found'
}

function Get-CyberneticDumpInfo {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter()]
        [string]$DumpPath,

        [Parameter()]
        [datetime]$Date = (Get-Date),

        [Parameter()]
        [string]$CopilotRoot = (Get-CyberneticCopilotRoot)
    )

    $resolvedDumpPath = if ($DumpPath) {
        [Path]::GetFullPath($DumpPath)
    } else {
        Get-CyberneticDumpPath -Date $Date -CopilotRoot $CopilotRoot
    }

    $alternatePaths = Get-CyberneticDumpFiles -Date $Date -CopilotRoot $CopilotRoot |
        Where-Object { $_ -ne $resolvedDumpPath }
    $exists = Test-Path $resolvedDumpPath
    $size = if ($exists) { (Get-Item $resolvedDumpPath).Length } else { $null }

    return [PSCustomObject]@{
        DumpPath = $resolvedDumpPath
        Exists = $exists
        Size = $size
        Date = $Date.ToString('yyyy-MM-dd')
        AlternatePaths = @($alternatePaths)
    }
}

function Read-CyberneticConsoleDump {
    [CmdletBinding()]
    [OutputType([object[]])]
    param(
        [Parameter()]
        [string]$DumpPath,

        [Parameter()]
        [int]$Skip = 0,

        [Parameter()]
        [int]$Take = 100,

        [Parameter()]
        [ValidateSet('cmd', 'out')]
        [string]$Type,

        [Parameter()]
        [string]$SessionId,

        [Parameter()]
        [int]$Seq
    )

    $resolvedDumpPath = if ($DumpPath) {
        [Path]::GetFullPath($DumpPath)
    } else {
        Get-CyberneticDumpPath
    }

    if (-not (Test-Path $resolvedDumpPath)) {
        return @()
    }

    $records = foreach ($line in Get-Content -LiteralPath $resolvedDumpPath -ErrorAction SilentlyContinue) {
        if ([string]::IsNullOrWhiteSpace($line)) {
            continue
        }

        try {
            $line | ConvertFrom-Json -ErrorAction Stop
        }
        catch {
            Write-Verbose "Skipping invalid dump record in $resolvedDumpPath"
        }
    }

    $records = @($records)

    if ($Type) {
        $records = @($records | Where-Object { $_.type -eq $Type })
    }
    if ($SessionId) {
        $records = @($records | Where-Object { $_.session -eq $SessionId })
    }
    if ($PSBoundParameters.ContainsKey('Seq')) {
        $records = @($records | Where-Object { $_.seq -eq $Seq })
    }
    if ($Skip -gt 0) {
        $records = @($records | Select-Object -Skip $Skip)
    }

    $takeCount = if ($Take -gt 0) { $Take } else { 100 }
    return @($records | Select-Object -First $takeCount)
}

function Get-CyberneticRecentConsoleRecords {
    [CmdletBinding()]
    [OutputType([object[]])]
    param(
        [Parameter()]
        [int]$Count = 10,

        [Parameter()]
        [string]$DumpPath
    )

    $records = Read-CyberneticConsoleDump -DumpPath $DumpPath -Take 1000
    if ($Count -le 0) {
        return @()
    }

    return @($records | Select-Object -Last $Count)
}

function Get-CyberneticLastCommand {
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter()]
        [string]$DumpPath
    )

    $records = Get-CyberneticRecentConsoleRecords -Count 50 -DumpPath $DumpPath
    $cmdRecords = @($records | Where-Object { $_.type -eq 'cmd' -and $_.command })
    if ($cmdRecords.Count -eq 0) {
        return $null
    }

    $lastCmd = $cmdRecords[-1]
    $outRecord = $records |
        Where-Object { $_.type -eq 'out' -and $_.seq -eq $lastCmd.seq -and $_.session -eq $lastCmd.session } |
        Select-Object -First 1

    if (-not $outRecord) {
        return $null
    }

    return [PSCustomObject]@{
        cmd = $lastCmd
        out = $outRecord
    }
}

function Get-CyberneticErrorCommands {
    [CmdletBinding()]
    [OutputType([object[]])]
    param(
        [Parameter()]
        [int]$Limit = 10,

        [Parameter()]
        [string]$DumpPath
    )

    $records = Read-CyberneticConsoleDump -DumpPath $DumpPath -Type 'cmd' -Take 500
    $errorRecords = @($records | Where-Object {
        $null -ne $_.exit_code -and [int]$_.exit_code -ne 0
    })

    if ($Limit -le 0) {
        return @()
    }

    return @($errorRecords | Select-Object -Last $Limit)
}

function Get-CopilotContext {
    # Retrieve .copilot context (injections, memory, dumps) for daemon consumption
    [CmdletBinding()]
    [OutputType([PSCustomObject])]
    param(
        [Parameter()]
        [bool]$IncludeMemory = $true,

        [Parameter()]
        [bool]$IncludeDumps = $true,

        [Parameter()]
        [int]$MaxMemoryEntries = 50,

        [Parameter()]
        [int]$MaxDumpEntries = 20
    )

    $copilotRoot = Get-CyberneticCopilotRoot

    if (-not $copilotRoot) {
        Write-Warning "No .copilot context found in workspace hierarchy"
        return $null
    }

    $context = @{
        Root = $copilotRoot
        Injections = @{}
        Memory = @()
        RecentDumps = @()
        TokenEstimate = 0
    }

    # Load injections (conventions, development, imperatives)
    foreach ($file in @('conventions.md', 'development.md', 'imperatives.md', 'instructions.md')) {
        $path = Join-Path $copilotRoot $file
        if (Test-Path $path) {
            $content = Get-Content $path -Raw
            # Compress whitespace for token efficiency
            $minified = if (Get-Command Compress-WhitespaceRuns -ErrorAction SilentlyContinue) {
                Compress-WhitespaceRuns -Text $content
            } else {
                $content -replace '\s+', ' '  # Basic compression fallback
            }
            $context.Injections[$file] = $minified
            $context.TokenEstimate += [Math]::Ceiling($minified.Length / 4)  # Rough token estimate
        }
    }

    # Load memory (most recent N entries) if requested
    if ($IncludeMemory) {
        $memoryPath = Join-Path $copilotRoot "memory"
        if (Test-Path $memoryPath) {
            # Try to load from memory subsystem if available
            $memoryFiles = Get-ChildItem -Path $memoryPath -Filter "*.jsonl" -ErrorAction SilentlyContinue |
                Sort-Object LastWriteTime -Descending |
                Select-Object -First 3

            foreach ($memFile in $memoryFiles) {
                $entries = Get-Content $memFile.FullName -ErrorAction SilentlyContinue |
                    Select-Object -Last $MaxMemoryEntries |
                    ForEach-Object { $_ | ConvertFrom-Json }

                if ($entries) {
                    $context.Memory += $entries
                    $context.TokenEstimate += [Math]::Ceiling(($entries | ConvertTo-Json -Compress).Length / 4)
                }
            }
        }
    }

    # Load recent dumps (console artifacts) if requested
    if ($IncludeDumps) {
        $dumpFiles = Get-CyberneticDumpFiles -CopilotRoot $copilotRoot |
            Where-Object { Test-Path $_ } |
            Select-Object -First 3

        foreach ($dumpFile in $dumpFiles) {
            $entries = Read-CyberneticConsoleDump -DumpPath $dumpFile -Take $MaxDumpEntries

            if ($entries) {
                $context.RecentDumps += $entries
                $context.TokenEstimate += [Math]::Ceiling(($entries | ConvertTo-Json -Compress).Length / 4)
            }
        }
    }

    return [PSCustomObject]$context
}

function Show-CopilotSequence {
    # Display session event sequence (alias: cseq)
    [CmdletBinding()]
    [Alias('cseq')]
    param(
        [int]$Last = 0,
        [string]$EventType = ""
    )

    if (-not $Global:CyberneticConsoleState) {
        Write-Warning "Cybernetic Console not initialized. No session log available."
        return
    }

    try {
        $logPath = $Global:CyberneticConsoleState.Session.SessionLogPath

        if (-not (Test-Path $logPath)) {
            Write-Host "No session events logged yet." -ForegroundColor Yellow
            return
        }

        $events = Get-Content $logPath | ForEach-Object {
            $_ | ConvertFrom-Json
        }

        if ($EventType) {
            $events = $events | Where-Object { $_.event -eq $EventType }
        }

        if ($Last -gt 0) {
            $events = $events | Select-Object -Last $Last
        }

        $events | Format-Table -Property @(
            @{ Label = 'Time'; Expression = { ([DateTime]$_.recorded).ToLocalTime().ToString('HH:mm:ss') } }
            @{ Label = 'Event'; Expression = { $_.event } }
            @{ Label = 'Details'; Expression = {
                $payload = $_.payload
                if ($payload.command) { $payload.command }
                elseif ($payload.Workspace) { "Workspace: $($payload.Workspace)" }
                else { ($payload | ConvertTo-Json -Compress).Substring(0, [Math]::Min(60, ($payload | ConvertTo-Json -Compress).Length)) }
            } }
        ) -AutoSize

        Write-Host "`n📊 Total Events: $($events.Count)" -ForegroundColor Cyan
    }
    catch {
        Write-Error "Failed to read session log: $($_.Exception.Message)"
    }
}

function Show-CopilotInstructions {
    # Show instruction loading status (alias: cinst)
    [CmdletBinding()]
    [Alias('cinst')]
    param()

    Write-Host "`n📄 Copilot Instructions Status" -ForegroundColor Cyan
    Write-Host ("=" * 50) -ForegroundColor DarkGray

    # Check global instructions
    Write-Host "`nGlobal Instructions:" -ForegroundColor White
    if ($env:COPILOT_INSTRUCTIONS_LOADED -eq "true") {
        Write-Host "  Status: ✅ Loaded" -ForegroundColor Green

        $globalPath = if ($env:COPILOT_GLOBAL_INSTRUCTIONS_PATH) {
            $env:COPILOT_GLOBAL_INSTRUCTIONS_PATH
        } elseif ($env:COPILOT_GLOBAL_HOME) {
            Join-Path $env:COPILOT_GLOBAL_HOME 'instructions'
        } else {
            Join-Path $env:PORTABLE_ROOT '.copilot\instructions'
        }
        if (Test-Path $globalPath) {
            $files = Get-ChildItem "$globalPath/*.md" -ErrorAction SilentlyContinue
            foreach ($file in $files) {
                $charCount = (Get-Content $file.FullName -Raw).Length
                Write-Host "  - $($file.Name) ($charCount chars)" -ForegroundColor Gray
            }
        }
    }
    else {
        Write-Host "  Status: ❌ Not Loaded" -ForegroundColor Red
    }

    # Check workspace instructions
    Write-Host "`nWorkspace Instructions:" -ForegroundColor White
    $workspacePaths = @(
        ".copilot/instructions.md"
        ".github/copilot-instructions.md"
    )

    $foundWorkspace = $false
    foreach ($relPath in $workspacePaths) {
        $fullPath = Join-Path $PWD $relPath
        if (Test-Path $fullPath) {
            $charCount = (Get-Content $fullPath -Raw).Length
            Write-Host "  - $relPath ($charCount chars)" -ForegroundColor Green
            $foundWorkspace = $true
        }
    }

    if (-not $foundWorkspace) {
        Write-Host "  Status: No workspace instructions found" -ForegroundColor Yellow
    }

    # Check if cybernetic console is tracking instructions
    if ($Global:CyberneticConsoleState) {
        Write-Host "`nCybernetic Console:" -ForegroundColor White
        Write-Host "  Workspace: $($Global:CyberneticConsoleState.WorkspaceRoot)" -ForegroundColor Gray
        Write-Host "  Session:   $($Global:CyberneticConsoleState.Session.SessionId)" -ForegroundColor Gray
    }

    Write-Host ""
}



# Console Ergonomics and Safety

function Test-CommandForErrors {
    # Scan output for error indicators, log findings
    [CmdletBinding()]
    [OutputType([bool])]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [object]$Output
    )

    $outputText = if ($Output -is [array]) {
        $Output -join "`n"
    } else {
        $Output.ToString()
    }

    $errorPatterns = @(
        "ERROR"
        "FAILED"
        "EXCEPTION"
        "FATAL"
        "CRITICAL"
        "(?<!not )(?<!no )error(?!-free)"  # regex for "error" not preceded by "not"/"no" and not followed by "-free"
    )

    $foundErrors = @()
    foreach ($pattern in $errorPatterns) {
        if ($outputText -match $pattern) {
            $foundErrors += $pattern
        }
    }

    if ($foundErrors.Count -gt 0) {
        Write-Host "⚠️  Errors detected in command output" -ForegroundColor Red

        if ($Global:CyberneticConsoleState) {
            try {
                $Global:CyberneticConsoleState.Feedback.Push(
                    'command_errors',
                    'Error patterns detected in command output',
                    @{
                        patterns      = $foundErrors
                        output_length = $outputText.Length
                        timestamp     = Get-Date
                    }
                )
            }
            catch {
                Write-Verbose "Error feedback recording failed: $($_.Exception.Message)"
            }
        }
    }

    return ($foundErrors.Count -gt 0)
}

function Invoke-CapturedCommand {
    # Execute command with full capture, error analysis, and optional persistence
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, Position = 0)]
        [string]$Command,

        [Parameter(Position = 1)]
        [object[]]$ArgumentList = @(),

        [Parameter()]
        [ValidateSet('development', 'testing', 'deployment', 'debugging')]
        [string]$SessionContext = 'development',

        [Parameter()]
        [switch]$EnableCopilotVisibility,

        [Parameter()]
        [switch]$EnableMemoryIntegration,

        [Parameter()]
        [switch]$SkipErrorAnalysis
    )

    Write-Host "⚡ Capturing command: $Command" -ForegroundColor Cyan

    # Execute command with error handling
    $startTime = Get-Date
    $invocation = [scriptblock]::Create($Command)
    $output = @()
    $errorRecord = $null

    try {
        $output = & $invocation @ArgumentList 2>&1
    }
    catch {
        $errorRecord = $_
        $output = @($_.Exception.Message)
    }

    $duration = (Get-Date) - $startTime

    # Convert output to text for analysis
    $outputText = if ($output -is [System.Array]) {
        $output -join [Environment]::NewLine
    } else {
        [string]$output
    }

    # Error analysis (automatic unless skipped)
    $hasErrors = if (-not $SkipErrorAnalysis) {
        Test-CommandForErrors -Output $outputText
    } else {
        $false
    }

    # Session logging (automatic if console active)
    if ($Global:CyberneticConsoleState) {
        try {
            $metadata = @{
                has_errors      = $hasErrors
                output_lines    = @($output).Count
                session_context = $SessionContext
                duration_ms     = $duration.TotalMilliseconds
            }
            Write-CopilotSessionLog -Action 'command_executed' -Command ($Command.Trim()) -Output $outputText -Metadata $metadata
        }
        catch {
            Write-Verbose 'Failed to log command execution in session log.'
        }
    }

    # File-based Copilot visibility (opt-in)
    if ($EnableCopilotVisibility) {
        $workspaceRoot = if ($Global:CyberneticConsoleState) {
            $Global:CyberneticConsoleState.WorkspaceRoot
        } else {
            (Get-Location).ProviderPath
        }

        $contextDir = Join-Path $workspaceRoot ".copilot\context"
        if (-not (Test-Path $contextDir)) {
            New-Item -Path $contextDir -ItemType Directory -Force | Out-Null
        }

        $contextFile = Join-Path $contextDir "recent-output.txt"
        $output | Out-File $contextFile -Encoding UTF8

        $contextSummary = @{
            timestamp       = Get-Date -Format "yyyy-MM-ddTHH:mm:ss"
            command         = $Command
            output          = $outputText
            session_context = $SessionContext
            duration_ms     = $duration.TotalMilliseconds
            has_errors      = $hasErrors
            workspace       = $workspaceRoot
        } | ConvertTo-Json -Depth 3

        $summaryFile = Join-Path $contextDir "command-context.json"
        $contextSummary | Out-File $summaryFile -Encoding UTF8

        Write-Verbose "Context written to: $contextFile"
    }

    # Memory integration (opt-in)
    if ($EnableMemoryIntegration -and $Global:CyberneticConsoleState) {
        try {
            $Global:CyberneticConsoleState.Memory.WriteSequenceEntry(
                $Global:CyberneticConsoleState.Session.SessionId,
                "Command: $Command",
                @{
                    output          = $outputText
                    session_context = $SessionContext
                    duration_ms     = $duration.TotalMilliseconds
                    has_errors      = $hasErrors
                }
            )
        }
        catch {
            Write-Verbose "Memory integration failed: $($_.Exception.Message)"
        }
    }

    # Re-throw original error if caught
    if ($errorRecord) {
        throw $errorRecord
    }

    return $output
}

# Set up aliases
Set-Alias -Name 'clog' -Value Write-CopilotSessionLog -Scope Global -Force
Set-Alias -Name 'cseq' -Value Show-CopilotSequence -Scope Global -Force
Set-Alias -Name 'cws' -Value Get-CopilotWorkspaceContext -Scope Global -Force
Set-Alias -Name 'cinst' -Value Show-CopilotInstructions -Scope Global -Force

# ==================== EXPORTS ====================

Export-ModuleMember -Function @(
    # Core lifecycle
    'Start-CyberneticConsole'
    'Stop-CyberneticConsole'

    # Session logging - now owned by CyberneticLogger
    # 'Write-CopilotSessionLog'
    # 'Write-CopilotSequenceLog'

    # Reporting Context and status
    'Get-CyberneticStatus'
    'Get-CopilotContext'
    'Get-CyberneticDumpPath'
    'Get-CyberneticDumpInfo'
    'Read-CyberneticConsoleDump'
    'Get-CyberneticRecentConsoleRecords'
    'Get-CyberneticLastCommand'
    'Get-CyberneticErrorCommands'

    # Copilot contextual Priming / Refreshing
    'Show-CopilotSequence'
    'Show-CopilotInstructions'

    # Command capture and analysis
    'Invoke-CapturedCommand'
    'Test-CommandForErrors'
) -Alias @('clog', 'cseq', 'cws', 'cinst')

# Export alias for command capture convenience
Set-Alias -Name 'capture' -Value 'Invoke-CapturedCommand' -Scope Global -Force
Export-ModuleMember -Alias 'capture'
