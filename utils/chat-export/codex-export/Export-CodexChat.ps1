<#
.SYNOPSIS
    Export a Codex task to exchange-envelope JSONL and Markdown.

.DESCRIPTION
    Agent-facing entry point. In a Codex task, the current thread id is supplied
    by $env:CODEX_THREAD_ID, so the normal invocation needs no arguments:

        & "D:\aghado01\science-facility\utils\chat-export\codex-export\Export-CodexChat.ps1"

    The command above is the complete agent contract. Do not read or dot-source
    this script or its helper modules merely to learn how to export; inspect the
    implementation only when the user explicitly asks to debug or change it.

    Report the returned paths. Do not read the generated transcript back into
    the task context.

.PARAMETER ThreadId
    Codex thread UUID. Defaults to $env:CODEX_THREAD_ID and fails loudly when
    neither is available.

.PARAMETER MarkdownDir
    Destination for the Markdown artifact. Defaults to $env:JSO_EXPORT_DIR,
    then D:\aghado01\.discussion.

.PARAMETER LeafSegmentId
    Optional physical rollout-segment UUID. Use only to resolve a genuine tie
    between canonical graph leaves; normal exports select the unique leaf with
    the greatest cumulative logical ordinal.

.PARAMETER Exclude
    Components omitted from Markdown only, named in the shared client-neutral
    vocabulary (chat-export-vocabulary.ps1 lists each option's meaning and
    what it removes from Codex records). The exchanges IR always retains the
    normalized records. Pass @() to render everything.

.PARAMETER NormalizeWhitespace
    Controls the shared final-Markdown whitespace and Unicode postprocessor.
    Defaults to $true. Use -NormalizeWhitespace:$false for forensic comparison
    with the renderer's pre-postprocessor Markdown. Canonical JSONL is unaffected.

.PARAMETER OutputEncoding
    Markdown file encoding. Utf8 (default) preserves the existing BOM-less
    output. Utf16LE is an opt-in code-unit-preserving forensic format with an
    FF FE byte-order mark. Canonical JSONL remains UTF-8.
#>
[CmdletBinding()]
param(
    [string]$ThreadId = $env:CODEX_THREAD_ID,

    [string]$MarkdownDir,

    [string]$WorkingDir,

    [string]$RunStamp,

    # Validated against the shared vocabulary (chat-export-vocabulary.ps1) by
    # the library; the default is applied once that file is loaded.
    [string[]]$Exclude,

    [ValidateSet('Diarized', 'Dialogue', 'Structural', 'House')]
    [string]$Format = 'Structural',

    [string]$OutputPrefix = 'Codex',

    [string]$UserLabel = 'Aipithicus',

    [AllowNull()]
    [Nullable[int]]$MaxToolInputLength = 500,

    [bool]$NormalizeWhitespace = $true,

    [ValidateSet('Utf8', 'Utf16LE')]
    [string]$OutputEncoding = 'Utf8',

    [string]$LeafSegmentId
)

$ErrorActionPreference = 'Stop'

. "$PSScriptRoot\codex-jso-run.ps1"

if (-not $PSBoundParameters.ContainsKey('Exclude')) { $Exclude = [ChatExportExclude]::ModelFeeding() }

if ([string]::IsNullOrWhiteSpace($ThreadId))
{
    throw ('No Codex thread id. $env:CODEX_THREAD_ID is empty and -ThreadId ' +
        'was not supplied. Refusing to guess which rollout to export.')
}

if ([string]::IsNullOrWhiteSpace($MarkdownDir))
{
    $MarkdownDir = $env:JSO_EXPORT_DIR
}
if ([string]::IsNullOrWhiteSpace($MarkdownDir))
{
    $MarkdownDir = 'D:\aghado01\.discussion'
}

$result = Invoke-CodexThreadExport `
    -ThreadId $ThreadId `
    -LeafSegmentId $LeafSegmentId `
    -WorkingDir $WorkingDir `
    -RunStamp $RunStamp `
    -MarkdownDir $MarkdownDir `
    -OutputPrefix $OutputPrefix `
    -Format $Format `
    -Exclude $Exclude `
    -UserLabel $UserLabel `
    -MaxToolInputLength $MaxToolInputLength `
    -NormalizeWhitespace $NormalizeWhitespace `
    -OutputEncoding $OutputEncoding

Write-Host "`nExported Markdown → $($result.MarkdownPath)" -ForegroundColor Green
Write-Host "Exchange IR      → $($result.ExchangesPath)" -ForegroundColor Green

return [pscustomobject]@{
    MarkdownPath  = $result.MarkdownPath
    ExchangesPath = $result.ExchangesPath
    ThreadId      = $result.ThreadId
    RolloutPath   = $result.RolloutPath
    SelectedSegmentId = $result.SelectedSegmentId
    WorkingDir    = $result.WorkingDir
    RunStamp      = $result.RunStamp
    RunDir        = $result.RunDir
    NormalizeWhitespace = $result.NormalizeWhitespace
    OutputEncoding = $result.OutputEncoding
    Stats         = $result.Stats
}
