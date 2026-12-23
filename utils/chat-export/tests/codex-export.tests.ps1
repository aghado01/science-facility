$ErrorActionPreference = 'Stop'

. "$PSScriptRoot\..\codex-export\codex-jso-run.ps1"

[int]$script:AssertionCount = 0

function Assert-Equal
{
    param(
        [object]$Actual,
        [object]$Expected,
        [string]$Label
    )

    $script:AssertionCount++
    if ($Actual -ne $Expected)
    {
        throw "$Label — expected '$Expected', got '$Actual'."
    }
}

function Assert-True
{
    param(
        [bool]$Condition,
        [string]$Label
    )

    $script:AssertionCount++
    if (-not $Condition) { throw "$Label — condition was false." }
}

function Assert-ThrowsLike
{
    param(
        [scriptblock]$Action,
        [string]$Pattern,
        [string]$Label
    )

    $script:AssertionCount++
    try
    {
        [void](& $Action)
    }
    catch
    {
        if ($_.Exception.Message -notmatch $Pattern)
        {
            throw "$Label — wrong error: $($_.Exception.Message)"
        }
        return
    }
    throw "$Label — expected an exception matching '$Pattern'."
}

function New-CodexFixtureTurnRecords
{
    param(
        [string]$TurnId,
        [string]$Prompt,
        [string]$Response,
        [string]$Timestamp
    )

    return @(
        [ordered]@{
            timestamp = $Timestamp
            type      = 'event_msg'
            payload   = [ordered]@{ type = 'task_started'; turn_id = $TurnId }
        },
        [ordered]@{
            timestamp = $Timestamp
            type      = 'turn_context'
            payload   = [ordered]@{
                turn_id = $TurnId
                model   = 'codex-test'
                effort  = 'medium'
            }
        },
        [ordered]@{
            timestamp = $Timestamp
            type      = 'response_item'
            payload   = [ordered]@{
                type    = 'message'
                role    = 'user'
                id      = "$TurnId-user"
                content = @([ordered]@{ type = 'input_text'; text = $Prompt })
            }
        },
        [ordered]@{
            timestamp = $Timestamp
            type      = 'response_item'
            payload   = [ordered]@{
                type    = 'message'
                role    = 'assistant'
                id      = "$TurnId-assistant"
                phase   = 'final_answer'
                content = @([ordered]@{ type = 'output_text'; text = $Response })
            }
        },
        [ordered]@{
            timestamp = $Timestamp
            type      = 'event_msg'
            payload   = [ordered]@{ type = 'task_complete'; turn_id = $TurnId }
        }
    )
}

function New-CodexFixtureSegmentRecords
{
    param(
        [string]$ThreadId,
        [string]$Prompt,
        [string]$TurnId,
        [string]$Timestamp,
        [object]$HistoryBase,
        [string]$DiscardedPrompt
    )

    $meta = [ordered]@{
        id             = $ThreadId
        timestamp      = $Timestamp
        cwd            = 'D:\fixture'
        originator     = 'codex-export-test'
        cli_version    = 'test'
        model_provider = 'openai'
        source         = [ordered]@{}
        session_id     = $ThreadId
        thread_source  = 'test'
    }
    if ($null -ne $HistoryBase) { $meta.history_base = $HistoryBase }

    $records = [System.Collections.Generic.List[object]]::new()
    [void]$records.Add([ordered]@{
            timestamp = $Timestamp
            type      = 'session_meta'
            payload   = $meta
        })
    foreach ($record in @(New-CodexFixtureTurnRecords `
            -TurnId $TurnId `
            -Prompt $Prompt `
            -Response "response to $Prompt" `
            -Timestamp $Timestamp))
    {
        [void]$records.Add($record)
    }

    if (-not [string]::IsNullOrWhiteSpace($DiscardedPrompt))
    {
        foreach ($record in @(New-CodexFixtureTurnRecords `
                -TurnId "$TurnId-discarded" `
                -Prompt $DiscardedPrompt `
                -Response "discarded response" `
                -Timestamp $Timestamp))
        {
            [void]$records.Add($record)
        }
    }
    return $records.ToArray()
}

function Write-CodexFixtureJsonl
{
    param(
        [string]$Path,
        [object[]]$Records
    )

    $directory = [System.IO.Path]::GetDirectoryName($Path)
    if ($directory) { [void][System.IO.Directory]::CreateDirectory($directory) }
    $encoding = [System.Text.UTF8Encoding]::new($false)
    $stream = [System.IO.MemoryStream]::new()
    $offsets = [System.Collections.Generic.List[long]]::new()
    try
    {
        foreach ($record in $Records)
        {
            $json = ConvertTo-CanonicalJson -InputObject $record -Compress
            $bytes = $encoding.GetBytes($json)
            $stream.Write($bytes, 0, $bytes.Length)
            $stream.WriteByte(0x0A)
            [void]$offsets.Add($stream.Length)
        }
        [System.IO.File]::WriteAllBytes($Path, $stream.ToArray())
    }
    finally { $stream.Dispose() }

    return [pscustomobject]@{
        Path    = $Path
        Offsets = $offsets.ToArray()
        Count   = $Records.Count
    }
}

function Get-CodexFixtureRolloutPath
{
    param(
        [string]$CodexHome,
        [string]$ThreadId,
        [string]$SegmentId,
        [string]$Stamp,
        [switch]$Archived
    )

    $directory = if ($Archived)
    {
        Join-Path $CodexHome 'archived_sessions'
    }
    else
    {
        Join-Path $CodexHome 'sessions\2026\08\27'
    }
    $name = "rollout-$Stamp-$ThreadId"
    if (-not [string]::IsNullOrWhiteSpace($SegmentId))
    {
        $name += "_$SegmentId"
    }
    return Join-Path $directory "$name.jsonl"
}

$temporaryBase = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd(
    [System.IO.Path]::DirectorySeparatorChar) + [System.IO.Path]::DirectorySeparatorChar
