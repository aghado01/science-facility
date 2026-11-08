using namespace System
using namespace System.IO
using namespace System.Text

#Requires -Version 7.5

<#
.SYNOPSIS
    Sensory preprocessing layer: transforms raw inputs into token-efficient observations

.DESCRIPTION
    The supperception module provides preprocessing for Copilot observations.
    Raw environment data (console, files, git, tests) flows through this layer for:
    - Compression
    - Structuring
    - Content hashing
    - Token estimation

.NOTES
    Version: 2.0.0
    Location: ps.core.bootstrap/cybernetics/CopilotObservation.psm1
    Dependencies: ps.core.math.hash.psm1 (mathdig)
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseApprovedVerbs', '')]
param()

#region Dependencies
# Import mathdig hashing primitives (provides Get-ContentHash, Get-PathHash)
# Resolve from PowerShellCore repo root relative to ps.core.bootstrap/cybernetics/
$script:RepoRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
$script:MathdigHashPath = Join-Path $script:RepoRoot 'ps.core.mathdig\src\ps.core.math.hash.psm1'
if (-not (Test-Path $script:MathdigHashPath)) {
    throw "mathdig hashing module not found at: $script:MathdigHashPath — cannot load CopilotObservation without it"
}
Import-Module $script:MathdigHashPath -Force -ErrorAction Stop
#endregion

#region Text Utilities

function Compress-WhitespaceRuns {
    <#
    .SYNOPSIS
        Collapse consecutive whitespace into single spaces (token compression)
    #>
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter(Mandatory)]
        [string]$Text
    )

    if ([string]::IsNullOrEmpty($Text)) { return '' }
    return [regex]::Replace($Text, '\s+', ' ').Trim()
}

#endregion

#region Observation Schema

# Canonical observation object type
Add-Type -TypeDefinition @"
using System;
public class CopilotObservation
{
    public string Type { get; set; }           // console | file | git | test | error
    public DateTime Timestamp { get; set; }
    public string Hash { get; set; }           // 8-char rolling hash
    public string Summary { get; set; }        // Compressed, structured text
    public object Metadata { get; set; }       // Context dictionary
    public int TokenEstimate { get; set; }     // Estimated tokens
}
"@

#endregion

#region Console Observations

function New-ConsoleObservation {
    <#
    .SYNOPSIS
        Preprocess console command/output into observation

    .PARAMETER Command
        The command that was executed

    .PARAMETER Output
        Raw console output

    .PARAMETER ExitCode
        Command exit code

    .PARAMETER Duration
        Execution duration in milliseconds
    #>
    [CmdletBinding()]
    [OutputType([CopilotObservation])]
    param(
        [Parameter(Mandatory)]
        [string]$Command,

        [Parameter(Mandatory)]
        [string]$Output,

        [Parameter()]
        [int]$ExitCode = 0,

        [Parameter()]
        [int]$Duration = 0
    )

    # Compress output
    $compressedOutput = Compress-WhitespaceRuns -Text $Output

    # Truncate if still too long (keep first/last N chars)
    $maxLength = 1000
    if ($compressedOutput.Length -gt $maxLength) {
        $head = $compressedOutput.Substring(0, $maxLength / 2)
        $tail = $compressedOutput.Substring($compressedOutput.Length - ($maxLength / 2))
        $compressedOutput = "$head`n[... truncated ...]`n$tail"
    }

    # Generate hash (8-char truncated SHA256 via mathdig)
    $hash = (Get-ContentHash -Content "$Command|$compressedOutput").Substring(0, 8)

    # Structure summary
    $summary = if ($ExitCode -eq 0) {
        "✓ $Command → ${compressedOutput}"
    } else {
        "✗ [$ExitCode] $Command → ${compressedOutput}"
    }

    # Estimate tokens (rough: 4 chars per token)
    $tokenEstimate = [Math]::Ceiling($summary.Length / 4)

    $observation = [CopilotObservation]@{
        Type = 'console'
        Timestamp = [DateTime]::UtcNow
        Hash = $hash
        Summary = $summary
        Metadata = @{
            command = $Command
            exitCode = $ExitCode
            duration_ms = $Duration
        }
        TokenEstimate = $tokenEstimate
    }

    return $observation
}

#endregion

#region File Observations

