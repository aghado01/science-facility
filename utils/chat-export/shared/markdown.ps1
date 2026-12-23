# chat-export/shared/markdown.ps1 — Render exchange-envelope JSONL as Markdown
#
# Operates on the client-agnostic envelope IR. Provider is a label for
# frontmatter and speaker names, not a parser.

$ErrorActionPreference = 'Stop'

. (Join-Path (Split-Path -Parent $PSScriptRoot) 'chat-export-output.ps1')

function script:ConvertTo-ChatDisplayJson
{
    param(
        [object]$Value,
        [Nullable[int]]$MaxLength
    )

    if ($null -eq $Value) { return '' }
    $text = if ($Value -is [string])
    {
        [string]$Value
    }
    else
    {
        $Value | ConvertTo-Json -Depth 100 -Compress
    }

    if ($null -ne $MaxLength -and $text.Length -gt $MaxLength)
    {
        return $text.Substring(0, $MaxLength.Value) + ' ... [truncated]'
    }
    return $text
}

function script:Quote-ChatMarkdownBlock
{
    param([string]$Text)

    if ([string]::IsNullOrWhiteSpace($Text)) { return '' }
    $sb = [System.Text.StringBuilder]::new()
    foreach ($line in ($Text.TrimEnd() -split "`n"))
    {
        if ($line.Length -eq 0) { [void]$sb.Append(">`n") }
        else { [void]$sb.Append("> $($line.TrimEnd())`n") }
    }
    return $sb.ToString().TrimEnd()
}

function script:Get-ChatToolCallMarkdown
{
    param(
        [object]$Record,
        [System.Collections.Generic.HashSet[string]]$ExcludeSet,
        [Nullable[int]]$MaxToolInputLength,
        [string]$Format
    )

    $inputText = script:ConvertTo-ChatDisplayJson `
        -Value $Record.input -MaxLength $MaxToolInputLength
    # Fences outgrow any backtick line in their payload; a result quoting
    # Markdown would otherwise close the block early (Get-ChatExportCodeFence).
    $sb = [System.Text.StringBuilder]::new()
    $inputFence = script:Get-ChatExportCodeFence $inputText
    [void]$sb.Append("**[tool: $($Record.tool_name)]**`n")
    [void]$sb.Append($inputFence + 'json' + "`n$inputText`n" + $inputFence)

    if (-not $ExcludeSet.Contains('tool-results') -and $null -ne $Record.response)
    {
        $resultText = script:ConvertTo-ChatDisplayJson `
            -Value $Record.response.content -MaxLength $null
        $shortId = [string]$Record.tool_use_id
        if ($shortId.Length -gt 16) { $shortId = $shortId.Substring(0, 16) + '...' }
        [void]$sb.Append("`n`n**[result: $shortId]**`n")
        $resultBody = $resultText.TrimEnd()
        $resultFence = script:Get-ChatExportCodeFence $resultBody
        [void]$sb.Append($resultFence + 'text' + "`n$resultBody`n" + $resultFence)
    }

    $markdown = $sb.ToString()
    if ($Format -eq 'House')
    {
        return script:Quote-ChatMarkdownBlock $markdown
    }
    return $markdown
}

function script:Get-ChatMarkdownFrontmatter
{
    param(
        [string]$Format,
        [string[]]$Exclude,
        [string]$Provider,
        [string]$SessionId,
        [string]$ThreadId,
        [string]$IdentityKind,
        [System.Collections.Generic.HashSet[string]]$Models,
        [int]$ExchangeCount,
        [string]$UserLabel
    )

    $sb = [System.Text.StringBuilder]::new()
    [void]$sb.Append("---`n")
    if ($Provider) { [void]$sb.Append("provider: $Provider`n") }
    [void]$sb.Append("format: $Format`n")
    [void]$sb.Append("exported_at: $([datetime]::UtcNow.ToString('o'))`n")
    switch ($IdentityKind)
    {
        'Thread'
        {
            if ($ThreadId) { [void]$sb.Append("thread_id: $ThreadId`n") }
            elseif ($SessionId) { [void]$sb.Append("session_id: $SessionId`n") }
        }
        'Session'
        {
            if ($SessionId) { [void]$sb.Append("session_id: $SessionId`n") }
            elseif ($ThreadId) { [void]$sb.Append("thread_id: $ThreadId`n") }
        }
        default
        {
            if ($SessionId) { [void]$sb.Append("session_id: $SessionId`n") }
            elseif ($ThreadId) { [void]$sb.Append("thread_id: $ThreadId`n") }
        }
    }
    [void]$sb.Append("exchanges: $ExchangeCount`n")
    if ($UserLabel) { [void]$sb.Append("user_label: $UserLabel`n") }

    if ($Models.Count -gt 0)
    {
        [void]$sb.Append("models:`n")
        foreach ($model in ($Models | Sort-Object))
        {
            [void]$sb.Append("  - $model`n")
        }
    }
    if ($Exclude -and $Exclude.Count -gt 0)
    {
        [void]$sb.Append("exclude:`n")
        foreach ($name in $Exclude)
        {
            [void]$sb.Append("  - $name`n")
        }
    }
    [void]$sb.Append("---`n`n")
    return $sb.ToString()
}

