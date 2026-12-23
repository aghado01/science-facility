# codex-jso-jackson.ps1 — Codex rollout ingest and exchange-envelope IR
#
# Minimal pipeline:
#   rollout JSONL -> stable snapshot -> exchange envelopes JSONL + .jidx
#
# Provider-specific rollout resolution and parsing live here. Generic JSONL
# snapshot, exchange I/O, run/path, and frozen-source contracts live in shared.

$ErrorActionPreference = 'Stop'

. "$PSScriptRoot\..\shared\jsonl.ps1"
# Claude Code's harness text rules, for conversations imported into Codex.
. "$PSScriptRoot\..\claude-export\claude-harness.ps1"

function Get-CodexHome
{
    [CmdletBinding()]
    param([string]$CodexHome)

    if ([string]::IsNullOrWhiteSpace($CodexHome))
    {
        $CodexHome = $env:CODEX_HOME
    }
    if ([string]::IsNullOrWhiteSpace($CodexHome))
    {
        $profileRoot = [Environment]::GetFolderPath(
            [Environment+SpecialFolder]::UserProfile)
        $CodexHome = [System.IO.Path]::Combine($profileRoot, '.codex')
    }

    return [System.IO.Path]::GetFullPath($CodexHome)
}

function script:ConvertTo-CodexIsoTimestamp
{
    param([object]$Value)

    if ($null -eq $Value) { return $null }
    if ($Value -is [datetime])
    {
        return $Value.ToUniversalTime().ToString('o')
    }
    if ($Value -is [datetimeoffset])
    {
        return $Value.ToUniversalTime().ToString('o')
    }

    $text = [string]$Value
    [datetimeoffset]$parsed = [datetimeoffset]::MinValue
    if ([datetimeoffset]::TryParse(
            $text,
            [Globalization.CultureInfo]::InvariantCulture,
            [Globalization.DateTimeStyles]::AssumeUniversal,
            [ref]$parsed))
    {
        return $parsed.ToUniversalTime().ToString('o')
    }
    return $text
}

function script:ConvertFrom-CodexJsonString
{
    param([object]$Value)

    return ConvertFrom-ChatJsonString -Value $Value
}

function script:Get-CodexInjectedReason
{
    # Why a user-role content block was injected by the client, or $null when
    # it is the user's own. Provenance decides first, then content_item_kinds.
    # The reason is the specific content kind when known (for example
    # agents_md.instructions, environments.environment_context), else the
    # provenance type. Never classify by a prefix a user might type.
    param(
        [object]$Metadata,
        [int]$Index
    )

    if (-not $Metadata) { return $null }
    $origin = [string]@($Metadata.content_item_metadata)[$Index].provenance.type
    $kind = [string]@($Metadata.content_item_kinds)[$Index]
    $injected = if ($origin -and $origin -ne 'unknown') { $origin -ne 'user' }
        else { $kind -and $kind -ne 'unknown' -and $kind -notlike 'user.*' }
    if (-not $injected) { return $null }
    if ($kind -and $kind -ne 'unknown') { return $kind }
    return $origin
}

function script:Get-CodexInjectedBlocks
{
    # The client-injected text blocks of a user-role message, each with its
    # reason. These become synthetic records; Get-CodexMessageText returns
    # the remaining, human text.
    param([object]$Payload)

    $metadata = $Payload.internal_chat_message_metadata_passthrough
    if ($Payload.role -ne 'user' -or -not $metadata) { return }
    $index = -1
    foreach ($block in @($Payload.content))
    {
        $index++
        if ($null -eq $block -or $block.type -notin 'input_text', 'output_text', 'text') { continue }
        $reason = script:Get-CodexInjectedReason -Metadata $metadata -Index $index
        if (-not $reason -or [string]::IsNullOrWhiteSpace([string]$block.text)) { continue }
        [pscustomobject]@{ Reason = $reason; Text = ([string]$block.text).TrimEnd() }
    }
}

function script:Get-CodexMessageText
{
    param([object]$Payload)

    # Desktop can inject user-role context after turn_context and even
    # after a genuine prompt. Those blocks are left out here and kept as
    # synthetic records (Get-CodexInjectedBlocks).
    $metadata = $Payload.internal_chat_message_metadata_passthrough
    $index = -1
    $filtered = $false
    $text = [Text.StringBuilder]::new()
    $previousWasText = $false
    foreach ($block in @($Payload.content))
    {
        $index++
        if ($null -eq $block) { continue }
        if ($Payload.role -eq 'user' -and
            (script:Get-CodexInjectedReason -Metadata $metadata -Index $index))
        {
            $filtered = $true
            continue
        }
        $isText = $block.type -in 'input_text', 'output_text', 'text'
        $part = switch ([string]$block.type)
        {
            { $isText } { [string]$block.text }
            { $_ -in @('local_image', 'localImage') }
            {
                if ($block.path) { "[local image: $($block.path)]" }
            }
            { $_ -in @('input_image', 'image', 'image_url') } { '[image]' }
        }
        if ([string]::IsNullOrEmpty($part)) { continue }
        # Long prompts can be split mid-word. Only insert separators around
        # images or between distinct assistant blocks.
        if ($text.Length -and -not ($Payload.role -eq 'user' -and $previousWasText -and $isText))
        {
            [void]$text.Append("`n`n")
        }
        [void]$text.Append($part)
        $previousWasText = $isText
    }

    if ($text.Length -eq 0 -and -not $filtered -and
        -not [string]::IsNullOrWhiteSpace([string]$Payload.message))
    {
        return ([string]$Payload.message).TrimEnd()
    }
    return $text.ToString().TrimEnd()
}

function script:Get-CodexReasoningText
{
    param([object]$Payload)

    $parts = [System.Collections.Generic.List[string]]::new()
    foreach ($summary in @($Payload.summary))
    {
        if ($null -ne $summary -and
            -not [string]::IsNullOrWhiteSpace([string]$summary.text))
        {
            [void]$parts.Add(([string]$summary.text).TrimEnd())
        }
    }
    foreach ($content in @($Payload.content))
    {
        if ($null -ne $content -and
            -not [string]::IsNullOrWhiteSpace([string]$content.text))
        {
            [void]$parts.Add(([string]$content.text).TrimEnd())
        }
    }
    return ($parts -join "`n`n")
}

function script:Open-CodexRolloutStream
{
    param([string]$Path)

    # history_base offsets refer to the original JSONL, even after archiving.
    # The shared opener streams .zst rollouts decoded in place (.NET 11's
    # decoder, or Python 3.14's compression.zstd on older runtimes).
    return Open-ChatSourceStream -Path $Path
}

function script:Get-CodexSessionMeta
{
    param(
        [Parameter(Mandatory)]
        [string]$Path
    )

    $encoding = [System.Text.UTF8Encoding]::new($false)
    $fs = script:Open-CodexRolloutStream $Path
    $sr = [System.IO.StreamReader]::new($fs, $encoding)
    try
    {
        while ($null -ne ($line = $sr.ReadLine()))
        {
            if ([string]::IsNullOrWhiteSpace($line)) { continue }
            $record = $line | ConvertFrom-Json -Depth 100
            if ($record.type -eq 'session_meta') { return $record.payload }
            break
        }
    }
    finally
    {
        $sr.Dispose()
        $fs.Dispose()
    }
    return $null
}

