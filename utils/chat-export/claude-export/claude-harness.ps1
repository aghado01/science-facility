# claude-harness.ps1 — Text-level rules for what Claude Code's harness writes
# in the user role.
#
# Newer Claude Code records carry origin.kind. Records without it are
# classified by text alone: those from older builds, and Claude Code
# conversations imported into Codex Desktop, which keep only the text. One set
# of rules serves both readers:
#   Claude exporter  Resolve-ClaudeUserPrompt (claude-jso-jackson.ps1)
#   Codex exporter   imported external-agent turns (codex-jso-jackson.ps1)
#
# Context blocks are prepended to a human's own text and are stripped from it.
# Harness text is not the human's words at all and becomes a synthetic record,
# with the reason named here. Slash commands (<command-name>) and
# <pasted_content> are the human's and are left alone. Rules match whole
# blocks, leading tags or exact marker lines, never arbitrary prefixes.

$script:ClaudeContextTags = @('system-reminder', 'artifact-view-context')
$script:ClaudeHarnessTags = @('task-notification', 'local-command-stdout', 'local-command-stderr',
    'side-sessions-event', 'cross-session-message')
# Lines Claude Code writes in the user role when the user interrupts it.
$script:ClaudeHarnessLines = @{
    '[Request interrupted by user]'              = 'interrupted'
    '[Request interrupted by user for tool use]' = 'interrupted'
}

function script:Test-ClaudeTagOpening
{
    param([string]$Text, [string]$Tag)
    $ordinal = [System.StringComparison]::Ordinal
    return $Text.StartsWith("<$Tag>", $ordinal) -or $Text.StartsWith("<$Tag ", $ordinal)
}

function script:Test-ClaudeContextBlock
{
    # True when $Text is exactly one whole context block: <tag ...> ... </tag>.
    param([string]$Text)

    $trimmed = $Text.Trim()
    foreach ($tag in $script:ClaudeContextTags)
    {
        if ((script:Test-ClaudeTagOpening $trimmed $tag) -and
            $trimmed.EndsWith("</$tag>", [System.StringComparison]::Ordinal))
        { return $true }
    }
    return $false
}

function script:Remove-ClaudeLeadingContext
{
    # Strips whole context blocks from the start of $Text. Returns the rest
    # (trimmed when anything was removed) and whether anything was.
    param([AllowEmptyString()][string]$Text)

    $rest = $Text
    [bool]$removed = $false
    [bool]$stripping = $true
    while ($stripping)
    {
        $stripping = $false
        $lead = $rest.TrimStart()
        foreach ($tag in $script:ClaudeContextTags)
        {
            if (-not (script:Test-ClaudeTagOpening $lead $tag)) { continue }
            $close = "</$tag>"
            $end = $lead.IndexOf($close, [System.StringComparison]::Ordinal)
            if ($end -lt 0) { break }
            $rest = $lead.Substring($end + $close.Length)
            $removed = $true
            $stripping = $true
            break
        }
    }
    if ($removed) { $rest = $rest.Trim() }
    return [pscustomobject]@{ Text = $rest; Removed = $removed }
}

function script:Get-ClaudeHarnessReason
{
    # The harness source of $Text (context blocks already removed), or $null
    # when it is the human's own: a leading harness tag, or an exact marker line.
    param([AllowEmptyString()][string]$Text)

    $lead = $Text.TrimStart()
    foreach ($tag in $script:ClaudeHarnessTags)
    {
        if (script:Test-ClaudeTagOpening $lead $tag) { return $tag }
    }
    $line = $Text.Trim()
    if ($script:ClaudeHarnessLines.ContainsKey($line)) { return $script:ClaudeHarnessLines[$line] }
    return $null
}
