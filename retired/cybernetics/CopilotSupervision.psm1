# MetacognitiveOversight.psm1
# Extracted patterns from CopilotSupervisor.ps1
# Production-ready metacognitive guidance and circular behavior detection

<#
.SYNOPSIS
Provides metacognitive oversight for Copilot agent operations with circular behavior detection.

.DESCRIPTION
Implements pattern detection, adherence checking, and quality metrics to prevent:
- Circular code generation (repeating similar solutions)
- Repetitive file modifications (thrashing)
- Task drift (objective deviation)
- Context loss (forgetting goals)
- Infinite loop behavior (action sequence cycling)

Based on supervision orchestrator patterns with simplified production implementation.
#>

#region Configuration
$script:SupervisionConfig = @{
    CircularThreshold = 3                    # Repetitions before triggering alert
    MonitoringWindowMinutes = 30             # Sliding window for pattern detection
    HyperactivityThreshold = 20              # File changes in 10min = thrashing
    InactivityThresholdMinutes = 15          # No activity = potential stuck state
    SimilarityThreshold = 0.8                # Code similarity score for circular detection
}

$script:SupervisionTriggers = @{
    circular_code_generation = @{
        threshold = 3
        detection = "code_similarity_analysis"
        severity = "critical"
        action = "halt_and_redirect"
    }
    repetitive_file_modifications = @{
        threshold = 4
        detection = "file_change_pattern"
        severity = "warning"
        action = "diplomatic_redirection"
    }
    task_drift_detection = @{
        threshold = 2
        detection = "objective_deviation_analysis"
        severity = "moderate"
        action = "goal_realignment"
    }
    context_loss_indicators = @{
        threshold = 1
        detection = "memory_continuity_check"
        severity = "critical"
        action = "context_reconstruction"
    }
    infinite_loop_behavior = @{
        threshold = 2
        detection = "action_sequence_analysis"
        severity = "critical"
        action = "emergency_halt"
    }
}

# Session tracking
$script:SessionHistory = @{
    SessionStart = Get-Date
    Operations = @()
    FileModifications = @()
    CodeGenerations = @()
    SupervisionEvents = @()
}
#endregion

#region Core Functions

function Initialize-MetacognitiveOversight {
    <#
    .SYNOPSIS
    Initializes metacognitive oversight system for current session.

    .DESCRIPTION
    Sets up pattern monitoring, file change tracking, and supervision triggers.
    Call at session start to enable circular behavior detection.
    #>
    [CmdletBinding()]
    param()

    $script:SessionHistory.SessionStart = Get-Date
    $script:SessionHistory.Operations = @()
    $script:SessionHistory.FileModifications = @()
    $script:SessionHistory.CodeGenerations = @()
    $script:SessionHistory.SupervisionEvents = @()

    Write-Host "🎯 Metacognitive Oversight Initialized" -ForegroundColor Green
    Write-Host "👁️  Pattern monitoring: Active" -ForegroundColor Cyan
    Write-Host "🚨 Circuit breakers: Armed" -ForegroundColor Yellow
}

function Register-FileModification {
    <#
    .SYNOPSIS
    Records a file modification event for pattern analysis.

    .PARAMETER FilePath
    Path to the modified file.

    .PARAMETER ChangeType
    Type of change (Modified, Created, Deleted).
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$FilePath,

        [Parameter(Mandatory)]
        [ValidateSet('Modified', 'Created', 'Deleted')]
        [string]$ChangeType
    )

    # Skip monitoring files
    if ($FilePath -match "(supervision|monitor|log)" -or $FilePath -match "\.(log|tmp)$") {
        return
    }

    $record = @{
        FilePath = $FilePath
        ChangeType = $ChangeType
        Timestamp = Get-Date
        ContentHash = Get-FileContentHashSafe $FilePath
    }

    $script:SessionHistory.FileModifications += $record

    # Check for circular patterns
    Test-CircularBehavior -BehaviorType 'file_modification' -CurrentAction $record
}

function Test-CircularBehavior {
    <#
    .SYNOPSIS
    Analyzes recent actions for circular patterns.

    .PARAMETER BehaviorType
    Type of behavior to analyze (file_modification, code_generation, task_execution).

    .PARAMETER CurrentAction
    The current action being analyzed.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [ValidateSet('file_modification', 'code_generation', 'task_execution')]
        [string]$BehaviorType,

        [Parameter(Mandatory)]
        [hashtable]$CurrentAction
    )

    $recentActions = Get-RecentActions -BehaviorType $BehaviorType -WindowMinutes $script:SupervisionConfig.MonitoringWindowMinutes

    switch ($BehaviorType) {
        'file_modification' {
            Test-RepetitiveFileChanges -RecentActions $recentActions -CurrentAction $CurrentAction
        }
        'code_generation' {
            Test-CircularCodeGeneration -RecentActions $recentActions -CurrentAction $CurrentAction
        }
        'task_execution' {
            Test-TaskDrift -RecentActions $recentActions -CurrentAction $CurrentAction
        }
    }
}

function Test-RepetitiveFileChanges {
    <#
    .SYNOPSIS
    Detects repetitive modifications to the same file (thrashing indicator).
    #>
    [CmdletBinding()]
    param(
        [array]$RecentActions,
        [hashtable]$CurrentAction
    )

    $sameFileChanges = $RecentActions | Where-Object { $_.FilePath -eq $CurrentAction.FilePath }

    if ($sameFileChanges.Count -ge $script:SupervisionTriggers.repetitive_file_modifications.threshold) {
        $contentHashes = $sameFileChanges | Select-Object -ExpandProperty ContentHash
        $uniqueHashes = $contentHashes | Select-Object -Unique

        if ($uniqueHashes.Count -le 2) {
            # Circular behavior: same content being changed back and forth
            Invoke-SupervisionAlert -TriggerType 'repetitive_file_modifications' -Context @{
                FilePath = $CurrentAction.FilePath
                ChangeCount = $sameFileChanges.Count
                ContentHashes = $contentHashes
                Pattern = "circular_file_thrashing"
            }
        }
    }
}