function script:ConvertTo-CodexNonNegativeInt64
{
    param(
        [object]$Value,
        [Parameter(Mandatory)]
        [string]$Label
    )

    $text = if ($null -eq $Value)
    {
        ''
    }
    else
    {
        [Convert]::ToString($Value, [Globalization.CultureInfo]::InvariantCulture)
    }
    [long]$parsed = 0
    $valid = [long]::TryParse(
        $text,
        [Globalization.NumberStyles]::Integer,
        [Globalization.CultureInfo]::InvariantCulture,
        [ref]$parsed)
    if (-not $valid -or $parsed -lt 0)
    {
        throw "$Label must be a non-negative 64-bit integer; got '$text'."
    }
    return $parsed
}

function script:Get-CodexJsonlNewlineStats
{
    param(
        [Parameter(Mandatory)]
        [string]$Path,

        [AllowNull()]
        [Nullable[long]]$ByteLength = $null
    )

    $fs = script:Open-CodexRolloutStream $Path
    try
    {
        # Freeze the initial length for live files. Compressed streams have
        # no seekable length, so count decoded bytes up to EOF or the cutoff.
        $toEnd = -not $fs.CanSeek -and $null -eq $ByteLength
        [long]$scanLength = if ($null -ne $ByteLength) { $ByteLength }
            elseif ($toEnd) { [long]::MaxValue }
            else { $fs.Length }
        if ($fs.CanSeek -and $scanLength -gt $fs.Length)
        {
            throw ("Codex rollout span requests $scanLength bytes, but the source " +
                "contains only $($fs.Length) bytes: $Path")
        }

        [byte[]]$buffer = [byte[]]::new(1048576)
        [long]$remaining = $scanLength
        [long]$scanned = 0
        [long]$newlineCount = 0
        [long]$previousNewlineOffset = 0
        [long]$lastNewlineOffset = 0
        [int]$lastByte = -1

        while ($remaining -gt 0)
        {
            $wanted = [int][Math]::Min([long]$buffer.Length, $remaining)
            $read = $fs.Read($buffer, 0, $wanted)
            if ($read -le 0)
            {
                if ($toEnd) { break }
                throw "Codex rollout changed while reading its byte span: $Path"
            }

            $searchFrom = 0
            while ($searchFrom -lt $read)
            {
                $index = [Array]::IndexOf[byte](
                    $buffer, [byte]0x0A, $searchFrom, $read - $searchFrom)
                if ($index -lt 0) { break }
                $previousNewlineOffset = $lastNewlineOffset
                $lastNewlineOffset = $scanned + $index + 1
                $newlineCount++
                $searchFrom = $index + 1
            }

            $lastByte = [int]$buffer[$read - 1]
            $scanned += $read
            $remaining -= $read
        }

        return [pscustomobject]@{
            SourceLength          = $scanned
            ScannedByteLength     = $scanned
            NewlineCount          = $newlineCount
            PreviousNewlineOffset = $previousNewlineOffset
            LastNewlineOffset     = $lastNewlineOffset
            LastByte              = $lastByte
        }
    }
    finally { $fs.Dispose() }
}

function script:Read-CodexByteRange
{
    param(
        [Parameter(Mandatory)]
        [string]$Path,

        [Parameter(Mandatory)]
        [long]$Offset,

        [Parameter(Mandatory)]
        [long]$Length
    )

    if ($Length -gt [int]::MaxValue)
    {
        throw "Codex JSONL record exceeds the supported in-memory size: $Length bytes."
    }

    $fs = script:Open-CodexRolloutStream $Path
    try
    {
        if ($fs.CanSeek)
        {
            $fs.Position = $Offset
        }
        else
        {
            script:Copy-CodexStreamPrefix -Source $fs -Destination ([IO.Stream]::Null) -ByteLength $Offset
        }
        [byte[]]$bytes = [byte[]]::new([int]$Length)
        $readTotal = 0
        while ($readTotal -lt $bytes.Length)
        {
            $read = $fs.Read($bytes, $readTotal, $bytes.Length - $readTotal)
            if ($read -le 0)
            {
                throw "Codex rollout changed while reading its final record: $Path"
            }
            $readTotal += $read
        }
        return $bytes
    }
    finally { $fs.Dispose() }
}

