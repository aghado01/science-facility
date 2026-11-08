using namespace System
using namespace System.Management.Automation
using namespace System.Management.Automation.Language
#Requires -Version 7.5.2

<#
.SYNOPSIS
Single-file PSLinter with conventional PS-style rule names, embedded profiles, and structural lexing.
.DESCRIPTION
Provides Invoke-PSLinter plus custom PSScriptAnalyzer rules:
- PSUseRequiresVersion75
- PSHeaderOrderConvention
- PSProvideFunctionHelpExtended
- PSModuleManifestMetadata
- PSAvoidParallelWithoutThrottle
- PSAvoidDangerousInvocation
- PSAvoidInterpolatedCommand
- PSDetectInvisibleCharacters
- PSDetectStructuralLexingErrors

Profiles (Strict, Formatting, Repo) are embedded and selected via -Profile; Gallery passes through to built-in preset.
#>

Set-StrictMode -Version Latest

# ------------------------------
# Embedded settings profiles
# ------------------------------
$script:PSL_Profiles = @{
    Strict     = @{
        IncludeDefaultRules = $true
        Severity            = @('Error', 'Warning')
        IncludeRules        = @(
            'PSUseApprovedVerbs',
            'PSAvoidUsingCmdletAliases',
            'PSAvoidUsingWriteHost',
            'PSAvoidUsingPlainTextForPassword',
            'PSAvoidUsingConvertToSecureStringWithPlainText',
            'PSUseCompatibleCmdlets',
            'PSUseCompatibleCommands',
            'PSUseCompatibleSyntax',
            'PSUseCompatibleTypes',
            'PSUseConsistentIndentation',
            'PSUseConsistentWhitespace',
            'PSProvideCommentHelp',
            'PSUseRequiresVersion75',
            'PSHeaderOrderConvention',
            'PSProvideFunctionHelpExtended',
            'PSModuleManifestMetadata',
            'PSAvoidParallelWithoutThrottle',
            'PSAvoidDangerousInvocation',
            'PSAvoidInterpolatedCommand',
            'PSDetectInvisibleCharacters',
            'PSDetectStructuralLexingErrors'
        )
        Rules               = @{
            PSUseConsistentIndentation = @{ Enable = $true; IndentationSize = 4; Kind = 'space' }
            PSUseConsistentWhitespace  = @{
                CheckParameter = $true; CheckInnerBrace = $true; CheckOpenBrace = $true;
                CheckPipe = $true; CheckOperator = $true; CheckSeparator = $true
            }
        }
    }
    Formatting = @{
        IncludeDefaultRules = $true
        Severity            = @('Warning', 'Information')
        IncludeRules        = @(
            'PSUseConsistentIndentation',
            'PSUseConsistentWhitespace',
            'PSPlaceOpenBrace',
            'PSPlaceCloseBrace',
            'PSAlignAssignmentStatement',
            'PSAvoidSemicolonsAsLineTerminators',
            'PSAvoidTrailingWhitespace',
            'PSHeaderOrderConvention',
            'PSProvideFunctionHelpExtended',
            'PSDetectInvisibleCharacters'
        )
        Rules               = @{
            PSUseConsistentIndentation = @{ Enable = $true; IndentationSize = 4; Kind = 'space' }
            PSUseConsistentWhitespace  = @{
                CheckParameter = $true; CheckInnerBrace = $true; CheckOpenBrace = $true;
                CheckPipe = $true; CheckOperator = $true; CheckSeparator = $true
            }
        }
    }
    Repo       = @{
        IncludeDefaultRules = $true
        Severity            = @('Error', 'Warning', 'Information')
        IncludeRules        = @(
            'PSUseApprovedVerbs',
            'PSAvoidUsingCmdletAliases',
            'PSProvideCommentHelp',
            'PSUseConsistentIndentation',
            'PSUseConsistentWhitespace',
            'PSUseRequiresVersion75',
            'PSHeaderOrderConvention',
            'PSProvideFunctionHelpExtended',
            'PSModuleManifestMetadata',
            'PSAvoidParallelWithoutThrottle',
            'PSAvoidDangerousInvocation',
            'PSAvoidInterpolatedCommand',
            'PSDetectInvisibleCharacters',
            'PSDetectStructuralLexingErrors'
        )
    }
}