function New-FileObservation {
    <#
    .SYNOPSIS
        Preprocess file change into observation

    .PARAMETER FilePath
        Path to the changed file

    .PARAMETER ChangeType
        Type of change (created | modified | deleted)

    .PARAMETER Content
        File content (optional, for new/modified files)
    #>
    [CmdletBinding()]
    [OutputType([CopilotObservation])]
    param(
        [Parameter(Mandatory)]
        [string]$FilePath,

        [Parameter(Mandatory)]
        [ValidateSet('created', 'modified', 'deleted')]
        [string]$ChangeType,

        [Parameter()]
        [string]$Content = $null
    )

    $fileName = Split-Path -Leaf $FilePath
    $hash = if (Get-Command Get-PathHash -ErrorAction SilentlyContinue) {
        (Get-PathHash -Path $FilePath).Substring(0, 8)
    } elseif (Get-Command Get-ContentHash -ErrorAction SilentlyContinue) {
        (Get-ContentHash -Content $FilePath).Substring(0, 8)
    } else {
        $bytes = [Text.Encoding]::UTF8.GetBytes($FilePath)
        $h = 2166136261L
        foreach ($b in $bytes) { $h = ($h -bxor $b) * 16777619 }
        [Convert]::ToString($h, 16).PadLeft(8, '0').Substring(0, 8)
    }

    # Build summary
    $summary = switch ($ChangeType) {
        'created' { "📄 Created: $fileName" }
        'modified' { "✏️  Modified: $fileName" }
        'deleted' { "🗑️  Deleted: $fileName" }
    }

    # Add content preview for new/modified files
    if ($Content -and $ChangeType -ne 'deleted') {
        $preview = $Content.Substring(0, [Math]::Min(200, $Content.Length))
        if ($Content.Length -gt 200) {
            $preview += "..."
        }
        $summary += "`n  Preview: $preview"
    }

    $tokenEstimate = [Math]::Ceiling($summary.Length / 4)

    $observation = [CopilotObservation]@{
        Type = 'file'
        Timestamp = [DateTime]::UtcNow
        Hash = $hash
        Summary = $summary
        Metadata = @{
            path = $FilePath
            changeType = $ChangeType
            hasContent = ($null -ne $Content)
        }
        TokenEstimate = $tokenEstimate
    }

    return $observation
}

#endregion

#region Git Observations

function New-GitObservation {
    <#
    .SYNOPSIS
        Preprocess git operation into observation

    .PARAMETER Operation
        Git operation (commit | branch | merge | pull | push)

    .PARAMETER Details
        Operation details (commit message, branch name, etc.)
    #>
    [CmdletBinding()]
    [OutputType([CopilotObservation])]
    param(
        [Parameter(Mandatory)]
        [ValidateSet('commit', 'branch', 'merge', 'pull', 'push', 'checkout')]
        [string]$Operation,

        [Parameter(Mandatory)]
        [string]$Details
    )

    $hash = if (Get-Command Get-ContentHash -ErrorAction SilentlyContinue) {
        (Get-ContentHash -Content "$Operation|$Details").Substring(0, 8)
    } else {
        $bytes = [Text.Encoding]::UTF8.GetBytes("$Operation|$Details")
        $h = 2166136261L
        foreach ($b in $bytes) { $h = ($h -bxor $b) * 16777619 }
        [Convert]::ToString($h, 16).PadLeft(8, '0').Substring(0, 8)
    }

    # Build summary with icon
    $icon = switch ($Operation) {
        'commit' { '💾' }
        'branch' { '🌿' }
        'merge' { '🔀' }
        'pull' { '⬇️' }
        'push' { '⬆️' }
        'checkout' { '↪️' }
    }

    $summary = "$icon Git $Operation`: $Details"
    $tokenEstimate = [Math]::Ceiling($summary.Length / 4)

    $observation = [CopilotObservation]@{
        Type = 'git'
        Timestamp = [DateTime]::UtcNow
        Hash = $hash
        Summary = $summary
        Metadata = @{
            operation = $Operation
            details = $Details
        }
        TokenEstimate = $tokenEstimate
    }

    return $observation
}

#endregion

#region Test Observations

