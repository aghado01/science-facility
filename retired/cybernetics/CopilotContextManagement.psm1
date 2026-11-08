#Requires -Version 7.5
Set-StrictMode -Version Latest

<#
.SYNOPSIS
    Proactive Metacognitive Interceptor for Tool Calls

.DESCRIPTION
    Intercepts AI assistant tool calls and provides guidance BEFORE execution
    to prevent protocol violations. Works with MetacognitivePriming system
    to provide real-time prosthetic discipline enforcement.

.NOTES
    This module hooks into the tool call process to provide preemptive guidance
    rather than post-hoc quality measurement and correction.
#>

class ProactiveGuidanceInterceptor {
    [hashtable]$ViolationPatterns = @{
        'run_in_terminal_blocking' = @{
            Pattern = '"isBackground":\s*false|"isBackground":\s*\$false'
            Guidance = 'METACOGNITIVE GUIDANCE: Use background execution (isBackground: true) to prevent console hazard. Follow RSVP patterns for confirmation.'
            Severity = 'High'
            Alternative = 'Use isBackground: true and get_terminal_output for confirmation'
        }
        'missing_structured_results' = @{
            Pattern = '(?<!PSTypeName)return\s+@?\{[^}]*\}'
            Guidance = 'METACOGNITIVE GUIDANCE: Add PSTypeName to all structured results for harness discipline compliance.'
            Severity = 'Medium'
            Alternative = 'Add PSTypeName = "Your.Type.Name" to result objects'
        }
        'placeholder_code' = @{
            Pattern = '\.\.\.|\#.*rest of|placeholder|TODO:|FIXME:'
            Guidance = 'METACOGNITIVE GUIDANCE: Complete all code. No placeholders allowed in harness discipline.'
            Severity = 'High'
            Alternative = 'Write complete, executable code'
        }
        'missing_validation' = @{
            Pattern = '(?<!ValidateScript|ExpectedType|-Validate)\[Parameter.*\]'
            Guidance = 'METACOGNITIVE GUIDANCE: Add explicit validation (ValidateScript, ExpectedType) to all parameters.'
            Severity = 'Medium'
            Alternative = 'Use [ValidateScript()] or [ExpectedType()] attributes'
        }
    }

    [PSCustomObject[]] AnalyzeToolCall([string]$toolName, [hashtable]$parameters) {
        $violations = @()

        # Convert parameters to searchable text
        $paramText = $parameters | ConvertTo-Json -Depth 5

        foreach ($violationType in $this.ViolationPatterns.Keys) {
            $pattern = $this.ViolationPatterns[$violationType]

            if ($paramText -match $pattern.Pattern) {
                $violations += [PSCustomObject]@{
                    PSTypeName = 'ProactiveGuidance.Violation'
                    Type = $violationType
                    Severity = $pattern.Severity
                    Guidance = $pattern.Guidance
                    Alternative = $pattern.Alternative
                    ToolName = $toolName
                }
            }
        }

        return $violations
    }

    [string] GenerateProactiveGuidance([PSCustomObject[]]$violations) {
        if ($violations.Count -eq 0) {
            return ""
        }

        $guidanceText = @"
🧠 METACOGNITIVE INTERCEPTOR ACTIVATED

The following protocol violations were detected in your planned tool call:

"@

        foreach ($violation in $violations) {
            $guidanceText += @"

⚠️  VIOLATION: $($violation.Type.ToUpper()) [$($violation.Severity)]
    Guidance: $($violation.Guidance)
    Alternative: $($violation.Alternative)

"@
        }

        $guidanceText += @"

PROSTHETIC DISCIPLINE REMINDERS:
✓ Background execution ONLY (isBackground: true)
✓ Structured results ONLY (PSTypeName required)
✓ Complete code ONLY (no placeholders)
✓ Explicit validation ONLY (ValidateScript, ExpectedType)
✓ Toolkit functions ONLY (Test-ModuleFunction, Invoke-WithSnapshot)

Please modify your tool call to follow these protocols before execution.
"@

        return $guidanceText
    }
}