function script:Get-CodexJsonlExtent
{
    param(
        [Parameter(Mandatory)]
        [string]$Path
    )

    $stats = script:Get-CodexJsonlNewlineStats -Path $Path
    if ($stats.SourceLength -eq 0)
    {
        return [pscustomobject]@{
            SourceLength             = [long]0
            CompleteByteLength       = [long]0
            RecordCount              = [long]0
            NeedsTerminatingNewline  = $false
            TailDropped              = $false
        }
    }

    $endsWithNewline = $stats.LastNewlineOffset -eq $stats.SourceLength
    [long]$recordStart = if ($endsWithNewline)
    {
        $stats.PreviousNewlineOffset
    }
    else
    {
        $stats.LastNewlineOffset
    }
    [long]$recordEnd = if ($endsWithNewline)
    {
        $stats.SourceLength - 1
    }
    else
    {
        $stats.SourceLength
    }
    [long]$recordLength = $recordEnd - $recordStart
    $recordBytes = script:Read-CodexByteRange `
        -Path $Path -Offset $recordStart -Length $recordLength
    $encoding = [System.Text.UTF8Encoding]::new($false, $true)
    try
    {
        $recordText = $encoding.GetString($recordBytes).Trim()
    }
    catch
    {
        $recordText = $null
    }

    $validFinalRecord = $false
    if (-not [string]::IsNullOrWhiteSpace($recordText))
    {
        try
        {
            $document = [System.Text.Json.JsonDocument]::Parse($recordText)
            $document.Dispose()
            $validFinalRecord = $true
        }
        catch { $validFinalRecord = $false }
    }

    if ($validFinalRecord)
    {
        return [pscustomobject]@{
            SourceLength             = [long]$stats.SourceLength
            CompleteByteLength       = [long]$stats.SourceLength
            RecordCount              = [long]($stats.NewlineCount + $(if ($endsWithNewline) { 0 } else { 1 }))
            NeedsTerminatingNewline  = -not $endsWithNewline
            TailDropped              = $false
        }
    }

    [long]$completeLength = $recordStart
    [long]$completeRecords = if ($endsWithNewline)
    {
        [Math]::Max(0, $stats.NewlineCount - 1)
    }
    else
    {
        $stats.NewlineCount
    }
    return [pscustomobject]@{
        SourceLength             = [long]$stats.SourceLength
        CompleteByteLength       = $completeLength
        RecordCount              = $completeRecords
        NeedsTerminatingNewline  = $false
        TailDropped              = -not [string]::IsNullOrWhiteSpace($recordText)
    }
}

function script:Get-CodexPrefixInfo
{
    param(
        [Parameter(Mandatory)]
        [string]$Path,

        [Parameter(Mandatory)]
        [long]$ByteLength
    )

    $stats = script:Get-CodexJsonlNewlineStats -Path $Path -ByteLength $ByteLength
    if ($ByteLength -gt 0 -and $stats.LastByte -ne 0x0A)
    {
        throw ("Codex history_base byte offset $ByteLength does not end on a " +
            "JSONL record boundary: $Path")
    }
    return [pscustomobject]@{
        ByteLength  = $ByteLength
        RecordCount = [long]$stats.NewlineCount
    }
}

$script:CodexUuidAtom = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'

function script:Get-CodexPhysicalSegmentId
{
    param(
        [Parameter(Mandatory)]
        [string]$Path,

        [Parameter(Mandatory)]
        [string]$ThreadId
    )

    $uuidAtom = $script:CodexUuidAtom
    $escapedThreadId = [regex]::Escape($ThreadId)
    $match = [regex]::Match(
        [System.IO.Path]::GetFileName($Path),
        "-$escapedThreadId(?:_(?<segment>$uuidAtom))?\.jsonl(?:\.zst)?$",
        [Text.RegularExpressions.RegexOptions]::IgnoreCase)
    if (-not $match.Success) { return $null }
    if ($match.Groups['segment'].Success)
    {
        return $match.Groups['segment'].Value.ToLowerInvariant()
    }
    return $ThreadId.ToLowerInvariant()
}

function script:Get-CodexRolloutCandidates
{
    param(
        [string]$ThreadId,
        [string]$ResolvedHome,
        [string]$PhysicalId
    )

    $uuidPattern = "^${script:CodexUuidAtom}$"
    if ($ThreadId -notmatch $uuidPattern)
    {
        throw "Malformed Codex thread id: '$ThreadId'. Expected an 8-4-4-4-12 UUID."
    }
    $ThreadId = $ThreadId.ToLowerInvariant()
    $sessionsDir = [System.IO.Path]::Combine($resolvedHome, 'sessions')
    $archivedDir = [System.IO.Path]::Combine($resolvedHome, 'archived_sessions')
    $pattern = "*-$ThreadId*.jsonl*"
    $hits = [System.Collections.Generic.HashSet[string]]::new(
        [StringComparer]::OrdinalIgnoreCase)

    if ([System.IO.Directory]::Exists($sessionsDir))
    {
        foreach ($path in [System.IO.Directory]::GetFiles(
                $sessionsDir, $pattern, [System.IO.SearchOption]::AllDirectories))
        {
            [void]$hits.Add([System.IO.Path]::GetFullPath($path))
        }
    }
    if ([System.IO.Directory]::Exists($archivedDir))
    {
        foreach ($path in [System.IO.Directory]::GetFiles(
                $archivedDir, $pattern, [System.IO.SearchOption]::TopDirectoryOnly))
        {
            [void]$hits.Add([System.IO.Path]::GetFullPath($path))
        }
    }

    $archivedPrefix = [System.IO.Path]::GetFullPath($archivedDir).TrimEnd(
        [System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
    $candidates = [System.Collections.Generic.List[object]]::new()
    foreach ($path in @($hits | Sort-Object))
    {
        $segmentId = script:Get-CodexPhysicalSegmentId -Path $path -ThreadId $ThreadId
        if ([string]::IsNullOrWhiteSpace($segmentId)) { continue }
        if ($PhysicalId -and $segmentId -ne $PhysicalId) { continue }

        $meta = script:Get-CodexSessionMeta -Path $path
        if ($null -eq $meta)
        {
            throw "The rollout has no leading session_meta record: $path"
        }
        if ([string]$meta.id -ne $ThreadId)
        {
            throw "Rollout metadata id '$($meta.id)' does not match requested thread '$ThreadId': $path"
        }

        $predecessorId = $null
        [long]$baseOrdinal = 0
        [long]$baseByteOffset = 0
        if ($null -ne $meta.history_base)
        {
            $history = $meta.history_base
            $required = @('thread_id', 'end_ordinal_exclusive', 'end_byte_offset')
            foreach ($propertyName in $required)
            {
                if ($history.PSObject.Properties.Name -notcontains $propertyName)
                {
                    throw "Codex history_base is missing '$propertyName': $path"
                }
            }
            $predecessorId = ([string]$history.thread_id).ToLowerInvariant()
            if ($predecessorId -notmatch $uuidPattern)
            {
                throw "Codex history_base.thread_id is malformed in $path."
            }
            $baseOrdinal = script:ConvertTo-CodexNonNegativeInt64 `
                -Value $history.end_ordinal_exclusive `
                -Label "history_base.end_ordinal_exclusive in $path"
            $baseByteOffset = script:ConvertTo-CodexNonNegativeInt64 `
                -Value $history.end_byte_offset `
                -Label "history_base.end_byte_offset in $path"
        }

        $extent = script:Get-CodexJsonlExtent -Path $path
        [void]$candidates.Add([pscustomobject]@{
            ThreadId              = $ThreadId
            SegmentId             = $segmentId
            Path                  = $path
            IsArchived            = [System.IO.Path]::GetFullPath($path).StartsWith(
                $archivedPrefix, [StringComparison]::OrdinalIgnoreCase)
            Meta                  = $meta
            PredecessorSegmentId  = $predecessorId
            BaseOrdinal           = $baseOrdinal
            BaseByteOffset        = $baseByteOffset
            EffectiveEndOrdinal   = $baseOrdinal + [long]$extent.RecordCount
            Extent                = $extent
        })
    }

    return $candidates.ToArray()
}

function Resolve-CodexThreadPath
{
    <#
    .SYNOPSIS
        Resolve a logical Codex thread into its canonical rollout-segment chain.
    .DESCRIPTION
        A child session_meta.history_base names its predecessor and the exact
        byte prefix retained from it. Follow those links backward, validate
        every prefix/ordinal boundary and return the selected leaf and spans.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$ThreadId,
        [string]$CodexHome,
        [string]$LeafSegmentId
    )

    if (-not [string]::IsNullOrWhiteSpace($LeafSegmentId) -and
        $LeafSegmentId -notmatch "^${script:CodexUuidAtom}$")
    {
        throw "Malformed Codex leaf segment id: '$LeafSegmentId'. Expected an 8-4-4-4-12 UUID."
    }
    $ThreadId = $ThreadId.ToLowerInvariant()
    $resolvedHome = Get-CodexHome -CodexHome $CodexHome
    $candidates = @(script:Get-CodexRolloutCandidates -ThreadId $ThreadId -ResolvedHome $resolvedHome)
    if ($candidates.Count -eq 0)
    {
        throw "No Codex rollout found for thread $ThreadId under $resolvedHome."
    }

    $candidateById = [System.Collections.Generic.Dictionary[string, object]]::new(
        [StringComparer]::OrdinalIgnoreCase)
    foreach ($candidate in $candidates)
    {
        if ($candidateById.ContainsKey($candidate.SegmentId))
        {
            throw ("Duplicate Codex physical segment id '$($candidate.SegmentId)':`n  " +
                "$($candidateById[$candidate.SegmentId].Path)`n  $($candidate.Path)")
        }
        $candidateById.Add($candidate.SegmentId, $candidate)
    }

    $referencedIds = [System.Collections.Generic.HashSet[string]]::new(
        [StringComparer]::OrdinalIgnoreCase)
    foreach ($candidate in $candidates)
    {
        if (-not [string]::IsNullOrWhiteSpace($candidate.PredecessorSegmentId))
        {
            [void]$referencedIds.Add($candidate.PredecessorSegmentId)
        }
    }
    $leaves = @($candidates | Where-Object {
            -not $referencedIds.Contains($_.SegmentId)
        })
    if ($leaves.Count -eq 0)
    {
        throw "Codex rollout graph for thread $ThreadId has no leaf; the history_base links contain a cycle."
    }

    $selected = $null
    $selectionReason = $null
    if (-not [string]::IsNullOrWhiteSpace($LeafSegmentId))
    {
        $matches = @($leaves | Where-Object { $_.SegmentId -eq $LeafSegmentId })
        if ($matches.Count -ne 1)
        {
            throw "Codex leaf segment '$LeafSegmentId' was not found among the leaves for thread $ThreadId."
        }
        $selected = $matches[0]
        $selectionReason = 'explicit-leaf-segment-id'
    }
    elseif ($leaves.Count -eq 1)
    {
        $selected = $leaves[0]
        $selectionReason = 'unique-graph-leaf'
    }
    else
    {
        [long]$maximumOrdinal = ($leaves |
            Measure-Object -Property EffectiveEndOrdinal -Maximum).Maximum
        $maximumLeaves = @($leaves | Where-Object {
                $_.EffectiveEndOrdinal -eq $maximumOrdinal
            })
        if ($maximumLeaves.Count -ne 1)
        {
            $descriptions = $maximumLeaves | ForEach-Object {
                "segment=$($_.SegmentId) ordinal=$($_.EffectiveEndOrdinal) path=$($_.Path)"
            }
            throw ("Ambiguous Codex thread $ThreadId; multiple leaves end at cumulative " +
                "ordinal $maximumOrdinal. Supply -LeafSegmentId explicitly:`n  " +
                ($descriptions -join "`n  "))
        }
        $selected = $maximumLeaves[0]
        $selectionReason = 'greatest-cumulative-ordinal'
    }

    $reverseChain = [System.Collections.Generic.List[object]]::new()
    $visited = [System.Collections.Generic.HashSet[string]]::new(
        [StringComparer]::OrdinalIgnoreCase)
    $cursor = $selected
    while ($null -ne $cursor)
    {
        if (-not $visited.Add($cursor.SegmentId))
        {
            throw "Cycle detected while resolving Codex physical segment '$($cursor.SegmentId)'."
        }
        [void]$reverseChain.Add($cursor)
        if ([string]::IsNullOrWhiteSpace($cursor.PredecessorSegmentId)) { break }
        # A fork can retain a prefix of a different logical thread. Only
        # follow its declared parent, never include other parent leaves in
        # selection, and never infer ancestry from forked_from_id alone.
        if (-not $candidateById.ContainsKey($cursor.PredecessorSegmentId) -and
            ($cursor.Meta.forked_from_id -or $cursor.ThreadId -ne $ThreadId))
        {
            $parentId = $cursor.ThreadId
            if ($cursor.Meta.forked_from_id)
            {
                $forkOrdinal = script:ConvertTo-CodexNonNegativeInt64 `
                    -Value $cursor.Meta.forked_from_ordinal_exclusive -Label 'forked_from_ordinal_exclusive'
                if ($forkOrdinal -ne $cursor.BaseOrdinal)
                {
                    throw "Codex fork ordinal mismatch at segment '$($cursor.SegmentId)'."
                }
                $parentId = [string]$cursor.Meta.forked_from_id
            }
            foreach ($parent in @(script:Get-CodexRolloutCandidates `
                    -ThreadId $parentId -ResolvedHome $resolvedHome -PhysicalId $cursor.PredecessorSegmentId))
            {
                if ($candidateById.ContainsKey($parent.SegmentId))
                {
                    throw "Duplicate Codex physical segment id '$($parent.SegmentId)' in fork history."
                }
                $candidateById.Add($parent.SegmentId, $parent)
            }
        }
        if (-not $candidateById.ContainsKey($cursor.PredecessorSegmentId))
        {
            throw ("Codex physical segment '$($cursor.SegmentId)' references missing " +
                "predecessor '$($cursor.PredecessorSegmentId)'.")
        }
        $cursor = $candidateById[$cursor.PredecessorSegmentId]
    }
    $chain = $reverseChain.ToArray()
    [Array]::Reverse($chain)

    $spans = [System.Collections.Generic.List[object]]::new()
    [long]$cumulativeOrdinal = 0
    for ($index = 0; $index -lt $chain.Count; $index++)
    {
        $segment = $chain[$index]
        if ([long]$segment.BaseOrdinal -ne $cumulativeOrdinal)
        {
            throw ("Codex cumulative ordinal mismatch at segment '$($segment.SegmentId)': " +
                "history_base declares $($segment.BaseOrdinal), reconstructed $cumulativeOrdinal.")
        }

        $isLeaf = $index -eq ($chain.Count - 1)
        if ($isLeaf)
        {
            $includedByteLength = [long]$segment.Extent.CompleteByteLength
            $includedRecordCount = [long]$segment.Extent.RecordCount
            $needsTerminatingNewline = [bool]$segment.Extent.NeedsTerminatingNewline
            $tailDropped = [bool]$segment.Extent.TailDropped
        }
        else
        {
            $child = $chain[$index + 1]
            $prefix = script:Get-CodexPrefixInfo `
                -Path $segment.Path `
                -ByteLength ([long]$child.BaseByteOffset)
            $includedByteLength = [long]$prefix.ByteLength
            $includedRecordCount = [long]$prefix.RecordCount
            $needsTerminatingNewline = $false
            $tailDropped = $false
            [long]$expectedLocalRecords = [long]$child.BaseOrdinal - $cumulativeOrdinal
            if ($includedRecordCount -ne $expectedLocalRecords)
            {
                throw ("Codex history_base ordinal mismatch between '$($segment.SegmentId)' " +
                    "and '$($child.SegmentId)': byte prefix contains $includedRecordCount " +
                    "records, metadata declares $expectedLocalRecords.")
            }
        }

        [long]$discardedRecords = [Math]::Max(
            0, [long]$segment.Extent.RecordCount - $includedRecordCount)
        [long]$discardedBytes = [Math]::Max(
            0, [long]$segment.Extent.SourceLength - $includedByteLength)
        [void]$spans.Add([pscustomobject]@{
            SegmentId               = $segment.SegmentId
            Path                    = $segment.Path
            IsArchived              = $segment.IsArchived
            IsLeaf                  = $isLeaf
            PredecessorSegmentId    = $segment.PredecessorSegmentId
            BaseOrdinal             = [long]$segment.BaseOrdinal
            IncludedByteLength      = $includedByteLength
            IncludedRecordCount     = $includedRecordCount
            EffectiveEndOrdinal     = $cumulativeOrdinal + $includedRecordCount
            SourceByteLength        = [long]$segment.Extent.SourceLength
            SourceRecordCount       = [long]$segment.Extent.RecordCount
            DiscardedByteCount      = $discardedBytes
            DiscardedRecordCount    = $discardedRecords
            NeedsTerminatingNewline = $needsTerminatingNewline
            TailDropped             = $tailDropped
            CliVersion              = [string]$segment.Meta.cli_version
        })
        $cumulativeOrdinal += $includedRecordCount
    }

    $selectedMeta = $selected.Meta
    return [pscustomobject]@{
        ThreadId          = $ThreadId
        RolloutPath       = $selected.Path
        RolloutPaths      = @($spans | ForEach-Object { $_.Path })
        IsArchived        = $selected.IsArchived
        CodexHome         = $resolvedHome
        CreatedAt         = script:ConvertTo-CodexIsoTimestamp $selectedMeta.timestamp
        Cwd               = [string]$selectedMeta.cwd
        Originator        = [string]$selectedMeta.originator
        CliVersion        = [string]$selectedMeta.cli_version
        ModelProvider     = [string]$selectedMeta.model_provider
        Source            = $selectedMeta.source
        SessionId         = [string]$selectedMeta.session_id
        ThreadSource      = [string]$selectedMeta.thread_source
        CandidateCount    = $candidateById.Count
        SegmentCount      = $spans.Count
        Fragmented        = $spans.Count -gt 1
        SelectedSegmentId = $selected.SegmentId
        SelectionReason   = $selectionReason
        EffectiveRecords  = $cumulativeOrdinal
        Segments          = $spans.ToArray()
    }
}

