# chat-export/shared/jsonl.ps1 — Client-agnostic JSONL snapshot and exchange IR I/O
#
# Live-file snapshot uses ReadWrite|Delete sharing and drops an incomplete JSON
# tail. Exchange envelopes are written as canonical JSONL plus a .jidx.

$ErrorActionPreference = 'Stop'

. "$PSScriptRoot\..\..\jso-jackson\jso-jackson.ps1"

#region --- Source streams (plain and Zstandard) ---

class ChatZstdProcessStream : System.IO.Stream
{
    # Decoded bytes of a .zst file from a Python `compression.zstd` child
    # process. End of stream is reported only after the child exits cleanly,
    # so a decoder failure surfaces as an error, never as a silently truncated
    # transcript. Closing early (after reading only a header line) kills it.
    hidden [System.Diagnostics.Process] $Process
    hidden [System.IO.Stream] $Output
    hidden [System.Threading.Tasks.Task[string]] $ErrorText
    hidden [string] $SourcePath
    hidden [bool] $Finished

    ChatZstdProcessStream([string]$python, [string]$decoder, [string]$sourcePath)
    {
        $info = [System.Diagnostics.ProcessStartInfo]::new($python)
        foreach ($argument in @('-I', '-c', $decoder, $sourcePath)) { $info.ArgumentList.Add($argument) }
        $info.UseShellExecute = $false
        $info.CreateNoWindow = $true
        $info.RedirectStandardOutput = $true
        $info.RedirectStandardError = $true
        $this.SourcePath = $sourcePath
        $this.Process = [System.Diagnostics.Process]::Start($info)
        $this.Output = $this.Process.StandardOutput.BaseStream
        $this.ErrorText = $this.Process.StandardError.ReadToEndAsync()
    }

    [bool] get_CanRead() { return $true }
    [bool] get_CanSeek() { return $false }
    [bool] get_CanWrite() { return $false }
    [long] get_Length() { throw [System.NotSupportedException]::new('Decoded Zstandard streams have no length.') }
    [long] get_Position() { throw [System.NotSupportedException]::new('Decoded Zstandard streams are not seekable.') }
    [void] set_Position([long]$value) { throw [System.NotSupportedException]::new('Decoded Zstandard streams are not seekable.') }
    [void] Flush() { }
    [long] Seek([long]$offset, [System.IO.SeekOrigin]$origin) { throw [System.NotSupportedException]::new('Decoded Zstandard streams are not seekable.') }
    [void] SetLength([long]$value) { throw [System.NotSupportedException]::new() }
    [void] Write([byte[]]$buffer, [int]$offset, [int]$count) { throw [System.NotSupportedException]::new() }

    [int] Read([byte[]]$buffer, [int]$offset, [int]$count)
    {
        if ($count -eq 0) { return 0 }
        $read = $this.Output.Read($buffer, $offset, $count)
        if ($read -gt 0) { return $read }
        if (-not $this.Finished)
        {
            $this.Process.WaitForExit()
            $this.Finished = $true
            if ($this.Process.ExitCode -ne 0)
            {
                $detail = @(($this.ErrorText.Result.Trim() -split "`n") | Where-Object { $_.Trim() })
                $last = if ($detail.Count -gt 0) { $detail[-1].Trim() } else { 'no diagnostic output' }
                throw ("Zstandard decoding failed (exit $($this.Process.ExitCode)) for " +
                    "$($this.SourcePath): $last")
            }
        }
        return 0
    }

    [void] Close()
    {
        if ($null -eq $this.Process) { return }
        try { if (-not $this.Process.HasExited) { $this.Process.Kill($true) } } catch {}
        try { $this.Output.Dispose() } catch {}
        $this.Process.Dispose()
        $this.Process = $null
    }
}

# Streams the decoded file to stdout. The path arrives as an argument, never
# interpolated into code; -I keeps the child isolated from the working folder.
$script:ChatZstdPythonDecoder = @'
import shutil
import sys
from compression import zstd

with zstd.open(sys.argv[1], "rb") as source:
    shutil.copyfileobj(source, sys.stdout.buffer, 1 << 20)
sys.stdout.buffer.flush()
'@