# ------------------------------
# Shared messages and helpers
# ------------------------------
$script:PSLinterRuleMessages = @{
    HeaderOrder = "Header order must be: using namespace lines first, then '#Requires -Version', then a top-level docstring."
    RequiresV   = "Missing or insufficient '#Requires -Version 7.5' at the top of the script."
    FuncHelp    = "Function is missing comment-based help with .SYNOPSIS and .DESCRIPTION."
    ParallelTL  = "ForEach-Object -Parallel should specify -ThrottleLimit to control runspace concurrency."
    ManifestMV  = "Module manifest must define a valid semantic ModuleVersion (e.g., 1.2.3)."
    ManifestPE  = "Module manifest CompatiblePSEditions must include 'Core' for PowerShell 7+."
    TokenInv    = "Suspicious or invisible characters detected (e.g., NBSP, zero-width, bidi controls), or mixed line endings."
    DynInvoke   = "Dangerous dynamic invocation detected (Invoke-Expression or ampersand with string)."
    InterpCmd   = "Interpolated command or parameter detected; prefer fixed names or validated values."
    StructLex   = "Structural lexing detected likely parse-adjacent defects (unbalanced delimiters, unterminated strings/here-strings, dangling backticks, or unclosed block comments)."
}

function New-PSLinterRecord {
    param(
        [Parameter(Mandatory)][string]$Message,
        [Parameter(Mandatory)][IScriptExtent]$Extent,
        [Parameter(Mandatory)][string]$RuleName,
        [ValidateSet('Error', 'Warning', 'Information')][string]$Severity = 'Warning'
    )
    [Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord]@{
        Message  = $Message
        Extent   = $Extent
        RuleName = $RuleName
        Severity = $Severity
    }
}

# Parse helper using the platform parser for AST/tokens
function Get-PSLinterParsed {
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst)
    $errors = $null
    $tokens = $null
    $text = $ScriptBlockAst.Extent.Text
    $ast = [Parser]::ParseInput($text, [ref]$tokens, [ref]$errors)
    [pscustomobject]@{ Ast = $ast; Tokens = $tokens; Errors = $errors; Text = $text; File = $ScriptBlockAst.Extent.File }
}

# ------------------------------
# Custom rules (PS-style names)
# ------------------------------

function PSUseRequiresVersion75 {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst)
    $out = @()
    $text = $ScriptBlockAst.Extent.Text
    $m = [regex]::Match($text, '(?im)^[ \t]*#requires[ \t]+-version[ \t]+(?<ver>\d+(\.\d+)*)\b')
    if (-not $m.Success) {
        return , (New-PSLinterRecord -Message $script:PSLinterRuleMessages.RequiresV -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Error')
    }
    try {
        $ver = [version]$m.Groups['ver'].Value
        if ($ver -lt [version]'7.5') {
            $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.RequiresV -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Error')
        }
    }
    catch {
        $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.RequiresV -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Error')
    }
    $out
}

function PSHeaderOrderConvention {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst)
    $out = @()
    $lines = $ScriptBlockAst.Extent.Text -split "(`r`n|`n|`r)"
    if ($lines.Length -eq 0) { return $out }
    $usingIdxs = @(for ($i = 0; $i -lt $lines.Length; $i++) { if ($lines[$i] -match '^\s*using\s+namespace\s+') { $i } })
    $reqIdx = -1; for ($i = 0; $i -lt $lines.Length; $i++) { if ($lines[$i] -match '^\s*#requires\s+-version\b') { $reqIdx = $i; break } }
    $docIdx = -1; for ($i = 0; $i -lt $lines.Length; $i++) { if ($lines[$i] -match '^\s*<#') { $docIdx = $i; break } }
    if ($docIdx -lt 0) { return $out }
    $firstNonBlank = -1
    for ($i = 0; $i -lt $lines.Length; $i++) { if ($lines[$i] -notmatch '^\s*(#.*)?$') { $firstNonBlank = $i; break } }
    $hasUsing = $usingIdxs.Count -gt 0
    $usingBlockEndsAt = if ($hasUsing) { ($usingIdxs | Measure-Object -Maximum).Maximum } else { -1 }
    $ok = $true
    if ($hasUsing -and $firstNonBlank -ne $usingIdxs) { $ok = $false }
    if ($hasUsing -and $usingIdxs | Where-Object { $_ -gt $docIdx }) { $ok = $false }
    if ($reqIdx -lt 0 -or ($hasUsing -and $reqIdx -lt $usingBlockEndsAt) -or ($docIdx -lt $reqIdx)) { $ok = $false }
    if (-not $ok) {
        $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.HeaderOrder -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Warning')
    }
    $out
}