function New-CodexJsonlSnapshot
{
    <#
    .SYNOPSIS
        Snapshot an actively appended Codex rollout and build its .jidx.
    .DESCRIPTION
        Codex keeps active rollouts open. This reader deliberately uses
        FileShare.ReadWrite|Delete, then drops an incomplete JSON tail if the
        snapshot races an in-progress append.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$SourcePath,

        [Parameter(Mandatory)]
        [string]$WorkingDir,

        [string]$FileName
    )

    if (-not [System.IO.File]::Exists($SourcePath))
    {
        throw "Codex rollout not found: $SourcePath"
    }
    return New-ChatJsonlSnapshot `
        -SourcePath $SourcePath `
        -WorkingDir $WorkingDir `
        -FileName $FileName
}

function script:Copy-CodexStreamPrefix
{
    param(
        [Parameter(Mandatory)]
        [System.IO.Stream]$Source,

        [Parameter(Mandatory)]
        [System.IO.Stream]$Destination,

        [Parameter(Mandatory)]
        [long]$ByteLength
    )

    [byte[]]$buffer = [byte[]]::new(1048576)
    [long]$remaining = $ByteLength
    while ($remaining -gt 0)
    {
        $wanted = [int][Math]::Min([long]$buffer.Length, $remaining)
        $read = $Source.Read($buffer, 0, $wanted)
        if ($read -le 0)
        {
            throw "Codex rollout ended before the requested $ByteLength bytes."
        }
        $Destination.Write($buffer, 0, $read)
        $remaining -= $read
    }
}

function New-CodexThreadSnapshot
{
    <#
    .SYNOPSIS
        Materialize one canonical JSONL snapshot from a resolved segment chain.
    .DESCRIPTION
        Ancestors contribute only the byte prefixes named by their children.
        The selected leaf contributes every complete record visible at snapshot
        time. The resulting file can be consumed by the existing exchange parser
        exactly like the earlier single-rollout snapshot.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [object]$Resolution,

        [Parameter(Mandatory)]
        [string]$WorkingDir,

        [string]$FileName
    )

    $segments = @($Resolution.Segments)
    if ($segments.Count -eq 0)
    {
        throw 'The Codex thread resolution contains no canonical segments.'
    }
    [void][System.IO.Directory]::CreateDirectory($WorkingDir)
    if ([string]::IsNullOrWhiteSpace($FileName))
    {
        $FileName = "rollout-$($Resolution.ThreadId).jsonl"
    }

    $snapshotPath = [System.IO.Path]::Combine($WorkingDir, $FileName)
    $indexPath = [System.IO.Path]::ChangeExtension($snapshotPath, '.jidx')
    $destination = [System.IO.FileStream]::new(
        $snapshotPath, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
    $materialized = [System.Collections.Generic.List[object]]::new()
    [long]$includedRecords = 0
    [long]$discardedRecords = 0
    [long]$discardedBytes = 0
    $tailDropped = $false

    try
    {
        for ($index = 0; $index -lt $segments.Count; $index++)
        {
            $segment = $segments[$index]
            if ([long]$segment.BaseOrdinal -ne $includedRecords)
            {
                throw ("Codex segment manifest changed before snapshot at " +
                    "'$($segment.SegmentId)': expected base ordinal $includedRecords, " +
                    "got $($segment.BaseOrdinal).")
            }

            $extent = script:Get-CodexJsonlExtent -Path $segment.Path
            if ([bool]$segment.IsLeaf)
            {
                [long]$byteLength = $extent.CompleteByteLength
                [long]$recordCount = $extent.RecordCount
                $needsTerminatingNewline = [bool]$extent.NeedsTerminatingNewline
                $segmentTailDropped = [bool]$extent.TailDropped
            }
            else
            {
                [long]$byteLength = $segment.IncludedByteLength
                $prefix = script:Get-CodexPrefixInfo `
                    -Path $segment.Path `
                    -ByteLength $byteLength
                [long]$recordCount = $prefix.RecordCount
                $needsTerminatingNewline = $false
                $segmentTailDropped = $false
                if ($recordCount -ne [long]$segment.IncludedRecordCount)
                {
                    throw ("Codex ancestor prefix changed before snapshot for " +
                        "'$($segment.SegmentId)'.")
                }
            }

            $source = script:Open-CodexRolloutStream $segment.Path
            try
            {
                script:Copy-CodexStreamPrefix -Source $source -Destination $destination -ByteLength $byteLength
            }
            finally { $source.Dispose() }
            if ($needsTerminatingNewline)
            {
                $destination.WriteByte(0x0A)
            }

            [long]$segmentDiscardedRecords = [Math]::Max(
                0, [long]$extent.RecordCount - $recordCount)
            [long]$segmentDiscardedBytes = [Math]::Max(
                0, [long]$extent.SourceLength - $byteLength)
            [void]$materialized.Add([pscustomobject]@{
                SegmentId               = $segment.SegmentId
                Path                    = $segment.Path
                IsArchived              = $segment.IsArchived
                IsLeaf                  = $segment.IsLeaf
                PredecessorSegmentId    = $segment.PredecessorSegmentId
                BaseOrdinal             = [long]$segment.BaseOrdinal
                IncludedByteLength      = $byteLength
                IncludedRecordCount     = $recordCount
                EffectiveEndOrdinal     = $includedRecords + $recordCount
                SourceByteLength        = [long]$extent.SourceLength
                SourceRecordCount       = [long]$extent.RecordCount
                DiscardedByteCount      = $segmentDiscardedBytes
                DiscardedRecordCount    = $segmentDiscardedRecords
                NeedsTerminatingNewline = $needsTerminatingNewline
                TailDropped             = $segmentTailDropped
                CliVersion              = $segment.CliVersion
            })

            $includedRecords += $recordCount
            $discardedRecords += $segmentDiscardedRecords
            $discardedBytes += $segmentDiscardedBytes
            if ([bool]$segment.IsLeaf) { $tailDropped = $segmentTailDropped }
        }
    }
    finally { $destination.Dispose() }

    $idx = [JsonlIndex]::Build($snapshotPath, $indexPath)
    if ([long]$idx.LineCount -ne $includedRecords)
    {
        throw ("Canonical Codex snapshot index contains $($idx.LineCount) records; " +
            "the segment manifest reconstructed $includedRecords.")
    }

    $result = [pscustomobject]@{
        SnapshotPath      = $snapshotPath
        IndexPath         = $indexPath
        LineCount         = [long]$idx.LineCount
        TailDropped       = $tailDropped
        SourcePath        = $Resolution.RolloutPath
        SourcePaths       = @($materialized | ForEach-Object { $_.Path })
        SourceCount       = $materialized.Count
        CandidateCount    = [int]$Resolution.CandidateCount
        SegmentCount      = $materialized.Count
        Fragmented        = $materialized.Count -gt 1
        SelectedSegmentId = [string]$Resolution.SelectedSegmentId
        SelectionReason   = [string]$Resolution.SelectionReason
        DiscardedRecords  = $discardedRecords
        DiscardedBytes    = $discardedBytes
        Segments          = $materialized.ToArray()
    }
    return Assert-ChatFrozenSourceContract -FrozenSource $result
}

function script:New-CodexToolCallAtomic
{
    param(
        [object]$Payload,
        [string]$Timestamp,
        [string]$TurnId,
        [System.Collections.Generic.Dictionary[string, object]]$OutputMap
    )

    $callId = [string]$Payload.call_id
    if ([string]::IsNullOrWhiteSpace($callId)) { $callId = [string]$Payload.id }

    $toolName = [string]$Payload.name
    if ([string]::IsNullOrWhiteSpace($toolName)) { $toolName = [string]$Payload.tool }
    if ([string]::IsNullOrWhiteSpace($toolName)) { $toolName = [string]$Payload.type }

    $toolInput = $null
    if ($Payload.PSObject.Properties.Name -contains 'arguments')
    {
        $toolInput = script:ConvertFrom-CodexJsonString $Payload.arguments
    }
    elseif ($Payload.PSObject.Properties.Name -contains 'input')
    {
        $toolInput = script:ConvertFrom-CodexJsonString $Payload.input
    }
    elseif ($Payload.PSObject.Properties.Name -contains 'query')
    {
        $toolInput = [ordered]@{ query = $Payload.query }
    }

    $response = $null
    if ($callId -and $OutputMap.ContainsKey($callId))
    {
        $matched = $OutputMap[$callId]
        $response = [ordered]@{
            tool_use_id = $callId
            _timestamp  = $matched.Timestamp
            content     = $matched.Content
        }
    }

    return [ordered]@{
        _type        = 'tool_call'
        _source_uuid = if ($Payload.id) { [string]$Payload.id } else { $callId }
        _timestamp   = $Timestamp
        _turn_id     = $TurnId
        tool_use_id  = $callId
        tool_name    = $toolName
        tool_kind    = [string]$Payload.type
        status       = [string]$Payload.status
        input        = $toolInput
        response     = $response
    }
}

function Get-CodexExchanges
{
    <#
    .SYNOPSIS
        Normalize a snapshot rollout into exchange-envelope objects.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$SnapshotPath,

        [Parameter(Mandatory)]
        [string]$ThreadId,

        [string]$UserLabel = 'Aipithicus'
    )

    if (-not [System.IO.File]::Exists($SnapshotPath))
    {
        throw "Snapshot not found: $SnapshotPath"
    }

    $outputMap = [System.Collections.Generic.Dictionary[string, object]]::new(
        [StringComparer]::Ordinal)
    $hasTurnContext = $false

    foreach ($line in [System.IO.File]::ReadLines($SnapshotPath))
    {
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        try { $record = $line | ConvertFrom-Json -Depth 100 } catch { continue }
        if ($record.type -eq 'turn_context')
        {
            $hasTurnContext = $true
            continue
        }
        if ($record.type -ne 'response_item') { continue }
        $payload = $record.payload
        if ($payload.type -notin @(
                'function_call_output', 'custom_tool_call_output', 'tool_search_output'))
        {
            continue
        }
        $callId = [string]$payload.call_id
        if ([string]::IsNullOrWhiteSpace($callId)) { continue }

        $content = if ($payload.PSObject.Properties.Name -contains 'output')
        {
            script:ConvertFrom-CodexJsonString $payload.output
        }
        elseif ($payload.PSObject.Properties.Name -contains 'content')
        {
            $payload.content
        }
        else { $payload }

        $outputMap[$callId] = [pscustomobject]@{
            Timestamp = script:ConvertTo-CodexIsoTimestamp $record.timestamp
            Content   = $content
        }
    }

    $meta = script:Get-CodexSessionMeta -Path $SnapshotPath
    $sessionDepth = 0
    try
    {
        if ($null -ne $meta.source.subagent.thread_spawn.depth)
        {
            $sessionDepth = [int]$meta.source.subagent.thread_spawn.depth
        }
    }
    catch { $sessionDepth = 0 }

    $exchanges = [System.Collections.Generic.List[object]]::new()
    $state = [pscustomobject]@{
        CurrentTurnId = $null
        CurrentModel  = $null
        CurrentEffort = $null
        AcceptUser    = $false
        Current       = $null
        # Injected context that arrived before this turn's prompt; it joins
        # the exchange that prompt opens.
        PendingSynthetic = [System.Collections.Generic.List[object]]::new()
        # A turn imported from another agent (turn_id external-import-turn-N):
        # its tool calls awaiting results, its call count, and its latest text.
        ImportedTurn  = $false
        ImportedCalls = [System.Collections.Generic.List[object]]::new()
        ImportedCallCount = 0
        ImportedText  = $null
    }

    $closeExchange = {
        param([string]$TurnStatus)
        # Compaction can emit another turn_context. Do not carry its
        # permission to start an exchange past the end of the task.
        $state.AcceptUser = $false
        if ($null -eq $state.Current) { return }
        if ($TurnStatus)
        {
            # A turn normally has one exchange (mid-turn messages are
            # interjections); any others sharing its turn id share its status.
            $state.Current._status = $TurnStatus
            for ($i = $exchanges.Count - 1; $i -ge 0 -and $state.Current._turn_id; $i--)
            {
                if ($exchanges[$i]._turn_id -ne $state.Current._turn_id) { break }
                $exchanges[$i]._status = $TurnStatus
            }
        }
        $state.Current._exchange_end = $state.Current._last_timestamp
        $state.Current._turn_count = $state.Current.records.Count
        $state.Current.Remove('_last_timestamp')
        [void]$exchanges.Add($state.Current)
        $state.Current = $null
    }

    $addAtomic = {
        param([object]$Atomic)
        if ($null -eq $state.Current -or $null -eq $Atomic) { return }
        [void]$state.Current.records.Add($Atomic)
        if ($Atomic._timestamp)
        {
            $state.Current._last_timestamp = [string]$Atomic._timestamp
        }
    }

    $addResponse = {
        param([object]$Message)
        if (-not $state.Current) { return }
        $text = script:Get-CodexMessageText $Message
        if ([string]::IsNullOrWhiteSpace($text)) { return }
        $response = [ordered]@{
            _type        = 'response'
            _source_uuid = if ($Message.id) { [string]$Message.id } else { $ThreadId }
            _timestamp   = $timestamp
            _turn_id     = $state.CurrentTurnId
            phase        = if ($Message.phase) { [string]$Message.phase } else { 'final_answer' }
            text         = $text
        }
        if ($Message.delivery -eq 'async') { $response.delivery = 'async' }
        & $addAtomic $response
    }

    # Open an exchange, led by its opener (a prompt, or for an imported turn
    # with no human prompt, a synthetic record), and attach context held for
    # this turn's prompt.
    $openExchange = {
        param([object]$Opener)
        & $closeExchange
        $xidx = $exchanges.Count
        $records = [System.Collections.Generic.List[object]]::new()
        if ($Opener) { [void]$records.Add($Opener) }
        foreach ($held in $state.PendingSynthetic) { [void]$records.Add($held) }
        $state.PendingSynthetic.Clear()
        $state.Current = [ordered]@{
            _xid            = "$ThreadId-$($xidx.ToString('D4'))"
            _xidx           = $xidx
            _thread_id      = $ThreadId
            _turn_id        = $state.CurrentTurnId
            _source_thread  = [System.IO.Path]::GetFileName($SnapshotPath)
            _session_uuid   = $ThreadId
            _session_depth  = $sessionDepth
            _exchange_start = $timestamp
            _exchange_end   = $timestamp
            _turn_count     = $records.Count
            _model          = $state.CurrentModel
            _effort         = $state.CurrentEffort
            _user_label     = $UserLabel
            _status         = 'in_progress'
            _last_timestamp = $timestamp
            records         = $records
        }
        if ($state.ImportedTurn) { $state.Current._imported = $true }
        $state.AcceptUser = $false
    }

    # Close out an imported turn: its last text is the final reply; earlier
    # text was progress notes shown while it worked.
    $finishImportedTurn = {
        if ($state.ImportedText) { $state.ImportedText.phase = 'final_answer' }
        $state.ImportedTurn = $false
        $state.ImportedCalls.Clear()
        $state.ImportedText = $null
    }

    # An imported assistant message: Codex Desktop flattens the source agent's
    # tool use into text blocks, "[external_agent_tool_call: Name] ... [/...]"
    # and "[external_agent_tool_result] ... [/...]". Those become tool_call
    # records (results answer the oldest open call); other text becomes a
    # response, commentary until $finishImportedTurn names the final reply.
    $addImportedAssistant = {
        param([object]$Message)
        $text = script:Get-CodexMessageText $Message
        if ([string]::IsNullOrWhiteSpace($text)) { return }
        if (-not $state.Current) { & $openExchange $null }
        $sourceId = if ($Message.id) { [string]$Message.id } else { $ThreadId }
        $tool = [regex]::Match($text,
            '^\[external_agent_tool_(?<kind>call|result)(?::[ \t]*(?<name>[^\]\r\n]*))?\][ \t]*\r?\n?(?<body>.*?)(?:\r?\n?\[/external_agent_tool_\k<kind>\])?\s*$',
            [Text.RegularExpressions.RegexOptions]::Singleline)
        if ($tool.Success)
        {
            $body = $tool.Groups['body'].Value
            if ($tool.Groups['kind'].Value -eq 'result' -and $state.ImportedCalls.Count -gt 0)
            {
                $call = $state.ImportedCalls[0]
                $state.ImportedCalls.RemoveAt(0)
                $call.response = [ordered]@{
                    tool_use_id = $call.tool_use_id
                    _timestamp  = $timestamp
                    content     = $body
                }
                if ($timestamp) { $state.Current._last_timestamp = $timestamp }
                return
            }
            $state.ImportedCallCount++
            $call = [ordered]@{
                _type        = 'tool_call'
                _source_uuid = $sourceId
                _timestamp   = $timestamp
                _turn_id     = $state.CurrentTurnId
                tool_use_id  = "$($state.CurrentTurnId)-call-$($state.ImportedCallCount)"
                tool_name    = $tool.Groups['name'].Value.Trim()
                tool_kind    = 'external_agent_tool_call'
                status       = ''
                input        = $body
                response     = $null
            }
            if ($tool.Groups['kind'].Value -eq 'result')
            {
                # A result with no open call keeps its content.
                $call.tool_name = '(unpaired result)'
                $call.input = $null
                $call.response = [ordered]@{ tool_use_id = $call.tool_use_id; _timestamp = $timestamp; content = $body }
            }
            else { [void]$state.ImportedCalls.Add($call) }
            & $addAtomic $call
            return
        }
        $response = [ordered]@{
            _type        = 'response'
            _source_uuid = $sourceId
            _timestamp   = $timestamp
            _turn_id     = $state.CurrentTurnId
            phase        = 'commentary'
            text         = $text
        }
        & $addAtomic $response
        $state.ImportedText = $response
    }

    foreach ($line in [System.IO.File]::ReadLines($SnapshotPath))
    {
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        try { $record = $line | ConvertFrom-Json -Depth 100 } catch { continue }
        $payload = $record.payload
        $timestamp = script:ConvertTo-CodexIsoTimestamp $record.timestamp

        if ($record.type -eq 'event_msg')
        {
            switch ([string]$payload.type)
            {
                'task_started'
                {
                    & $finishImportedTurn
                    & $closeExchange
                    # Codex Desktop names turns it imported from another agent
                    # (a Claude Code conversation) external-import-turn-N.
                    $state.ImportedTurn = ([string]$payload.turn_id).StartsWith(
                        'external-import-turn', [StringComparison]::Ordinal)
                    $state.CurrentTurnId = [string]$payload.turn_id
                    $state.CurrentModel = $null
                    $state.CurrentEffort = $null
                    # Imported/legacy rollouts may have no turn_context records.
                    # In that format the first user response_item follows
                    # task_started directly and is the visible prompt.
                    $state.AcceptUser = -not $hasTurnContext
                }
                'task_complete'
                {
                    & $finishImportedTurn
                    if ($state.Current) { $state.Current._last_timestamp = $timestamp }
                    & $closeExchange 'completed'
                }
                'turn_aborted'
                {
                    & $finishImportedTurn
                    if ($state.Current) { $state.Current._last_timestamp = $timestamp }
                    & $closeExchange 'interrupted'
                }
                'thread_rolled_back'
                {
                    & $closeExchange
                    $state.PendingSynthetic.Clear()
                    $turnsToDrop = [Math]::Max(0, [int]$payload.num_turns)
                    for ($drop = 0; $drop -lt $turnsToDrop; $drop++)
                    {
                        if ($exchanges.Count -eq 0) { break }
                        $lastTurnId = [string]$exchanges[$exchanges.Count - 1]._turn_id
                        while ($exchanges.Count -gt 0 -and
                            [string]$exchanges[$exchanges.Count - 1]._turn_id -eq $lastTurnId)
                        {
                            $exchanges.RemoveAt($exchanges.Count - 1)
                        }
                    }
                }
                'item_completed'
                {
                    # Async questions have no assistant response_item.
                    # Ordinary UI items duplicate the response lane.
                    if ($payload.item.type -eq 'AgentMessage' -and $payload.item.delivery -eq 'async')
                    {
                        & $addResponse $payload.item
                    }
                }
                'sub_agent_activity'
                {
                    if ($state.Current)
                    {
                        & $addAtomic ([ordered]@{
                            _type        = 'subagent'
                            _source_uuid = [string]$payload.event_id
                            _timestamp   = $timestamp
                            _turn_id     = $state.CurrentTurnId
                            _agentid     = [string]$payload.agent_thread_id
                            _agenttype   = [string]$payload.kind
                            _agentdesc   = [string]$payload.agent_path
                            text         = ''
                        })
                    }
                }
            }
            continue
        }

        if ($record.type -eq 'turn_context')
        {
            if ($payload.turn_id) { $state.CurrentTurnId = [string]$payload.turn_id }
            $state.CurrentModel = [string]$payload.model
            $state.CurrentEffort = [string]$payload.effort
            $state.AcceptUser = $true
            # A new turn: context held for a turn that never had a human
            # prompt has no exchange to join.
            $state.PendingSynthetic.Clear()
            continue
        }

        if ($record.type -ne 'response_item') { continue }

        switch ([string]$payload.type)
        {
            'message'
            {
                $role = [string]$payload.role

                if ($role -eq 'user' -and $state.ImportedTurn)
                {
                    # An imported Claude Code turn keeps only text, so its
                    # harness records are told apart by Claude's text rules
                    # (claude-harness.ps1): context blocks leave the prompt;
                    # harness text is synthetic and leads a prompt-less
                    # exchange, so its replies follow the previous prompt.
                    $importedText = script:Get-CodexMessageText $payload
                    $leading = script:Remove-ClaudeLeadingContext $importedText
                    $reason = script:Get-ClaudeHarnessReason $leading.Text
                    if (-not $reason -and $leading.Removed -and $leading.Text.Length -eq 0)
                    {
                        $reason = 'system-reminder'
                    }
                    $sourceId = if ($payload.id) { [string]$payload.id } else { $ThreadId }
                    if ($reason)
                    {
                        $synthetic = [ordered]@{
                            _type        = 'synthetic'
                            _source_uuid = $sourceId
                            _timestamp   = $timestamp
                            _turn_id     = $state.CurrentTurnId
                            reason       = $reason
                            text         = $importedText
                        }
                        if ($state.Current) { & $addAtomic $synthetic }
                        else { & $openExchange $synthetic }
                    }
                    elseif (-not [string]::IsNullOrWhiteSpace($leading.Text))
                    {
                        & $openExchange ([ordered]@{
                            _type        = 'prompt'
                            _source_uuid = $sourceId
                            _timestamp   = $timestamp
                            _turn_id     = $state.CurrentTurnId
                            text         = $leading.Text
                        })
                    }
                }
                elseif ($role -eq 'user')
                {
                    # Client-injected context (workspace rules, environment,
                    # plugin or app context, turn notices) is kept as
                    # synthetic records, in the exchange of the prompt it
                    # accompanies: the one this message or this turn's prompt
                    # opens, or the open exchange when it arrives mid-turn.
                    $injected = @(foreach ($block in @(script:Get-CodexInjectedBlocks $payload))
                        {
                            [ordered]@{
                                _type        = 'synthetic'
                                _source_uuid = if ($payload.id) { [string]$payload.id } else { $ThreadId }
                                _timestamp   = $timestamp
                                _turn_id     = $state.CurrentTurnId
                                reason       = $block.Reason
                                text         = $block.Text
                            }
                        })

                    # Older rollouts without origin metadata put bootstrap
                    # context before turn_context.
                    $text = $null
                    if ($state.AcceptUser -or $null -ne $state.Current)
                    {
                        $text = script:Get-CodexMessageText $payload
                    }
                    if ([string]::IsNullOrWhiteSpace($text))
                    {
                        foreach ($synthetic in $injected)
                        {
                            if ($state.Current) { & $addAtomic $synthetic }
                            else { [void]$state.PendingSynthetic.Add($synthetic) }
                        }
                        continue
                    }
                    if ($state.Current)
                    {
                        # A message sent while the turn is running stays in
                        # its exchange as an interjection, with any context it
                        # carried; it does not start a new turn.
                        & $addAtomic ([ordered]@{
                            _type        = 'interjection'
                            _source_uuid = if ($payload.id) { [string]$payload.id } else { $ThreadId }
                            _timestamp   = $timestamp
                            _turn_id     = $state.CurrentTurnId
                            text         = $text
                        })
                        foreach ($synthetic in $injected) { & $addAtomic $synthetic }
                    }
                    else
                    {
                        foreach ($synthetic in $injected) { [void]$state.PendingSynthetic.Add($synthetic) }
                        & $openExchange ([ordered]@{
                            _type        = 'prompt'
                            _source_uuid = if ($payload.id) { [string]$payload.id } else { $ThreadId }
                            _timestamp   = $timestamp
                            _turn_id     = $state.CurrentTurnId
                            text         = $text
                        })
                    }
                }
                elseif ($role -eq 'assistant' -and $state.ImportedTurn) { & $addImportedAssistant $payload }
                elseif ($role -eq 'assistant') { & $addResponse $payload }
            }
            'agent_message' { & $addResponse $payload }
            'reasoning'
            {
                $text = script:Get-CodexReasoningText $payload
                if ($state.Current -and -not [string]::IsNullOrWhiteSpace($text))
                {
                    & $addAtomic ([ordered]@{
                        _type        = 'thinking'
                        _source_uuid = if ($payload.id) { [string]$payload.id } else { $ThreadId }
                        _timestamp   = $timestamp
                        _turn_id     = $state.CurrentTurnId
                        text         = $text
                    })
                }
            }
            { $_ -in @('function_call', 'custom_tool_call', 'tool_search_call') }
            {
                if ($state.Current)
                {
                    $atomic = script:New-CodexToolCallAtomic `
                        -Payload $payload `
                        -Timestamp $timestamp `
                        -TurnId $state.CurrentTurnId `
                        -OutputMap $outputMap
                    & $addAtomic $atomic
                }
            }
        }
    }

    & $finishImportedTurn
    & $closeExchange
    return $exchanges.ToArray()
}

function Export-CodexExchanges
{
    <#
    .SYNOPSIS
        Write one canonical JSONL record per exchange and build a .jidx.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [AllowEmptyCollection()]
        [object[]]$Exchanges,

        [Parameter(Mandatory)]
        [string]$WorkingDir,

        [Parameter(Mandatory)]
        [string]$ThreadId,

        [string]$OutputPrefix = 'thread'
    )

    return Export-ChatExchanges `
        -Exchanges $Exchanges `
        -WorkingDir $WorkingDir `
        -Identity $ThreadId `
        -OutputPrefix $OutputPrefix
}