$temporaryRoot = Join-Path $temporaryBase (
    'codex-export-tests-' + [guid]::NewGuid().ToString('N'))
[void][System.IO.Directory]::CreateDirectory($temporaryRoot)

try
{
    # Regression: one logical thread has an exact-name aborted bootstrap plus a
    # canonical history_base chain split between archived and active storage.
    $threadId = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
    $rootId = '11111111-1111-4111-8111-111111111111'
    $middleId = '22222222-2222-4222-8222-222222222222'
    $leafId = '33333333-3333-4333-8333-333333333333'
    $codexHome = Join-Path $temporaryRoot 'fragmented-home'

    $orphanPath = Get-CodexFixtureRolloutPath `
        -CodexHome $codexHome -ThreadId $threadId `
        -Stamp '2026-08-27T00-00-00'
    [void](Write-CodexFixtureJsonl -Path $orphanPath -Records (
            New-CodexFixtureSegmentRecords `
                -ThreadId $threadId `
                -Prompt 'orphan bootstrap' `
                -TurnId 'orphan-turn' `
                -Timestamp '2026-08-27T00:00:00Z'))

    $rootPath = Get-CodexFixtureRolloutPath `
        -CodexHome $codexHome -ThreadId $threadId -SegmentId $rootId `
        -Stamp '2026-08-27T00-00-01' -Archived
    $rootWrite = Write-CodexFixtureJsonl -Path $rootPath -Records (
        New-CodexFixtureSegmentRecords `
            -ThreadId $threadId `
            -Prompt 'root prompt' `
            -TurnId 'root-turn' `
            -Timestamp '2026-08-27T00:00:01Z' `
            -DiscardedPrompt 'discarded root tail')

    $middleHistory = [ordered]@{
        thread_id            = $rootId
        end_ordinal_exclusive = 6
        end_byte_offset       = $rootWrite.Offsets[5]
    }
    $middlePath = Get-CodexFixtureRolloutPath `
        -CodexHome $codexHome -ThreadId $threadId -SegmentId $middleId `
        -Stamp '2026-08-27T00-00-02'
    $middleWrite = Write-CodexFixtureJsonl -Path $middlePath -Records (
        New-CodexFixtureSegmentRecords `
            -ThreadId $threadId `
            -Prompt 'middle prompt' `
            -TurnId 'middle-turn' `
            -Timestamp '2026-08-27T00:00:02Z' `
            -HistoryBase $middleHistory `
            -DiscardedPrompt 'discarded middle tail')

    $leafHistory = [ordered]@{
        thread_id            = $middleId
        end_ordinal_exclusive = 12
        end_byte_offset       = $middleWrite.Offsets[5]
    }
    $leafPath = Get-CodexFixtureRolloutPath `
        -CodexHome $codexHome -ThreadId $threadId -SegmentId $leafId `
        -Stamp '2026-08-27T00-00-03'
    [void](Write-CodexFixtureJsonl -Path $leafPath -Records (
            New-CodexFixtureSegmentRecords `
                -ThreadId $threadId `
                -Prompt 'leaf prompt' `
                -TurnId 'leaf-turn' `
                -Timestamp '2026-08-27T00:00:03Z' `
                -HistoryBase $leafHistory))

    $resolution = Resolve-CodexThreadPath `
        -ThreadId $threadId -CodexHome $codexHome
    Assert-Equal $resolution.CandidateCount 4 'fragmented fixture candidate count'
    Assert-Equal $resolution.SegmentCount 3 'fragmented fixture chain depth'
    Assert-Equal $resolution.SelectedSegmentId $leafId 'greatest ordinal selects canonical leaf'
    Assert-Equal $resolution.SelectionReason 'greatest-cumulative-ordinal' 'selection reason is explicit'
    Assert-Equal $resolution.EffectiveRecords 18 'canonical cumulative record count'
    Assert-True $resolution.Fragmented 'chain is marked fragmented'
    Assert-True $resolution.Segments[0].IsArchived 'archived root participates in active chain'
    Assert-Equal $resolution.Segments[0].DiscardedRecordCount 5 'root tail is discarded'
    Assert-Equal $resolution.Segments[1].DiscardedRecordCount 5 'middle tail is discarded'

    $result = Invoke-CodexThreadExport `
        -ThreadId $threadId `
        -CodexHome $codexHome `
        -WorkingDir (Join-Path $temporaryRoot 'fragmented-work') `
        -RunStamp '20260827_000000' `
        -MarkdownDir (Join-Path $temporaryRoot 'fragmented-output') `
        -OutputPrefix 'fixture' `
        -Exclude @() `
        -NormalizeWhitespace:$false
    Assert-Equal $result.Stats.SourceRecords 18 'runner snapshots canonical records only'
    Assert-Equal $result.Stats.ExchangeCount 3 'runner reconstructs all canonical exchanges'
    Assert-Equal $result.Stats.CandidateCount 4 'runner reports all candidate files'
    Assert-Equal $result.Stats.SegmentCount 3 'runner reports canonical chain depth'
    Assert-Equal $result.Stats.DiscardedRecords 10 'runner reports abandoned ancestor records'
    Assert-Equal $result.RolloutPaths.Count 3 'runner exposes all canonical source paths'
    Assert-True ([System.IO.File]::Exists($result.MarkdownPath)) 'fragmented export writes Markdown'
    Assert-True ([System.IO.File]::Exists($result.SnapshotPath)) 'fragmented export writes canonical snapshot'
    $validatedFreeze = Assert-ChatFrozenSourceContract -FrozenSource $result.FrozenSource
    Assert-Equal $validatedFreeze.SnapshotPath $result.SnapshotPath `
        'Codex runner returns the shared frozen-source contract'
    Assert-Equal $validatedFreeze.SourceCount 3 `
        'fragmented frozen source reports all physical inputs'

    $canonicalExchanges = @(Get-CodexExchanges `
            -SnapshotPath $result.SnapshotPath `
            -ThreadId $threadId)
    $sharedExchangeResult = Export-ChatExchanges `
        -Exchanges $canonicalExchanges `
        -WorkingDir (Join-Path $temporaryRoot 'shared-exchange-writer') `
        -Identity $threadId `
        -OutputPrefix 'fixture'
    Assert-Equal `
        (Get-FileHash -LiteralPath $sharedExchangeResult.ExchangesPath -Algorithm SHA256).Hash `
        (Get-FileHash -LiteralPath $result.ExchangesPath -Algorithm SHA256).Hash `
        'Codex compatibility exchange writer is byte-identical to shared'

    [string]$codexMarkdown = ConvertTo-CodexMarkdown `
        -ExchangesJsonlPath $result.ExchangesPath `
        -Format Structural `
        -Exclude @() `
        -MaxToolInputLength $null `
        -NormalizeWhitespace:$false
    [string]$sharedMarkdown = ConvertTo-ChatMarkdown `
        -ExchangesJsonlPath $result.ExchangesPath `
        -Provider codex `
        -AssistantLabel Codex `
        -IdentityKind Thread `
        -Format Structural `
        -Exclude @() `
        -MaxToolInputLength $null `
        -NormalizeWhitespace:$false
    $stableCodexMarkdown = [regex]::Replace(
        $codexMarkdown, '(?m)^exported_at:.*$', 'exported_at: <dynamic>')
    $stableSharedMarkdown = [regex]::Replace(
        $sharedMarkdown, '(?m)^exported_at:.*$', 'exported_at: <dynamic>')
    Assert-Equal $stableCodexMarkdown $stableSharedMarkdown `
        'Codex compatibility renderer delegates exactly to shared'
    Assert-True ($sharedMarkdown.Contains("thread_id: $threadId")) `
        'shared Codex renderer uses thread identity frontmatter'
    Assert-True (-not $sharedMarkdown.Contains("session_id: $threadId")) `
        'shared Codex renderer does not relabel the thread as a session'

    $snapshotText = [System.IO.File]::ReadAllText($result.SnapshotPath)
    Assert-True (-not $snapshotText.Contains('orphan bootstrap')) 'orphan bootstrap is excluded'
    Assert-True (-not $snapshotText.Contains('discarded root tail')) 'root discarded tail is excluded'
    Assert-True (-not $snapshotText.Contains('discarded middle tail')) 'middle discarded tail is excluded'
    Assert-True ($snapshotText.Contains('root prompt')) 'root retained prefix is included'
    Assert-True ($snapshotText.Contains('leaf prompt')) 'leaf records are included'

    # A fork names a physical segment of another logical thread. Its own
    # leaf wins even if the parent continued after the fork.
    $forkId = '44444444-4444-4444-8444-444444444444'
    $forkPath = Get-CodexFixtureRolloutPath -CodexHome $codexHome -ThreadId $forkId `
        -Stamp '2026-08-27T00-00-04'
    $fork = @(New-CodexFixtureSegmentRecords -ThreadId $forkId -Prompt 'fork prompt' `
        -TurnId 'fork-turn' -Timestamp '2026-08-27T00:00:04Z' -HistoryBase $leafHistory)
    $fork[0].payload.forked_from_id = $threadId
    $fork[0].payload.forked_from_ordinal_exclusive = 11
    [void](Write-CodexFixtureJsonl -Path $forkPath -Records $fork)
    Assert-ThrowsLike { Resolve-CodexThreadPath -ThreadId $forkId -CodexHome $codexHome } `
        'fork ordinal mismatch' 'conflicting fork cutoff rejected'
    $fork[0].payload.forked_from_ordinal_exclusive = 12
    [void](Write-CodexFixtureJsonl -Path $forkPath -Records $fork)
    $forkResult = Invoke-CodexThreadExport -ThreadId $forkId -CodexHome $codexHome `
        -WorkingDir (Join-Path $temporaryRoot 'fork-work') -RunThrough Exchanges
    Assert-Equal $forkResult.Stats.SegmentCount 3 'fork follows the precise parent chain'
    Assert-Equal $forkResult.RolloutPath $forkPath 'fork remains the selected leaf'
    $forkExchanges = @(Get-CodexExchanges -ThreadId $forkId -SnapshotPath $forkResult.SnapshotPath)
    Assert-Equal ($forkExchanges | ForEach-Object { $_.records[0].text } | Join-String -Separator '|') `
        'root prompt|middle prompt|fork prompt' 'fork excludes abandoned and later parent turns'

    # Exercise mixed storage and a compressed selected leaf. Byte offsets
    # must still apply to the original, uncompressed UTF-8 stream. Fixtures are
    # encoded by .NET 11 when present, else by Python 3.14's compression.zstd,
    # so both runtimes run the same assertions.
    $hasDotNetZstd = [bool]('System.IO.Compression.ZstandardStream' -as [type])
    # The shared resolver returns the real interpreter, not a launcher shim.
    $pythonExe = try { script:Get-ChatZstdPython -SourcePath 'fixture' } catch { $null }
    $hasPythonZstd = [bool]$pythonExe
    $writeZstd = {
        param([string]$Source, [string]$Destination)
        if ($hasDotNetZstd)
        {
            $file = [IO.File]::Create($Destination)
            $encoder = [IO.Compression.ZstandardStream]::new($file, [IO.Compression.CompressionLevel]::Fastest)
            try { $encoder.Write([IO.File]::ReadAllBytes($Source)) }
            finally { $encoder.Dispose() }
        }
        else
        {
            & $pythonExe -I -c ('import sys; from compression import zstd; ' +
                'open(sys.argv[2], "wb").write(zstd.compress(open(sys.argv[1], "rb").read()))') `
                $Source $Destination
            if ($LASTEXITCODE -ne 0) { throw "Python could not write the Zstandard fixture $Destination." }
        }
    }

    if ($hasDotNetZstd -or $hasPythonZstd)
    {
        foreach ($path in @($rootPath, $leafPath))
        {
            & $writeZstd $path "$path.zst"
            [IO.File]::Move($path, "$path.original")
        }
        $compressed = Invoke-CodexThreadExport -ThreadId $threadId -CodexHome $codexHome `
            -WorkingDir (Join-Path $temporaryRoot 'compressed-work') -RunThrough Exchanges
        Assert-Equal $compressed.RolloutPaths[0] "$rootPath.zst" 'compressed archived parent'
        Assert-Equal $compressed.RolloutPath "$leafPath.zst" 'compressed active leaf'
        Assert-Equal (Get-FileHash -LiteralPath $compressed.SnapshotPath).Hash `
            (Get-FileHash -LiteralPath $result.SnapshotPath).Hash 'identical canonical JSONL after decompression'
        Assert-Equal $compressed.Stats.DiscardedBytes $result.Stats.DiscardedBytes 'uncompressed offsets'

        # Each decoder on its own: full decode is byte-identical, and an early
        # close (after the session_meta line) neither hangs nor errors.
        $leafBytes = [IO.File]::ReadAllBytes("$leafPath.original")
        $decoders = @(if ($hasDotNetZstd) { 'DotNet' }; if ($hasPythonZstd) { 'Python' })
        foreach ($decoder in $decoders)
        {
            $stream = Open-ChatSourceStream -Path "$leafPath.zst" -ZstdDecoder $decoder
            $decoded = [IO.MemoryStream]::new()
            try { $stream.CopyTo($decoded) } finally { $stream.Dispose() }
            Assert-True ([Linq.Enumerable]::SequenceEqual([byte[]]$decoded.ToArray(), $leafBytes)) `
                "$decoder decoder returns the original bytes"
            $stream = Open-ChatSourceStream -Path "$leafPath.zst" -ZstdDecoder $decoder
            $reader = [IO.StreamReader]::new($stream)
            try { $firstLine = $reader.ReadLine() } finally { $reader.Dispose() }
            Assert-True ($firstLine.Contains('"session_meta"')) "$decoder decoder supports an early close"
        }
        if (-not $hasDotNetZstd)
        {
            Assert-ThrowsLike { Open-ChatSourceStream -Path "$leafPath.zst" -ZstdDecoder DotNet } `
                'PowerShell on .NET 11' 'forcing the .NET decoder explains the runtime requirement'
        }

        [IO.File]::WriteAllBytes("$leafPath.zst", [byte[]](0x28, 0xb5, 0x2f, 0xfd))
        Assert-ThrowsLike { Resolve-CodexThreadPath -ThreadId $threadId -CodexHome $codexHome } `
            'truncated|session_meta|decod' 'corrupt compressed leaf cannot silently fall back to a parent'
        if ($hasPythonZstd)
        {
            Assert-ThrowsLike {
                $stream = Open-ChatSourceStream -Path "$leafPath.zst" -ZstdDecoder Python
                try { $stream.CopyTo([IO.Stream]::Null) } finally { $stream.Dispose() }
            } 'Zstandard decoding failed' 'Python decoder failure is an error, not a truncated stream'
        }
    }
    else
    {
        [IO.File]::Move($leafPath, "$leafPath.zst")
        Assert-ThrowsLike { Resolve-CodexThreadPath -ThreadId $threadId -CodexHome $codexHome } `
            'PowerShell on .NET 11' 'explain missing Zstandard decoder'
    }

    # A single exact-name rollout preserves the legacy behavior while dropping
    # a concurrently appended incomplete JSON tail.
    $tailThreadId = 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb'
    $tailHome = Join-Path $temporaryRoot 'tail-home'
    $tailPath = Get-CodexFixtureRolloutPath `
        -CodexHome $tailHome -ThreadId $tailThreadId `
        -Stamp '2026-08-27T01-00-00'
    [void](Write-CodexFixtureJsonl -Path $tailPath -Records (
            New-CodexFixtureSegmentRecords `
                -ThreadId $tailThreadId `
                -Prompt 'single prompt' `
                -TurnId 'single-turn' `
                -Timestamp '2026-08-27T01:00:00Z'))
    $tailBytes = [System.Text.UTF8Encoding]::new($false).GetBytes('{incomplete')
    $tailStream = [System.IO.FileStream]::new(
        $tailPath, [System.IO.FileMode]::Append, [System.IO.FileAccess]::Write)
    try { $tailStream.Write($tailBytes, 0, $tailBytes.Length) }
    finally { $tailStream.Dispose() }

    $single = Invoke-CodexThreadExport `
        -ThreadId $tailThreadId `
        -CodexHome $tailHome `
        -WorkingDir (Join-Path $temporaryRoot 'tail-work') `
        -RunStamp '20260827_010000' `
        -RunThrough Exchanges
    Assert-Equal $single.Stats.SourceRecords 6 'single rollout retains six complete records'
    Assert-Equal $single.Stats.ExchangeCount 1 'single rollout produces one exchange'
    Assert-Equal $single.Stats.SegmentCount 1 'single rollout remains one segment'
    Assert-True (-not $single.Stats.Fragmented) 'single rollout is not fragmented'
    Assert-True $single.Stats.TailDropped 'single rollout drops incomplete active tail'
    $legacySnapshot = New-CodexJsonlSnapshot `
        -SourcePath $tailPath `
        -WorkingDir (Join-Path $temporaryRoot 'legacy-single-snapshot')
    Assert-Equal $legacySnapshot.LineCount 6 `
        'Codex single-file compatibility shim delegates to shared snapshot'
    Assert-Equal $legacySnapshot.SourceCount 1 `
        'shared single-file snapshot reports one source'
    Assert-True (-not $legacySnapshot.Fragmented) `
        'shared single-file snapshot reports no fragmentation'

    Assert-ThrowsLike `
        -Action { Assert-ChatFrozenSourceContract -FrozenSource ([pscustomobject]@{}) } `
        -Pattern "missing required property 'SnapshotPath'" `
        -Label 'frozen-source contract rejects incomplete provider results'

    # Missing predecessors fail only after a leaf is selected; no unrelated
    # rollout is silently substituted.
    $missingThread = 'cccccccc-1111-4111-8111-cccccccccccc'
    $missingHome = Join-Path $temporaryRoot 'missing-home'
    $missingLeaf = '44444444-4444-4444-8444-444444444444'
    $missingHistory = [ordered]@{
        thread_id            = '99999999-9999-4999-8999-999999999999'
        end_ordinal_exclusive = 50
        end_byte_offset       = 0
    }
    [void](Write-CodexFixtureJsonl `
            -Path (Get-CodexFixtureRolloutPath `
                -CodexHome $missingHome -ThreadId $missingThread `
                -SegmentId $missingLeaf -Stamp '2026-08-27T02-00-00') `
            -Records (New-CodexFixtureSegmentRecords `
                -ThreadId $missingThread `
                -Prompt 'missing predecessor' `
                -TurnId 'missing-turn' `
                -Timestamp '2026-08-27T02:00:00Z' `
                -HistoryBase $missingHistory))
    Assert-ThrowsLike `
        -Action { Resolve-CodexThreadPath -ThreadId $missingThread -CodexHome $missingHome } `
        -Pattern 'missing predecessor' `
        -Label 'missing predecessor fails loudly'

    # A child cutoff must end immediately after LF and its cumulative ordinal
    # must equal the number of records reconstructed through that prefix.
    $boundaryThread = 'dddddddd-1111-4111-8111-dddddddddddd'
    $boundaryHome = Join-Path $temporaryRoot 'boundary-home'
    $boundaryRootId = '55555555-5555-4555-8555-555555555555'
    $boundaryLeafId = '66666666-6666-4666-8666-666666666666'
    $boundaryRootPath = Get-CodexFixtureRolloutPath `
        -CodexHome $boundaryHome -ThreadId $boundaryThread `
        -SegmentId $boundaryRootId -Stamp '2026-08-27T03-00-00'
    $boundaryRoot = Write-CodexFixtureJsonl `
        -Path $boundaryRootPath `
        -Records (New-CodexFixtureSegmentRecords `
            -ThreadId $boundaryThread `
            -Prompt 'boundary root' `
            -TurnId 'boundary-root-turn' `
            -Timestamp '2026-08-27T03:00:00Z')
    $badBoundaryHistory = [ordered]@{
        thread_id            = $boundaryRootId
        end_ordinal_exclusive = 6
        end_byte_offset       = $boundaryRoot.Offsets[5] - 1
    }
    [void](Write-CodexFixtureJsonl `
            -Path (Get-CodexFixtureRolloutPath `
                -CodexHome $boundaryHome -ThreadId $boundaryThread `
                -SegmentId $boundaryLeafId -Stamp '2026-08-27T03-00-01') `
            -Records (New-CodexFixtureSegmentRecords `
                -ThreadId $boundaryThread `
                -Prompt 'boundary leaf' `
                -TurnId 'boundary-leaf-turn' `
                -Timestamp '2026-08-27T03:00:01Z' `
                -HistoryBase $badBoundaryHistory))
    Assert-ThrowsLike `
        -Action { Resolve-CodexThreadPath -ThreadId $boundaryThread -CodexHome $boundaryHome } `
        -Pattern 'record boundary' `
        -Label 'mid-record history_base offset fails'

    $ordinalThread = 'eeeeeeee-1111-4111-8111-eeeeeeeeeeee'
    $ordinalHome = Join-Path $temporaryRoot 'ordinal-home'
    $ordinalRootId = '77777777-7777-4777-8777-777777777777'
    $ordinalLeafId = '88888888-8888-4888-8888-888888888888'
    $ordinalRoot = Write-CodexFixtureJsonl `
        -Path (Get-CodexFixtureRolloutPath `
            -CodexHome $ordinalHome -ThreadId $ordinalThread `
            -SegmentId $ordinalRootId -Stamp '2026-08-27T04-00-00') `
        -Records (New-CodexFixtureSegmentRecords `
            -ThreadId $ordinalThread `
            -Prompt 'ordinal root' `
            -TurnId 'ordinal-root-turn' `
            -Timestamp '2026-08-27T04:00:00Z')
    $badOrdinalHistory = [ordered]@{
        thread_id            = $ordinalRootId
        end_ordinal_exclusive = 7
        end_byte_offset       = $ordinalRoot.Offsets[5]
    }
    [void](Write-CodexFixtureJsonl `
            -Path (Get-CodexFixtureRolloutPath `
                -CodexHome $ordinalHome -ThreadId $ordinalThread `
                -SegmentId $ordinalLeafId -Stamp '2026-08-27T04-00-01') `
            -Records (New-CodexFixtureSegmentRecords `
                -ThreadId $ordinalThread `
                -Prompt 'ordinal leaf' `
                -TurnId 'ordinal-leaf-turn' `
                -Timestamp '2026-08-27T04:00:01Z' `
                -HistoryBase $badOrdinalHistory))
    Assert-ThrowsLike `
        -Action { Resolve-CodexThreadPath -ThreadId $ordinalThread -CodexHome $ordinalHome } `
        -Pattern 'ordinal mismatch' `
        -Label 'history_base ordinal mismatch fails'

    # Equal cumulative leaves are genuinely ambiguous unless the caller names
    # one physical leaf explicitly.
    $ambiguousThread = 'ffffffff-1111-4111-8111-ffffffffffff'
    $ambiguousHome = Join-Path $temporaryRoot 'ambiguous-home'
    $ambiguousA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
    $ambiguousB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
    foreach ($fixture in @(
            [pscustomobject]@{ SegmentId = $ambiguousA; Stamp = '2026-08-27T05-00-00'; Prompt = 'branch a' },
            [pscustomobject]@{ SegmentId = $ambiguousB; Stamp = '2026-08-27T05-00-01'; Prompt = 'branch b' }))
    {
        [void](Write-CodexFixtureJsonl `
                -Path (Get-CodexFixtureRolloutPath `
                    -CodexHome $ambiguousHome -ThreadId $ambiguousThread `
                    -SegmentId $fixture.SegmentId -Stamp $fixture.Stamp) `
                -Records (New-CodexFixtureSegmentRecords `
                    -ThreadId $ambiguousThread `
                    -Prompt $fixture.Prompt `
                    -TurnId "$($fixture.SegmentId)-turn" `
                    -Timestamp '2026-08-27T05:00:00Z'))
    }
    Assert-ThrowsLike `
        -Action { Resolve-CodexThreadPath -ThreadId $ambiguousThread -CodexHome $ambiguousHome } `
        -Pattern 'Supply -LeafSegmentId' `
        -Label 'equal cumulative leaves fail as ambiguous'
    $explicit = Resolve-CodexThreadPath `
        -ThreadId $ambiguousThread `
        -CodexHome $ambiguousHome `
        -LeafSegmentId $ambiguousB
    Assert-Equal $explicit.SelectedSegmentId $ambiguousB 'explicit leaf resolves ambiguity'
    Assert-Equal $explicit.SelectionReason 'explicit-leaf-segment-id' 'explicit selection is reported'

    Assert-ThrowsLike `
        -Action { Resolve-CodexThreadPath -ThreadId 'not-a-uuid' -CodexHome $codexHome } `
        -Pattern 'Malformed Codex thread id' `
        -Label 'malformed logical thread id fails'

    # Replay the Desktop trigger with its actual defaults, isolated from the
    # caller's Codex home and output directory. UI events mirror ordinary
    # messages, but an async question has only an item_completed record.
    $desktopHome = Join-Path $temporaryRoot 'desktop-home'
    $desktopPath = Get-CodexFixtureRolloutPath -CodexHome $desktopHome -ThreadId $threadId `
        -Stamp '2026-12-21T00-00-00'
    $ts = '2026-12-21T00:00:00Z'
    $turn = @(New-CodexFixtureSegmentRecords -ThreadId $threadId -TurnId 'desktop' `
        -Prompt 'first request' -Timestamp $ts)
    $turn[3].payload.content = @(
        @{ type = 'input_text'; text = 'first ' }
        @{ type = 'input_text'; text = 'requ' }
        @{ type = 'input_text'; text = 'est' }
    )
    $turn[3].payload.internal_chat_message_metadata_passthrough = @{
        content_item_kinds = @('user.text', 'user.text', 'user.text')
    }
    $desktopRecords = @(
        $turn[0..2]
        @{ timestamp = $ts; type = 'response_item'; payload = @{
            type = 'message'; role = 'user'; content = @(
                @{ type = 'input_text'; text = 'workspace rules' }
                @{ type = 'input_text'; text = 'environment details' }
            )
            internal_chat_message_metadata_passthrough = @{
                content_item_kinds = @('agents_md.instructions', 'environments.environment_context')
            }
        } }
        $turn[3]
        @{ timestamp = $ts; type = 'event_msg'; payload = @{
            type = 'item_completed'; item = @{ type = 'UserMessage'; content = $turn[3].payload.content }
        } }
        @{ timestamp = $ts; type = 'response_item'; payload = @{
            type = 'message'; role = 'user'; content = @(@{ type = 'input_text'; text = 'skill body' })
            internal_chat_message_metadata_passthrough = @{
                content_item_metadata = @(@{ provenance = @{ type = 'skills' } })
            }
        } }
        @{ timestamp = $ts; type = 'response_item'; payload = @{
            type = 'message'; role = 'assistant'; phase = 'commentary'
            content = @(@{ type = 'output_text'; text = 'work update' })
        } }
        @{ timestamp = $ts; type = 'event_msg'; payload = @{
            type = 'item_completed'; item = @{
                type = 'AgentMessage'; phase = 'final_answer'; delivery = 'async'; id = 'question'
                content = @(@{ type = 'Text'; text = 'Which one?' })
            }
        } }
        @{ timestamp = $ts; type = 'response_item'; payload = @{
            type = 'message'; role = 'user'; content = @(
                @{ type = 'input_text'; text = 'page context' }
                @{ type = 'input_text'; text = '# AGENTS.md typed by user' }
                @{ type = 'input_image'; image_url = 'data:image/png;base64,AA==' }
            )
            internal_chat_message_metadata_passthrough = @{
                content_item_kinds = @('additional_content.page', 'user.text', 'user.image')
                content_item_metadata = @(
                    @{ provenance = @{ type = 'harness' } }
                    @{ provenance = @{ type = 'user' } }
                    @{ provenance = @{ type = 'user' } }
                )
            }
        } }
        @{ timestamp = $ts; type = 'event_msg'; payload = @{
            type = 'item_completed'; item = @{
                type = 'AgentMessage'; phase = 'final_answer'; content = $turn[4].payload.content
            }
        } }
        $turn[4]
        $turn[2] # Compaction repeats turn_context before task_complete.
        $turn[5]
        @{ timestamp = $ts; type = 'response_item'; payload = @{
            type = 'message'; role = 'user'; content = @(@{ type = 'input_text'; text = 'fork context' })
            internal_chat_message_metadata_passthrough = @{ content_item_kinds = @('unknown') }
        } }
    )
    [void](Write-CodexFixtureJsonl -Path $desktopPath -Records $desktopRecords)
    $wrapper = "$PSScriptRoot\..\codex-export\Export-CodexChat.ps1"
    $savedHome, $savedId, $savedDir = $env:CODEX_HOME, $env:CODEX_THREAD_ID, $env:JSO_EXPORT_DIR
    try
    {
        $env:CODEX_HOME = $desktopHome
        $env:JSO_EXPORT_DIR = Join-Path $temporaryRoot 'desktop-output'
        $env:CODEX_THREAD_ID = $null
        Assert-ThrowsLike { & $wrapper } 'No Codex thread id' 'trigger never guesses the latest thread'
        $env:CODEX_THREAD_ID = $threadId
        $trigger = & $wrapper 6>$null
        Assert-Equal $trigger.RolloutPath $desktopPath 'trigger resolves exact active thread'
        Assert-Equal $trigger.MarkdownPath (Join-Path $env:JSO_EXPORT_DIR "Codex-$threadId.md") 'trigger output'
        Assert-Equal $trigger.Stats.ExchangeCount 1 'a message sent mid-turn stays in its exchange'
        $md = [IO.File]::ReadAllText($trigger.MarkdownPath)
        Assert-True ($md -notmatch 'workspace rules|environment details|page context|skill body|work update|fork context') `
            'default Markdown omits injected context and commentary'
        Assert-True ($md.Contains('# AGENTS.md typed by user') -and $md.Contains('[image]')) `
            'user text and images survive mixed-origin messages'
        Assert-True (($md -notmatch '(?m)^# AGENTS\.md') -and $md.Contains('> **Aipithicus (mid-turn)**')) `
            'the mid-turn message renders as a mid-turn block, not a new prompt'
        $questionAt = $md.IndexOf('Which one?')
        $midTurnAt = $md.IndexOf('(mid-turn)')
        $replyAt = $md.IndexOf('response to first request')
        Assert-True ($questionAt -ge 0 -and $questionAt -lt $midTurnAt -and $midTurnAt -lt $replyAt) `
            'the mid-turn block sits between what was said before and after it'
        Assert-Equal ([regex]::Matches($md, 'Which one\?').Count) 1 'async question included once'
        Assert-Equal ([regex]::Matches($md, 'response to first request').Count) 1 'final reply included once'
        $rows = @(Get-Content -LiteralPath $trigger.ExchangesPath | ForEach-Object { $_ | ConvertFrom-Json })
        Assert-Equal $rows[0].records[0].text 'first request' 'split prompt rejoins exactly'
        Assert-Equal (@($rows[0].records | Where-Object delivery)[0].delivery) 'async' 'async delivery is preserved'
        Assert-Equal ($rows._status -join ',') 'completed' 'the turn has one exchange and one status'

        # Injected context is kept as synthetic records, never as prompts:
        # turn-start context, mid-turn skill text and the page context carried
        # by the mid-turn message all stay in the turn's exchange, in order.
        $syntheticOf = { param($row) @($row.records | Where-Object { $_._type -eq 'synthetic' }) }
        Assert-Equal ((& $syntheticOf $rows[0]) | ForEach-Object { "$($_.reason)=$($_.text)" } | Join-String -Separator '|') `
            ('agents_md.instructions=workspace rules|environments.environment_context=environment details|' +
                'skills=skill body|additional_content.page=page context') `
            'injected context is synthetic records with their source'
        $interjection = @($rows[0].records | Where-Object { $_._type -eq 'interjection' })
        Assert-Equal $interjection.Count 1 'the mid-turn message is one interjection'
        Assert-Equal $interjection[0].text "# AGENTS.md typed by user`n`n[image]" 'the interjection keeps only user content'
        $order = @($rows[0].records | ForEach-Object { $_._type })
        Assert-Equal $order[[Array]::IndexOf($order, 'interjection') + 1] 'synthetic' `
            'context carried by the mid-turn message follows it'
        foreach ($case in @(
                @{ Format = 'House'; Marker = '> **Aipithicus (mid-turn)**'; After = '**Final response**' }
                @{ Format = 'Diarized'; Marker = '**Aipithicus** (mid-turn)'; After = 'response to first request' }
                @{ Format = 'Dialogue'; Marker = 'Aipithicus (mid-turn):'; After = 'response to first request' }))
        {
            $formatted = ConvertTo-CodexMarkdown -ExchangesJsonlPath $trigger.ExchangesPath -Format $case.Format
            $markerAt = $formatted.IndexOf($case.Marker)
            Assert-True ($markerAt -gt $formatted.IndexOf('Which one?') -and $markerAt -lt $formatted.IndexOf($case.After)) `
                "$($case.Format) places the mid-turn message between the replies"
        }
        $fullExport = & $wrapper -Exclude @() -OutputPrefix full 6>$null
        $fullText = [IO.File]::ReadAllText($fullExport.MarkdownPath)
        Assert-True ($fullText.Contains('**[agents_md.instructions]**') -and $fullText.Contains('workspace rules') -and
            $fullText.Contains('page context') -and $fullText.Contains('fork context') -eq $false) `
            'an empty -Exclude renders injected context; a turn without a prompt adds nothing'
        $verboseExport = & $wrapper -Exclude synthetic -OutputPrefix verbose 6>$null
        $verboseText = [IO.File]::ReadAllText($verboseExport.MarkdownPath)
        Assert-True ($verboseText.Contains('work update') -and -not $verboseText.Contains('skill body')) `
            'verbose trigger includes commentary without injected skill text'
    }
    finally
    {
        $env:CODEX_HOME, $env:CODEX_THREAD_ID, $env:JSO_EXPORT_DIR = $savedHome, $savedId, $savedDir
    }

    # A Claude Code conversation imported into Codex Desktop: no turn_context,
    # turns named external-import-turn-N, tool use flattened into text blocks,
    # and Claude's harness records kept only as text.
    $importId = 'cccccccc-2222-4222-8222-cccccccccccc'
    $importHome = Join-Path $temporaryRoot 'import-home'
    $importPath = Get-CodexFixtureRolloutPath -CodexHome $importHome -ThreadId $importId `
        -Stamp '2026-07-06T02-00-38'
    $its = '2026-07-06T02:00:38Z'
    $importTurn = {
        param([int]$N, [string]$UserText, [string[]]$AssistantTexts)
        $turnId = "external-import-turn-$N"
        @{ timestamp = $its; type = 'event_msg'; payload = @{ type = 'task_started'; turn_id = $turnId } }
        @{ timestamp = $its; type = 'response_item'; payload = @{
                type = 'message'; role = 'user'; content = @(@{ type = 'input_text'; text = $UserText }) } }
        foreach ($assistantText in $AssistantTexts)
        {
            @{ timestamp = $its; type = 'response_item'; payload = @{
                    type = 'message'; role = 'assistant'; content = @(@{ type = 'output_text'; text = $assistantText }) } }
        }
        @{ timestamp = $its; type = 'event_msg'; payload = @{ type = 'task_complete'; turn_id = $turnId } }
    }
    $importRecords = @(
        (New-CodexFixtureSegmentRecords -ThreadId $importId -TurnId 'unused' -Prompt 'unused' -Timestamp $its)[0]
        & $importTurn 1 'implement the brief' @(
            "[external_agent_tool_call: Read]`nfile: D:\fixture\brief.md`n[/external_agent_tool_call]"
            "[external_agent_tool_call: Grep]`ninput: {`"pattern`":`"x`"}`n[/external_agent_tool_call]"
            "[external_agent_tool_result]`nbrief body`n[/external_agent_tool_result]"
            "[external_agent_tool_result]`ngrep hits`n[/external_agent_tool_result]"
            'Reading the brief first.'
            'Done: implemented.')
        & $importTurn 2 '[Request interrupted by user]' @()
        & $importTurn 3 "<task-notification>`n<task-id>t1</task-id>`nfinished`n</task-notification>" @(
            'Background task finished; results look good.')
        & $importTurn 4 "<system-reminder>ctx</system-reminder>`n`nsecond request" @('Second answer.')
        & $importTurn 5 '<command-name>/model</command-name>' @('Model set.')
    )
    [void](Write-CodexFixtureJsonl -Path $importPath -Records $importRecords)
    $importRun = Invoke-CodexThreadExport -ThreadId $importId -CodexHome $importHome `
        -WorkingDir (Join-Path $temporaryRoot 'import-work') -RunThrough Exchanges
    $importRows = @(Get-CodexExchanges -ThreadId $importId -SnapshotPath $importRun.SnapshotPath)
    Assert-Equal $importRows.Count 5 'each imported turn is one exchange'
    Assert-Equal (($importRows[0].records | ForEach-Object { if ($_.phase) { "$($_._type):$($_.phase)" } else { $_._type } }) -join ',') `
        'prompt,tool_call,tool_call,response:commentary,response:final_answer' `
        'imported tool use becomes tool calls; only the last text is the final reply'
    Assert-Equal (($importRows[0].records | Where-Object _type -eq 'tool_call' | ForEach-Object { "$($_.tool_name)>$($_.response.content)" }) -join '|') `
        'Read>brief body|Grep>grep hits' 'imported results answer their calls in order'
    Assert-Equal $importRows[0].records[1].input "file: D:\fixture\brief.md" 'imported call input is the call body'
    Assert-True ([bool]$importRows[0]._imported) 'imported exchanges are marked'
    Assert-Equal (($importRows[1..2] | ForEach-Object { "$($_.records[0]._type):$($_.records[0].reason)" }) -join '|') `
        'synthetic:interrupted|synthetic:task-notification' 'Claude harness records are synthetic, not prompts'
    Assert-Equal $importRows[3].records[0].text 'second request' 'leading system-reminder leaves an imported prompt'
    Assert-Equal $importRows[4].records[0].text '<command-name>/model</command-name>' 'imported slash command stays a prompt'

    $importExchanges = (Export-CodexExchanges -Exchanges $importRows -WorkingDir (Join-Path $temporaryRoot 'import-work') `
        -ThreadId $importId).ExchangesPath
    $importDefault = ConvertTo-CodexMarkdown -ExchangesJsonlPath $importExchanges
    Assert-Equal ([regex]::Matches($importDefault, '(?m)^# ').Count) 3 'only human prompts become headings'
    Assert-True (-not ($importDefault -match 'external_agent|brief body|Reading the brief|Request interrupted|task-notification')) `
        'default export leaves out imported tool use, progress notes and harness records'
    $doneAt = $importDefault.IndexOf('Done: implemented.')
    $backgroundAt = $importDefault.IndexOf('Background task finished')
    $secondAt = $importDefault.IndexOf('# second request')
    Assert-True ($doneAt -ge 0 -and $doneAt -lt $backgroundAt -and $backgroundAt -lt $secondAt) `
        'a reply to a harness record follows the previous prompt'
    $importFull = ConvertTo-CodexMarkdown -ExchangesJsonlPath $importExchanges -Exclude @()
    Assert-True ($importFull.Contains('**[tool: Read]**') -and $importFull.Contains('brief body') -and
        $importFull.Contains('**[interrupted]**') -and $importFull.Contains('Reading the brief first.')) `
        'an empty -Exclude renders imported tools, notes and harness records'

    Write-Host "PASS: $script:AssertionCount Codex export assertions" -ForegroundColor Green
}
finally
{
    if ([System.IO.Directory]::Exists($temporaryRoot))
    {
        $resolvedTemporaryRoot = [System.IO.Path]::GetFullPath($temporaryRoot)
        if (-not $resolvedTemporaryRoot.StartsWith(
                $temporaryBase, [StringComparison]::OrdinalIgnoreCase))
        {
            throw "Refusing to remove Codex test path outside the system temp directory: $resolvedTemporaryRoot"
        }
        Remove-Item -LiteralPath $resolvedTemporaryRoot -Recurse -Force
    }
}