function Test-CircularCodeGeneration {
    <#
    .SYNOPSIS
    Detects circular code generation patterns (similar solutions repeatedly generated).
    #>
    [CmdletBinding()]
    param(
        [array]$RecentActions,
        [hashtable]$CurrentAction
    )

    $codeGenerations = $RecentActions | Where-Object { $_.Type -eq 'code_generation' }

    if ($codeGenerations.Count -ge $script:SupervisionTriggers.circular_code_generation.threshold) {
        $similarities = Get-CodeSimilarities -CodeGenerations $codeGenerations

        if ($similarities.MaxSimilarity -gt $script:SupervisionConfig.SimilarityThreshold) {
            Invoke-SupervisionAlert -TriggerType 'circular_code_generation' -Context @{
                SimilarityScore = $similarities.MaxSimilarity
                GenerationCount = $codeGenerations.Count
                Pattern = $similarities.Pattern
            }
        }
    }
}

function Invoke-SupervisionAlert {
    <#
    .SYNOPSIS
    Triggers a supervision alert with recommended intervention.

    .PARAMETER TriggerType
    Type of supervision trigger.

    .PARAMETER Context
    Context information about the detected pattern.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$TriggerType,

        [Parameter(Mandatory)]
        [hashtable]$Context
    )

    $trigger = $script:SupervisionTriggers[$TriggerType]

    Write-Host "`n⚠️  SUPERVISION ALERT: $TriggerType" -ForegroundColor Red
    Write-Host "📊 Detection: $($trigger.detection)" -ForegroundColor Yellow
    Write-Host "🔴 Severity: $($trigger.severity)" -ForegroundColor Magenta
    Write-Host "🔧 Recommended: $($trigger.action)" -ForegroundColor Cyan

    # Log event
    $event = @{
        Timestamp = Get-Date
        TriggerType = $TriggerType
        Severity = $trigger.severity
        Action = $trigger.action
        Context = $Context
    }

    $script:SessionHistory.SupervisionEvents += $event

    # Return alert details for caller to act on
    return $event
}

function Get-RecentActions {
    <#
    .SYNOPSIS
    Retrieves recent actions within specified time window.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$BehaviorType,

        [Parameter(Mandatory)]
        [int]$WindowMinutes
    )

    $cutoffTime = (Get-Date).AddMinutes(-$WindowMinutes)

    switch ($BehaviorType) {
        'file_modification' {
            return $script:SessionHistory.FileModifications | Where-Object { $_.Timestamp -gt $cutoffTime }
        }
        'code_generation' {
            return $script:SessionHistory.CodeGenerations | Where-Object { $_.Timestamp -gt $cutoffTime }
        }
        default {
            return @()
        }
    }
}


function Get-CodeSimilarities {
    <#
    .SYNOPSIS
    Calculates code similarity metrics for circular detection.
    #>
    [CmdletBinding()]
    param([array]$CodeGenerations)

    if ($CodeGenerations.Count -lt 2) {
        return @{ MaxSimilarity = 0; Pattern = "insufficient_data" }
    }

    # Simplified: high similarity if same file modified repeatedly
    $fileTargets = $CodeGenerations | Group-Object -Property FilePath
    $maxRepeats = ($fileTargets | Measure-Object -Property Count -Maximum).Maximum

    $similarity = [Math]::Min(0.9, $maxRepeats / 10.0)

    return @{
        MaxSimilarity = $similarity
        Pattern = "repetitive_file_targeting"
        Details = $fileTargets
    }
}

function Get-SupervisionReport {
    <#
    .SYNOPSIS
    Generates supervision report for current session.

    .DESCRIPTION
    Returns summary of detected patterns, alerts triggered, and session health.
    #>
    [CmdletBinding()]
    param()

    $sessionDuration = (Get-Date) - $script:SessionHistory.SessionStart

    return @{
        SessionDuration = $sessionDuration
        TotalFileModifications = $script:SessionHistory.FileModifications.Count
        TotalCodeGenerations = $script:SessionHistory.CodeGenerations.Count
        SupervisionAlerts = $script:SessionHistory.SupervisionEvents.Count
        AlertsByType = $script:SessionHistory.SupervisionEvents | Group-Object -Property TriggerType
        SessionHealth = Get-SessionHealthStatus
    }
}

function Get-SessionHealthStatus {
    <#
    .SYNOPSIS
    Assesses overall session health.
    #>
    [CmdletBinding()]
    param()

    $alertCount = $script:SessionHistory.SupervisionEvents.Count
    $criticalAlerts = $script:SessionHistory.SupervisionEvents | Where-Object { $_.Severity -eq 'critical' }

    if ($criticalAlerts.Count -gt 0) {
        return 'Critical - Immediate intervention required'
    } elseif ($alertCount -gt 5) {
        return 'Warning - Multiple patterns detected'
    } elseif ($alertCount -gt 0) {
        return 'Caution - Monitoring active'
    } else {
        return 'Healthy - No patterns detected'
    }
}

#endregion

#region Export
Export-ModuleMember -Function @(
    'Initialize-MetacognitiveOversight',
    'Register-FileModification',
    'Test-CircularBehavior',
    'Invoke-SupervisionAlert',
    'Get-SupervisionReport'
)
#endregion

# Auto-initialize on import
# Initialize-MetacognitiveOversight