function PSProvideFunctionHelpExtended {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst, [Token[]]$Token)
    $out = @()
    $funcs = @($ScriptBlockAst.FindAll({ param($a) $a -is [FunctionDefinitionAst] }, $true))
    foreach ($f in $funcs) {
        $hasHelp = $false; $hasSynopsis = $false; $hasDesc = $false
        if ($Token) {
            $before = $Token | Where-Object { $_.Extent.EndOffset -le $f.Extent.StartOffset -and $_.Kind -eq 'Comment' }
            $nearest = $before | Sort-Object { [math]::Abs($_.Extent.StartLineNumber - $f.Extent.StartLineNumber) } | Select-Object -First 1
            if ($nearest -and $nearest.Text -match '<#' -and $nearest.Text -match '#>') {
                $hasHelp = $true
                if ($nearest.Text -match '(?im)^\s*\.SYNOPSIS\b') { $hasSynopsis = $true }
                if ($nearest.Text -match '(?im)^\s*\.DESCRIPTION\b') { $hasDesc = $true }
            }
        }
        if (-not ($hasHelp -and $hasSynopsis -and $hasDesc)) {
            $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.FuncHelp -Extent $f.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Warning')
        }
    }
    $out
}

function PSModuleManifestMetadata {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst)
    $out = @()
    $file = $ScriptBlockAst.Extent.File
    if ([string]::IsNullOrWhiteSpace($file)) { return $out }
    if ([IO.Path]::GetExtension($file) -notin @('.psd1', '.PSD1')) { return $out }
    try {
        $data = Import-PowerShellDataFile -Path $file
        $mv = $data['ModuleVersion']; $mvOk = $false
        try { $null = [version]$mv; if ($mv -match '^\d+\.\d+\.\d+(\.\d+)?$') { $mvOk = $true } } catch { $mvOk = $false }
        if (-not $mvOk) {
            $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.ManifestMV -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Error')
        }
        $cpse = @($data['CompatiblePSEditions'])
        if (-not ($cpse -contains 'Core')) {
            $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.ManifestPE -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Error')
        }
    }
    catch {
        return $out
    }
    $out
}

function PSAvoidParallelWithoutThrottle {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst)
    $out = @()
    $cmds = @($ScriptBlockAst.FindAll({ param($a) $a -is [CommandAst] }, $true))
    foreach ($c in $cmds) {
        $name = $c.GetCommandName()
        if ($null -eq $name) { continue }
        if ($name -ieq 'ForEach-Object') {
            $hasParallel = $false; $hasThrottle = $false
            foreach ($el in $c.CommandElements) {
                if ($el -is [CommandParameterAst]) {
                    if ($el.ParameterName -ieq 'Parallel') { $hasParallel = $true }
                    if ($el.ParameterName -ieq 'ThrottleLimit') { $hasThrottle = $true }
                }
            }
            if ($hasParallel -and -not $hasThrottle) {
                $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.ParallelTL -Extent $c.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Information')
            }
        }
    }
    $out
}