function script:Get-ChatZstdPython
{
    # The real interpreter executable of a Python 3.14+ whose standard library
    # has compression.zstd, resolved once per session. `python` on PATH can be
    # a launcher shim (pyenv-win's python.bat runs through cmd.exe, which
    # mangles quoted program text), so the shim is asked only for
    # sys.executable, with a quote-free command, and that path is launched.
    param([string]$SourcePath)

    if ($script:ChatZstdPython) { return $script:ChatZstdPython }
    foreach ($name in @('python', 'python3'))
    {
        $command = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if (-not $command) { continue }
        $executable = & $command.Source -I -c 'import sys, compression.zstd; print(sys.executable)' 2>$null |
            Select-Object -Last 1
        if ($LASTEXITCODE -eq 0 -and $executable -and [System.IO.File]::Exists($executable.Trim()))
        {
            $script:ChatZstdPython = $executable.Trim()
            return $script:ChatZstdPython
        }
    }
    throw ("Compressed source needs PowerShell on .NET 11 or newer (Codex's bundled runtime " +
        "has it) or Python 3.14+ on PATH for compression.zstd: $SourcePath")
}

function Open-ChatSourceStream
{
    <#
    .SYNOPSIS
        Open a provider source file as a stream of its decoded bytes.
    .DESCRIPTION
        A plain file opens as a FileStream with ReadWrite|Delete sharing, so a
        live writer can keep appending. A `.zst` file opens as a non-seekable
        stream of its decompressed bytes, so offsets read from it refer to the
        original, uncompressed file. Nothing is decompressed to disk.

        The Zstandard decoder is .NET's ZstandardStream when the runtime has it
        (PowerShell on .NET 11 or newer, such as Codex's bundled runtime), and
        otherwise Python 3.14+'s standard-library compression.zstd, streamed
        from a child process.
    .PARAMETER ZstdDecoder
        Auto (default) prefers .NET and falls back to Python. DotNet and Python
        force one decoder; the tests use them to cover both paths.
    #>
    param(
        [Parameter(Mandatory)]
        [string]$Path,

        [ValidateSet('Auto', 'DotNet', 'Python')]
        [string]$ZstdDecoder = 'Auto'
    )

    $share = [System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete
    if (-not $Path.EndsWith('.zst', [StringComparison]::OrdinalIgnoreCase))
    {
        return [System.IO.File]::Open($Path, 'Open', 'Read', $share)
    }

    $hasDotNet = [bool]('System.IO.Compression.ZstandardStream' -as [type])
    if ($ZstdDecoder -eq 'DotNet' -or ($ZstdDecoder -eq 'Auto' -and $hasDotNet))
    {
        if (-not $hasDotNet)
        {
            throw "Zstandard decoding with .NET requires PowerShell on .NET 11 or newer: $Path"
        }
        $file = [System.IO.File]::Open($Path, 'Open', 'Read', $share)
        try
        {
            return [System.IO.Compression.ZstandardStream]::new(
                $file, [System.IO.Compression.CompressionMode]::Decompress)
        }
        catch
        {
            $file.Dispose()
            throw
        }
    }

    if (-not [System.IO.File]::Exists($Path))
    {
        throw [System.IO.FileNotFoundException]::new("Source file not found: $Path", $Path)
    }
    $python = script:Get-ChatZstdPython -SourcePath $Path
    return [ChatZstdProcessStream]::new($python, $script:ChatZstdPythonDecoder, $Path)
}

#endregion

function ConvertFrom-ChatJsonString
{
    param([object]$Value)

    if ($null -eq $Value) { return $null }
    if ($Value -isnot [string]) { return $Value }
    if ([string]::IsNullOrWhiteSpace($Value)) { return $Value }

    try { return ($Value | ConvertFrom-Json -Depth 100 -NoEnumerate) }
    catch { return $Value }
}

function Assert-ChatFrozenSourceContract
{
    <#
    .SYNOPSIS
        Validate the provider-to-shared frozen-source boundary.
    .DESCRIPTION
        Provider adapters may freeze one file, merge sessions, or reconstruct a
        physical-segment chain. Downstream stages receive the same required
        surface: a stable JSONL snapshot and index, record count, tail status,
        and primary source path. Provider-specific provenance is additive.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [object]$FrozenSource
    )

    process
    {
        foreach ($propertyName in @(
                'SnapshotPath', 'IndexPath', 'LineCount', 'TailDropped', 'SourcePath'))
        {
            if ($FrozenSource.PSObject.Properties.Name -notcontains $propertyName)
            {
                throw "Frozen-source result is missing required property '$propertyName'."
            }
        }

        if ([string]::IsNullOrWhiteSpace([string]$FrozenSource.SnapshotPath) -or
            -not [System.IO.File]::Exists([string]$FrozenSource.SnapshotPath))
        {
            throw "Frozen-source snapshot does not exist: $($FrozenSource.SnapshotPath)"
        }
        if ([string]::IsNullOrWhiteSpace([string]$FrozenSource.IndexPath) -or
            -not [System.IO.File]::Exists([string]$FrozenSource.IndexPath))
        {
            throw "Frozen-source index does not exist: $($FrozenSource.IndexPath)"
        }
        if ([string]::IsNullOrWhiteSpace([string]$FrozenSource.SourcePath))
        {
            throw 'Frozen-source primary SourcePath is empty.'
        }

        [long]$lineCount = 0
        try { $lineCount = [long]$FrozenSource.LineCount }
        catch { throw "Frozen-source LineCount is not an integer: '$($FrozenSource.LineCount)'." }
        if ($lineCount -lt 0)
        {
            throw "Frozen-source LineCount cannot be negative: $lineCount."
        }

        return $FrozenSource
    }
}

function New-ChatJsonlSnapshot
{
    <#
    .SYNOPSIS
        Snapshot an actively appended JSONL file and build its .jidx.
    .DESCRIPTION
        The source may still be open for append. This reader uses
        FileShare.ReadWrite|Delete, then drops an incomplete JSON tail if the
        snapshot races an in-progress write.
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
        throw "JSONL source not found: $SourcePath"
    }
    [void][System.IO.Directory]::CreateDirectory($WorkingDir)
    if ([string]::IsNullOrWhiteSpace($FileName))
    {
        $FileName = [System.IO.Path]::GetFileName($SourcePath)
    }

    $snapshotPath = [System.IO.Path]::Combine($WorkingDir, $FileName)
    $indexPath = [System.IO.Path]::ChangeExtension($snapshotPath, '.jidx')
    $encoding = [System.Text.UTF8Encoding]::new($false)
    $share = [System.IO.FileShare]::ReadWrite -bor [System.IO.FileShare]::Delete
    $lineCount = 0
    $lastLine = $null

    $srcFs = [System.IO.FileStream]::new(
        $SourcePath, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, $share)
    $srcReader = [System.IO.StreamReader]::new($srcFs, $encoding)
    $dstFs = [System.IO.FileStream]::new(
        $snapshotPath, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)

    try
    {
        while ($null -ne ($line = $srcReader.ReadLine()))
        {
            $trimmed = $line.Trim()
            if ($trimmed.Length -eq 0) { continue }
            $bytes = $encoding.GetBytes($trimmed)
            $dstFs.Write($bytes, 0, $bytes.Length)
            $dstFs.WriteByte(0x0A)
            $lineCount++
            $lastLine = $trimmed
        }
    }
    finally
    {
        $dstFs.Dispose()
        $srcReader.Dispose()
        $srcFs.Dispose()
    }

    $tailDropped = $false
    if ($lastLine)
    {
        try
        {
            $tailDocument = [System.Text.Json.JsonDocument]::Parse($lastLine)
            $tailDocument.Dispose()
        }
        catch
        {
            $tailDropped = $true
            $lineCount--
            $truncFs = [System.IO.FileStream]::new(
                $snapshotPath,
                [System.IO.FileMode]::Open,
                [System.IO.FileAccess]::ReadWrite)
            try
            {
                [long]$newLength = 0
                for ([long]$position = $truncFs.Length - 2; $position -ge 0; $position--)
                {
                    $truncFs.Position = $position
                    if ($truncFs.ReadByte() -eq 0x0A)
                    {
                        $newLength = $position + 1
                        break
                    }
                }
                $truncFs.SetLength($newLength)
            }
            finally { $truncFs.Dispose() }
        }
    }

    $idx = [JsonlIndex]::Build($snapshotPath, $indexPath)
    $result = [pscustomobject]@{
        SnapshotPath = $snapshotPath
        IndexPath    = $indexPath
        LineCount    = $idx.LineCount
        TailDropped  = $tailDropped
        SourcePath   = $SourcePath
        SourcePaths  = @($SourcePath)
        SourceCount  = 1
        Fragmented   = $false
    }
    return Assert-ChatFrozenSourceContract -FrozenSource $result
}