# Global interceptor instance (force initialization)
$global:ProactiveGuidanceInterceptor = [ProactiveGuidanceInterceptor]::new()
Write-Verbose "Proactive guidance interceptor initialized"

function Invoke-ProactiveGuidanceCheck {
    <#
    .SYNOPSIS
        Checks a planned tool call for protocol violations and provides guidance

    .DESCRIPTION
        This function should be called by AI assistants before executing tool calls
        to receive proactive guidance and prevent prosthetic discipline violations.

    .PARAMETER ToolName
        Name of the tool about to be called

    .PARAMETER Parameters
        Parameters that would be passed to the tool

    .EXAMPLE
        $guidance = Invoke-ProactiveGuidanceCheck -ToolName 'run_in_terminal' -Parameters @{
            command = 'ls'
            isBackground = $false
        }
        if ($guidance) { Write-Host $guidance -ForegroundColor Yellow }
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$ToolName,

        [Parameter(Mandatory)]
        [hashtable]$Parameters
    )

    if (-not $global:ProactiveGuidanceInterceptor) {
        $global:ProactiveGuidanceInterceptor = [ProactiveGuidanceInterceptor]::new()
    }

    $violations = $global:ProactiveGuidanceInterceptor.AnalyzeToolCall($ToolName, $Parameters)

    if ($violations -and $violations.Count -gt 0) {
        $guidance = $global:ProactiveGuidanceInterceptor.GenerateProactiveGuidance($violations)

        # Record the interception in metacognitive tracker if available
        if ($global:MetacognitivePrimingTracker) {
            # This counts as a prevention, which is better than a violation
            $global:MetacognitivePrimingTracker.RecordQuality(0.8, @("Proactive intervention prevented $($violations.Count) violations"))
        }

        return $guidance
    }

    return $null
}

function Test-ProactiveGuidance {
    <#
    .SYNOPSIS
        Tests the proactive guidance system with various violation scenarios
    #>
    [CmdletBinding()]
    param()

    Write-Host "🧪 Testing Proactive Metacognitive Guidance" -ForegroundColor Cyan
    Write-Host "=" * 50 -ForegroundColor Gray

    # Test 1: Blocking terminal call
    Write-Host "`n📋 Test 1: Blocking Terminal Call" -ForegroundColor Yellow
    $guidance1 = Invoke-ProactiveGuidanceCheck -ToolName 'run_in_terminal' -Parameters @{
        command = 'Get-Process'
        isBackground = $false
        explanation = 'Check processes'
    }
    if ($guidance1) {
        Write-Host $guidance1 -ForegroundColor Red
    } else {
        Write-Host "✅ No violations detected" -ForegroundColor Green
    }

    # Test 2: Background execution (correct)
    Write-Host "`n📋 Test 2: Correct Background Execution" -ForegroundColor Yellow
    $guidance2 = Invoke-ProactiveGuidanceCheck -ToolName 'run_in_terminal' -Parameters @{
        command = 'Get-Process'
        isBackground = $true
        explanation = 'Check processes in background'
    }
    if ($guidance2) {
        Write-Host $guidance2 -ForegroundColor Red
    } else {
        Write-Host "✅ No violations detected - proper background execution" -ForegroundColor Green
    }

    Write-Host "`n🎯 Proactive guidance system ready to intercept violations!" -ForegroundColor Cyan
}

# Export functions
Export-ModuleMember -Function @(
    'Invoke-ProactiveGuidanceCheck'
    'Test-ProactiveGuidance'
) -Variable @('ProactiveGuidanceInterceptor')

Write-Host "🛡️  Proactive Metacognitive Interceptor loaded" -ForegroundColor Green
Write-Host "   Use 'Invoke-ProactiveGuidanceCheck' before tool calls" -ForegroundColor Gray