function PSAvoidDangerousInvocation {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst, [Token[]]$Token)
    $out = @()
    $cmds = @($ScriptBlockAst.FindAll({ param($a) $a -is [CommandAst] }, $true))
    foreach ($c in $cmds) {
        $name = $c.GetCommandName()
        if ($name -and ($name -ieq 'Invoke-Expression' -or $name -ieq 'iex')) {
            $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.DynInvoke -Extent $c.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Warning')
        }
    }
    if ($Token) {
        for ($i = 0; $i -lt $Token.Count; $i++) {
            $t = $Token[$i]
            if ($t.Kind -eq [TokenKind]::Ampersand) {
                $j = $i + 1
                while ($j -lt $Token.Count -and $Token[$j].Kind -eq [TokenKind]::NewLine) { $j++ }
                if ($j -lt $Token.Count) {
                    $next = $Token[$j]
                    if ($next.Kind -in @([TokenKind]::StringExpandable, [TokenKind]::StringLiteral)) {
                        $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.DynInvoke -Extent $t.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Warning')
                    }
                }
            }
        }
    }
    $out
}

function PSAvoidInterpolatedCommand {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst)
    $out = @()
    $cmds = @($ScriptBlockAst.FindAll({ param($a) $a -is [CommandAst] }, $true))
    foreach ($c in $cmds) {
        if ($c.CommandElements.Count -gt 0) {
            $first = $c.CommandElements[0]
            if ($first -is [ExpandableStringExpressionAst] -or $first -is [SubExpressionAst]) {
                $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.InterpCmd -Extent $c.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Warning')
                continue
            }
        }
        foreach ($el in $c.CommandElements) {
            if ($el -is [CommandParameterAst]) {
                if ($el.Argument -is [ExpandableStringExpressionAst] -or $el.Argument -is [SubExpressionAst]) {
                    $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.InterpCmd -Extent $el.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Information')
                }
            }
        }
    }
    $out
}

function PSDetectInvisibleCharacters {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst)
    $out = @()
    $p = Get-PSLinterParsed -ScriptBlockAst $ScriptBlockAst
    $text = $p.Text
    # NBSP, zero-width marks, bidi controls
    $suspiciousPattern = [regex]::new("[\u00A0\u200B\u200C\u200D\u200E\u200F\u202A-\u202E\u2066-\u2069]", 'Compiled')
    $hasSuspicious = $suspiciousPattern.IsMatch($text)
    $hasCRLF = $text -match "`r`n"
    $hasLF = $text -match "(?<!`r)`n"
    $mixed = $hasCRLF -and $hasLF
    if ($hasSuspicious -or $mixed) {
        $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.TokenInv -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Warning')
    }
    $out
}

function PSDetectStructuralLexingErrors {
    [CmdletBinding()]
    [OutputType([Microsoft.Windows.PowerShell.ScriptAnalyzer.Generic.DiagnosticRecord[]])]
    param([Parameter(Mandatory)][ScriptBlockAst]$ScriptBlockAst)
    $out = @()
    $text = $ScriptBlockAst.Extent.Text
    $lines = $text -split "(`r`n|`n|`r)"
    $paren = 0; $brace = 0; $brack = 0
    $inSingle = $false; $inDouble = $false
    $inHereD = $false; $inHereS = $false
    $blockCommentCountOpen = 0; $blockCommentCountClose = 0

    # Simple block comment balance check
    $blockCommentCountOpen = ([regex]::Matches($text, '(?s)<#')).Count
    $blockCommentCountClose = ([regex]::Matches($text, '(?s)#>')).Count

    for ($i = 0; $i -lt $lines.Length; $i++) {
        $line = $lines[$i]
        # here-string start/end (must be at line start ignoring whitespace)
        if (-not $inHereD -and -not $inHereS -and $line -match '^\s*@\"') { $inHereD = $true; continue }
        if (-not $inHereS -and -not $inHereD -and $line -match "^\s*@'") { $inHereS = $true; continue }
        if ($inHereD -and $line -match '^\s*\"@') { $inHereD = $false; continue }
        if ($inHereS -and $line -match "^\s*'@") { $inHereS = $false; continue }
        if ($inHereD -or $inHereS) { continue }

        # detect dangling backtick at end of line
        if ($line -match '(?<!`)`$') {
            # If last line or next line is empty, treat as structural risk
            $next = if ($i + 1 -lt $lines.Length) { $lines[$i + 1] } else { '' }
            if ([string]::IsNullOrWhiteSpace($next)) {
                $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.StructLex -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Warning')
                break
            }
        }

        # string scanning per line (ignoring escaped quotes with backtick)
        for ($c = 0; $c -lt $line.Length; $c++) {
            $ch = $line[$c]
            $prevBacktick = ($c -gt 0 -and $line[$c - 1] -eq '`')

            if (-not $inSingle -and -not $inDouble) {
                switch ($ch) {
                    '(' { $paren++ }
                    ')' { $paren-- }
                    '{' { $brace++ }
                    '}' { $brace-- }
                    '[' { $brack++ }
                    ']' { $brack-- }
                    '"' { if (-not $prevBacktick) { $inDouble = $true } }
                    "'" { if (-not $prevBacktick) { $inSingle = $true } }
                }
            }
            elseif ($inDouble) {
                if ($ch -eq '"' -and -not $prevBacktick) { $inDouble = $false }
            }
            elseif ($inSingle) {
                if ($ch -eq "'" -and -not $prevBacktick) { $inSingle = $false }
            }
        }
    }

    $unbalanced = ($paren -ne 0) -or ($brace -ne 0) -or ($brack -ne 0)
    $unterminatedString = $inSingle -or $inDouble -or $inHereD -or $inHereS
    $unclosedBlockComment = $blockCommentCountOpen -ne $blockCommentCountClose

    if ($unbalanced -or $unterminatedString -or $unclosedBlockComment) {
        $out += (New-PSLinterRecord -Message $script:PSLinterRuleMessages.StructLex -Extent $ScriptBlockAst.Extent -RuleName $PSCmdlet.MyInvocation.InvocationName -Severity 'Error')
    }

    $out
}