function Export-ChatExchanges
{
    <#
    .SYNOPSIS
        Write one canonical JSONL record per exchange envelope and build a .jidx.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [AllowEmptyCollection()]
        [object[]]$Exchanges,

        [Parameter(Mandatory)]
        [string]$WorkingDir,

        [Parameter(Mandatory)]
        [string]$Identity,

        [string]$OutputPrefix = 'thread'
    )

    $exchangeDir = [System.IO.Path]::Combine($WorkingDir, 'exchanges')
    [void][System.IO.Directory]::CreateDirectory($exchangeDir)
    $path = [System.IO.Path]::Combine(
        $exchangeDir, "$OutputPrefix-$Identity.jsonl")
    $encoding = [System.Text.UTF8Encoding]::new($false)
    $fs = [System.IO.FileStream]::new(
        $path, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
    try
    {
        foreach ($exchange in $Exchanges)
        {
            $json = ConvertTo-CanonicalJson -InputObject $exchange -Compress
            $bytes = $encoding.GetBytes($json)
            $fs.Write($bytes, 0, $bytes.Length)
            $fs.WriteByte(0x0A)
        }
    }
    finally { $fs.Dispose() }

    $indexPath = [System.IO.Path]::ChangeExtension($path, '.jidx')
    $idx = [JsonlIndex]::Build($path, $indexPath)
    return [pscustomobject]@{
        ExchangesPath = $path
        IndexPath     = $indexPath
        ExchangeCount = $idx.LineCount
    }
}