function New-TestObservation {
    <#
    .SYNOPSIS
        Preprocess test execution into observation

    .PARAMETER TestName
        Name of test or test suite

    .PARAMETER Result
        Test result (passed | failed | skipped)

    .PARAMETER Duration
        Test duration in milliseconds

    .PARAMETER FailureMessage
        Failure message if test failed
    #>
    [CmdletBinding()]
    [OutputType([CopilotObservation])]
    param(
        [Parameter(Mandatory)]
        [string]$TestName,

        [Parameter(Mandatory)]
        [ValidateSet('passed', 'failed', 'skipped')]
        [string]$Result,

        [Parameter()]
        [int]$Duration = 0,

        [Parameter()]
        [string]$FailureMessage = $null
    )

    $hash = if (Get-Command Get-ContentHash -ErrorAction SilentlyContinue) {
        (Get-ContentHash -Content "$TestName|$Result").Substring(0, 8)
    } else {
        $bytes = [Text.Encoding]::UTF8.GetBytes("$TestName|$Result")
        $h = 2166136261L
        foreach ($b in $bytes) { $h = ($h -bxor $b) * 16777619 }
        [Convert]::ToString($h, 16).PadLeft(8, '0').Substring(0, 8)
    }

    # Build summary with result indicator
    $icon = switch ($Result) {
        'passed' { '✅' }
        'failed' { '❌' }
        'skipped' { '⏭️' }
    }

    $summary = "$icon Test $Result`: $TestName"
    if ($Duration -gt 0) {
        $summary += " (${Duration}ms)"
    }
    if ($FailureMessage) {
        $failurePreview = $FailureMessage.Substring(0, [Math]::Min(200, $FailureMessage.Length))
        $summary += "`n  Error: $failurePreview"
    }

    $tokenEstimate = [Math]::Ceiling($summary.Length / 4)

    $observation = [CopilotObservation]@{
        Type = 'test'
        Timestamp = [DateTime]::UtcNow
        Hash = $hash
        Summary = $summary
        Metadata = @{
            testName = $TestName
            result = $Result
            duration_ms = $Duration
            hasFailureMessage = ($null -ne $FailureMessage)
        }
        TokenEstimate = $tokenEstimate
    }

    return $observation
}

#endregion

#region Error Observations

function New-ErrorObservation {
    <#
    .SYNOPSIS
        Preprocess error into observation

    .PARAMETER ErrorMessage
        Error message or exception

    .PARAMETER Source
        Source of error (console | file | runtime)

    .PARAMETER StackTrace
        Stack trace if available
    #>
    [CmdletBinding()]
    [OutputType([CopilotObservation])]
    param(
        [Parameter(Mandatory)]
        [string]$ErrorMessage,

        [Parameter()]
        [string]$Source = 'runtime',

        [Parameter()]
        [string]$StackTrace = $null
    )

    $hash = if (Get-Command Get-ContentHash -ErrorAction SilentlyContinue) {
        (Get-ContentHash -Content $ErrorMessage).Substring(0, 8)
    } else {
        $bytes = [Text.Encoding]::UTF8.GetBytes($ErrorMessage)
        $h = 2166136261L
        foreach ($b in $bytes) { $h = ($h -bxor $b) * 16777619 }
        [Convert]::ToString($h, 16).PadLeft(8, '0').Substring(0, 8)
    }

    # Compress error message
    $compressedError = Compress-WhitespaceRuns -Text $ErrorMessage
    if ($compressedError.Length -gt 300) {
        $compressedError = $compressedError.Substring(0, 300) + "..."
    }

    $summary = "🚨 Error [$Source]: $compressedError"

    # Add stack trace preview if available
    if ($StackTrace) {
        $stackPreview = $StackTrace -split "`n" | Select-Object -First 3 | ForEach-Object { "  $_" }
        $summary += "`n" + ($stackPreview -join "`n")
    }

    $tokenEstimate = [Math]::Ceiling($summary.Length / 4)

    $observation = [CopilotObservation]@{
        Type = 'error'
        Timestamp = [DateTime]::UtcNow
        Hash = $hash
        Summary = $summary
        Metadata = @{
            source = $Source
            hasStackTrace = ($null -ne $StackTrace)
        }
        TokenEstimate = $tokenEstimate
    }

    return $observation
}

#endregion

#region Utilities

function ConvertTo-ObservationLog {
    <#
    .SYNOPSIS
        Convert observation to JSONL log entry

    .PARAMETER Observation
        CopilotObservation object to serialize
    #>
    [CmdletBinding()]
    [OutputType([string])]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [CopilotObservation]$Observation
    )

    process {
        $logEntry = @{
            type = $Observation.Type
            timestamp = $Observation.Timestamp.ToString('o')
            hash = $Observation.Hash
            summary = $Observation.Summary
            metadata = $Observation.Metadata
            tokens = $Observation.TokenEstimate
        }

        return ($logEntry | ConvertTo-Json -Depth 5 -Compress)
    }
}

function Get-ObservationTokenCount {
    <#
    .SYNOPSIS
        Get total token count for array of observations

    .PARAMETER Observations
        Array of CopilotObservation objects
    #>
    [CmdletBinding()]
    [OutputType([int])]
    param(
        [Parameter(Mandatory)]
        [CopilotObservation[]]$Observations
    )

    $total = 0
    foreach ($obs in $Observations) {
        $total += $obs.TokenEstimate
    }

    return $total
}

#endregion

#region Module Exports

Export-ModuleMember -Function @(
    'New-ConsoleObservation'
    'New-FileObservation'
    'New-GitObservation'
    'New-TestObservation'
    'New-ErrorObservation'
    'ConvertTo-ObservationLog'
    'Get-ObservationTokenCount'
)

#endregion