Export-ModuleMember -Function `
    PSUseRequiresVersion75, `
    PSHeaderOrderConvention, `
    PSProvideFunctionHelpExtended, `
    PSModuleManifestMetadata, `
    PSAvoidParallelWithoutThrottle, `
    PSAvoidDangerousInvocation, `
    PSAvoidInterpolatedCommand, `
    PSDetectInvisibleCharacters, `
    PSDetectStructuralLexingErrors

# ------------------------------
# Unified wrapper
# ------------------------------
function Invoke-PSLinter {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, Position = 0)]
        [string]$Path,
        [Parameter()][ValidateSet('Strict', 'Formatting', 'Repo', 'Gallery')]
        [string]$Profile = 'Repo',
        [Parameter()][switch]$Recurse,
        [Parameter()][switch]$Fix,
        [ValidateSet('Error', 'Warning', 'Information', 'ParseError')]
        [string[]]$Severity
    )
    $ErrorActionPreference = 'Stop'
    if (-not (Test-Path -LiteralPath $Path)) { throw "Path not found: $Path" }

    if ($Profile -eq 'Gallery') {
        $splat = @{ Path = $Path; Settings = 'PSGallery' }
        if ($Recurse) { $splat.Recurse = $true }
        if ($Fix) { $splat.Fix = $true }
        if ($Severity) { $splat.Severity = $Severity }

        # Ensure we always return an array (even if empty or single result)
        $results = @(Invoke-ScriptAnalyzer @splat)
        return $results
    }

    $base = $script:PSL_Profiles[$Profile]
    if (-not $base) { throw "Unknown profile: $Profile" }

    $settings = @{}
    $base.GetEnumerator() | ForEach-Object { $settings[$_.Key] = $_.Value }

    $modulePath = $PSCommandPath
    if ($settings.ContainsKey('CustomRulePath')) {
        $existing = @($settings['CustomRulePath'])
        if ($existing -notcontains $modulePath) { $settings['CustomRulePath'] = @($existing + $modulePath) }
    }
    else {
        $settings['CustomRulePath'] = @($modulePath)
    }

    if (-not $settings.ContainsKey('IncludeDefaultRules')) { $settings['IncludeDefaultRules'] = $true }

    $splat = @{ Path = $Path; Settings = $settings }
    if ($Recurse) { $splat.Recurse = $true }
    if ($Fix) { $splat.Fix = $true }
    if ($Severity) { $splat.Severity = $Severity }

    # Ensure we always return an array (even if empty or single result)
    $results = @(Invoke-ScriptAnalyzer @splat)
    return $results
}

Export-ModuleMember -Function Invoke-PSLinter
# End of PSLinter.v2.psm1