function Resolve-ChatRunDir
{
    <#
    .SYNOPSIS
        Resolve a relocatable working root plus a UTC runstamp subdirectory.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$WorkingDir,

        [string]$RunStamp
    )

    $resolvedRoot = [System.IO.Path]::GetFullPath($WorkingDir)
    if ([string]::IsNullOrWhiteSpace($RunStamp))
    {
        $RunStamp = Get-JobTimestamp
    }
    if ($RunStamp -notmatch '^[0-9]{8}_[0-9]{6}$')
    {
        throw "Malformed run stamp '$RunStamp'. Expected UTC yyyyMMdd_HHmmss."
    }

    $runDir = [System.IO.Path]::Combine($resolvedRoot, $RunStamp)
    [void][System.IO.Directory]::CreateDirectory($runDir)
    return [pscustomobject]@{
        WorkingDir = $resolvedRoot
        RunStamp   = $RunStamp
        RunDir     = $runDir
    }
}

function Resolve-ChatMarkdownPath
{
    <#
    .SYNOPSIS
        Choose the Markdown deliverable path without embedding client defaults.
    #>
    [CmdletBinding()]
    param(
        [string]$MarkdownPath,
        [string]$MarkdownDir,
        [Parameter(Mandatory)]
        [string]$RunDir,
        [Parameter(Mandatory)]
        [string]$OutputPrefix,
        [Parameter(Mandatory)]
        [string]$Identity
    )

    $fileName = "$OutputPrefix-$Identity.md"
    if ($MarkdownPath)
    {
        return [System.IO.Path]::GetFullPath($MarkdownPath)
    }
    if ($MarkdownDir)
    {
        return [System.IO.Path]::GetFullPath(
            [System.IO.Path]::Combine($MarkdownDir, $fileName))
    }
    if ($env:JSO_EXPORT_DIR)
    {
        return [System.IO.Path]::GetFullPath(
            [System.IO.Path]::Combine($env:JSO_EXPORT_DIR, $fileName))
    }
    return [System.IO.Path]::Combine($RunDir, 'output', $fileName)
}