function ConvertTo-ChatMarkdown
{
    <#
    .SYNOPSIS
        Render exchange-envelope JSONL as Markdown.
    .PARAMETER Provider
        Frontmatter provider label and default assistant speaker.
    .PARAMETER AssistantLabel
        Speaker name in Diarized/Dialogue formats. Defaults to a title-cased
        Provider value.
    .PARAMETER IdentityKind
        Frontmatter identity policy. Auto preserves the historical session-first
        behavior. Thread and Session prefer their named field and fall back to
        the other when the preferred identity is absent.
    .PARAMETER NormalizeWhitespace
        Apply the shared final-Markdown whitespace and Unicode normalizer.
        Default: $true. Set to $false for a pre-postprocessor forensic view;
        upstream parsing and rendering still apply.
    .PARAMETER OutputEncoding
        Markdown file encoding. Utf8 (default) is BOM-less. Utf16LE writes an
        FF FE BOM and preserves the rendered .NET UTF-16 code units verbatim.
        This parameter has no effect when OutputPath is omitted.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$ExchangesJsonlPath,

        [string]$OutputPath,

        [string]$Provider = 'chat',

        [string]$AssistantLabel,

        [ValidateSet('Diarized', 'Dialogue', 'Structural', 'House')]
        [string]$Format = 'Structural',

        [ValidateSet([ChatExportExclude])]
        [string[]]$Exclude = [ChatExportExclude]::ModelFeeding(),

        [AllowNull()]
        [Nullable[int]]$MaxToolInputLength = 500,

        [bool]$NormalizeWhitespace = $true,

        [ValidateSet('Utf8', 'Utf16LE')]
        [string]$OutputEncoding = 'Utf8',

        [ValidateSet('Auto', 'Thread', 'Session')]
        [string]$IdentityKind = 'Auto'
    )

    if (-not [System.IO.File]::Exists($ExchangesJsonlPath))
    {
        throw "Exchange JSONL not found: $ExchangesJsonlPath"
    }

    if ([string]::IsNullOrWhiteSpace($AssistantLabel))
    {
        $textInfo = [Globalization.CultureInfo]::InvariantCulture.TextInfo
        $AssistantLabel = $textInfo.ToTitleCase($Provider.ToLowerInvariant())
    }

    $excludeSet = [System.Collections.Generic.HashSet[string]]::new(
        [string[]]$Exclude, [StringComparer]::OrdinalIgnoreCase)
    $models = [System.Collections.Generic.HashSet[string]]::new(
        [StringComparer]::Ordinal)
    $doc = [System.Text.StringBuilder]::new()
    $sessionId = $null
    $threadId = $null
    $userLabel = $null
    $exchangeCount = 0
    $firstExchange = $true

    foreach ($line in [System.IO.File]::ReadLines($ExchangesJsonlPath))
    {
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        $exchange = $line | ConvertFrom-Json -Depth 100
        if (-not $sessionId) { $sessionId = [string]$exchange._session_uuid }
        if (-not $threadId) { $threadId = [string]$exchange._thread_id }
        if (-not $userLabel) { $userLabel = [string]$exchange._user_label }
        if ($exchange._model) { [void]$models.Add([string]$exchange._model) }

        $promptText = $null
        # The assistant's content is split into segments at each interjection
        # (a human message sent mid-turn), so it renders between what the
        # assistant said before and after it. Without one there is one segment.
        $newSegment = {
            param([string]$Interjection, [string]$Timestamp)
            @{
                Interjection  = $Interjection
                Timestamp     = $Timestamp
                Internal      = [System.Text.StringBuilder]::new()
                Commentary    = [System.Text.StringBuilder]::new()
                FinalResponse = [System.Text.StringBuilder]::new()
            }
        }
        $segments = [System.Collections.Generic.List[hashtable]]::new()
        $segment = & $newSegment $null $null
        $segments.Add($segment)
        $agentTurns = [System.Collections.Generic.List[object]]::new()

        foreach ($record in @($exchange.records))
        {
            switch ([string]$record._type)
            {
                'prompt'
                {
                    if (-not [string]::IsNullOrWhiteSpace([string]$record.text))
                    {
                        $promptText = ([string]$record.text).TrimEnd()
                    }
                }
                'interjection'
                {
                    if (-not [string]::IsNullOrWhiteSpace([string]$record.text))
                    {
                        $segment = & $newSegment ([string]$record.text).TrimEnd() ([string]$record._timestamp)
                        $segments.Add($segment)
                    }
                }
                'synthetic'
                {
                    if (-not $excludeSet.Contains('synthetic') -and $record.text)
                    {
                        if ($segment.Internal.Length -gt 0) { [void]$segment.Internal.Append("`n`n") }
                        $reason = if ($record.reason) { [string]$record.reason } else { 'synthetic' }
                        $block = "**[$reason]**`n$(([string]$record.text).TrimEnd())"
                        [void]$segment.Internal.Append((script:Quote-ChatMarkdownBlock $block))
                    }
                }
                'thinking'
                {
                    if (-not $excludeSet.Contains('thinking') -and $record.text)
                    {
                        if ($segment.Internal.Length -gt 0) { [void]$segment.Internal.Append("`n`n") }
                        $block = "**[thinking]**`n$(([string]$record.text).TrimEnd())"
                        [void]$segment.Internal.Append((script:Quote-ChatMarkdownBlock $block))
                    }
                }
                'response'
                {
                    $text = ([string]$record.text).TrimEnd()
                    if ([string]::IsNullOrWhiteSpace($text)) { continue }
                    if ([string]$record.phase -eq 'commentary')
                    {
                        if (-not $excludeSet.Contains('commentary'))
                        {
                            if ($segment.Commentary.Length -gt 0) { [void]$segment.Commentary.Append("`n`n") }
                            if ($Format -eq 'House')
                            {
                                $block = "**[commentary]**`n$text"
                                [void]$segment.Commentary.Append((script:Quote-ChatMarkdownBlock $block))
                            }
                            else { [void]$segment.Commentary.Append($text) }
                        }
                    }
                    else
                    {
                        if ($segment.FinalResponse.Length -gt 0) { [void]$segment.FinalResponse.Append("`n`n") }
                        [void]$segment.FinalResponse.Append($text)
                    }
                }
                'tool_call'
                {
                    if (-not $excludeSet.Contains('tool-calls'))
                    {
                        $toolMd = script:Get-ChatToolCallMarkdown `
                            -Record $record `
                            -ExcludeSet $excludeSet `
                            -MaxToolInputLength $MaxToolInputLength `
                            -Format $Format
                        if ($segment.Internal.Length -gt 0) { [void]$segment.Internal.Append("`n`n") }
                        [void]$segment.Internal.Append($toolMd)
                    }
                }
                'subagent'
                {
                    if (-not $excludeSet.Contains('subagents'))
                    {
                        [void]$agentTurns.Add($record)
                    }
                }
            }
        }

        # Finalise each segment: internal blocks, commentary, final reply.
        [bool]$hasRenderable = ($null -ne $promptText) -or ($agentTurns.Count -gt 0)
        foreach ($seg in $segments)
        {
            $seg.InternalText = $seg.Internal.ToString().Trim()
            $seg.CommentaryText = $seg.Commentary.ToString().Trim()
            $seg.FinalText = $seg.FinalResponse.ToString().Trim()
            $assistant = [System.Text.StringBuilder]::new()
            foreach ($piece in @($seg.InternalText, $seg.CommentaryText, $seg.FinalText))
            {
                if (-not [string]::IsNullOrWhiteSpace($piece))
                {
                    if ($assistant.Length -gt 0) { [void]$assistant.Append("`n`n") }
                    [void]$assistant.Append($piece)
                }
            }
            $seg.AssistantText = $assistant.ToString().Trim()
            if ($seg.Interjection -or $seg.AssistantText.Length -gt 0) { $hasRenderable = $true }
        }

        if (-not $hasRenderable) { continue }

        $exchangeCount++
        if (-not $excludeSet.Contains('exchange-markers') -and $exchange._xid)
        {
            [void]$doc.Append("<!-- xid: $($exchange._xid) -->`n`n")
        }

        switch ($Format)
        {
            'Diarized'
            {
                if ($promptText)
                {
                    $label = if ($userLabel) { $userLabel } else { 'Human' }
                    $speaker = if (-not $excludeSet.Contains('timestamps') -and
                        $exchange._exchange_start)
                    {
                        "**$label** · $($exchange._exchange_start)"
                    }
                    else { "**$label**" }
                    [void]$doc.Append("---`n`n$speaker`n`n$promptText`n`n")
                }
                foreach ($seg in $segments)
                {
                    if ($seg.Interjection)
                    {
                        $label = if ($userLabel) { $userLabel } else { 'Human' }
                        $speaker = if (-not $excludeSet.Contains('timestamps') -and $seg.Timestamp)
                        { "**$label** (mid-turn) · $($seg.Timestamp)" } else { "**$label** (mid-turn)" }
                        [void]$doc.Append("---`n`n$speaker`n`n$($seg.Interjection)`n`n")
                    }
                    if ($seg.AssistantText)
                    {
                        [void]$doc.Append("---`n`n**$AssistantLabel**`n`n$($seg.AssistantText)`n`n")
                    }
                }
            }
            'Dialogue'
            {
                $label = if ($userLabel) { $userLabel } else { 'User' }
                if ($promptText)
                {
                    [void]$doc.Append("---`n`n${label}:`n`n$promptText`n`n")
                }
                foreach ($seg in $segments)
                {
                    if ($seg.Interjection)
                    {
                        [void]$doc.Append("---`n`n$label (mid-turn):`n`n$($seg.Interjection)`n`n")
                    }
                    if ($seg.AssistantText)
                    {
                        [void]$doc.Append("---`n`n${AssistantLabel}:`n`n$($seg.AssistantText)`n`n")
                    }
                }
            }
            'Structural'
            {
                if ($promptText)
                {
                    if (-not $firstExchange) { [void]$doc.Append("---`n`n") }
                    [void]$doc.Append("# $promptText`n`n")
                }
                foreach ($seg in $segments)
                {
                    if ($seg.Interjection)
                    {
                        $label = if ($userLabel) { $userLabel } else { 'Human' }
                        [void]$doc.Append((script:Quote-ChatMarkdownBlock (
                                    "**$label (mid-turn)**`n`n$($seg.Interjection)")) + "`n`n")
                    }
                    if ($seg.AssistantText) { [void]$doc.Append("$($seg.AssistantText)`n`n") }
                }
            }
            'House'
            {
                if ($promptText)
                {
                    if (-not $firstExchange) { [void]$doc.Append("---`n`n") }
                    [void]$doc.Append("# $promptText`n`n")
                }
                # Earlier segments render in full; the last one's reply is
                # labelled as the final response.
                $lastSegment = $segments.Count - 1
                for ($si = 0; $si -le $lastSegment; $si++)
                {
                    $seg = $segments[$si]
                    if ($seg.Interjection)
                    {
                        $label = if ($userLabel) { $userLabel } else { 'Human' }
                        [void]$doc.Append((script:Quote-ChatMarkdownBlock (
                                    "**$label (mid-turn)**`n`n$($seg.Interjection)")) + "`n`n")
                    }
                    if ($seg.InternalText) { [void]$doc.Append("$($seg.InternalText)`n`n") }
                    if ($seg.CommentaryText) { [void]$doc.Append("$($seg.CommentaryText)`n`n") }
                    if ($seg.FinalText)
                    {
                        if ($si -eq $lastSegment)
                        {
                            [void]$doc.Append("**Final response**`n`n$($seg.FinalText)`n`n")
                        }
                        else { [void]$doc.Append("$($seg.FinalText)`n`n") }
                    }
                }
            }
        }

        foreach ($agent in $agentTurns)
        {
            $details = @(
                [string]$agent._agenttype,
                [string]$agent._agentdesc,
                [string]$agent._agentid
            ) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
            [void]$doc.Append('*Agent activity')
            if ($details.Count -gt 0) { [void]$doc.Append(" ($($details -join ' · '))") }
            [void]$doc.Append("*`n`n")
        }

        $firstExchange = $false
    }

    $frontmatter = script:Get-ChatMarkdownFrontmatter `
        -Format $Format `
        -Exclude $Exclude `
        -Provider $Provider `
        -SessionId $sessionId `
        -ThreadId $threadId `
        -IdentityKind $IdentityKind `
        -Models $models `
        -ExchangeCount $exchangeCount `
        -UserLabel $userLabel
    $markdown = $frontmatter + $doc.ToString().TrimEnd() + "`n"
    if ($NormalizeWhitespace)
    {
        $markdown = Format-ChatExportMarkdown -Markdown $markdown
    }
    if ($OutputPath)
    {
        $outputDir = [System.IO.Path]::GetDirectoryName($OutputPath)
        if ($outputDir) { [void][System.IO.Directory]::CreateDirectory($outputDir) }
        Write-ChatExportText `
            -Path $OutputPath `
            -Text $markdown `
            -OutputEncoding $OutputEncoding
        return
    }
    return $markdown
}
