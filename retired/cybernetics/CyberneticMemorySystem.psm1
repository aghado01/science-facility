
class CyberneticMemorySystem {
    [string]$SequenceDirectory
    [string]$ProjectDirectory
    [string]$GlobalDirectory

    CyberneticMemorySystem([string]$sequenceRoot, [string]$projectRoot, [string]$globalRoot) {
        foreach ($path in @($sequenceRoot, $projectRoot, $globalRoot)) {
            if (-not (Test-Path -LiteralPath $path)) {
                New-Item -ItemType Directory -Path $path -Force | Out-Null
            }
        }

        $this.SequenceDirectory = $sequenceRoot
        $this.ProjectDirectory  = $projectRoot
        $this.GlobalDirectory   = $globalRoot
    }

    [string] ComputeContentHash([string]$text) {
        $bytes = [Encoding]::UTF8.GetBytes($text)
        $hashAlgorithm = [SHA256]::Create()
        try {
            $hashBytes = $hashAlgorithm.ComputeHash($bytes)
            return ([BitConverter]::ToString($hashBytes)).Replace('-', '').ToLowerInvariant()
        }
        finally {
            $hashAlgorithm.Dispose()
        }
    }

    [void] WriteSequenceEntry([string]$sessionId, [string]$text, [hashtable]$metadata) {
        $hash = $this.ComputeContentHash($text)
        $entry = @{
            sessionId = $sessionId
            hash      = $hash
            text      = $text
            metadata  = $metadata
            recorded  = [DateTime]::UtcNow.ToString('o')
        }

        $fileName = "sequence-$($sessionId).jsonl"
        $path = Join-Path -Path $this.SequenceDirectory -ChildPath $fileName
        $entry | ConvertTo-Json -Depth 6 | Add-Content -Path $path
    }

    [void] WriteProjectEntry([string]$workspaceRoot, [string]$text, [hashtable]$metadata) {
        $hash = $this.ComputeContentHash($text)
        $entry = @{
            workspace = $workspaceRoot
            hash      = $hash
            text      = $text
            metadata  = $metadata
            recorded  = [DateTime]::UtcNow.ToString('o')
        }

        $path = Join-Path -Path $this.ProjectDirectory -ChildPath 'project-log.jsonl'
        $entry | ConvertTo-Json -Depth 6 | Add-Content -Path $path
    }

    [void] WriteGlobalInsight([string]$text, [hashtable]$metadata) {
        $hash = $this.ComputeContentHash($text)
        $entry = @{
            hash     = $hash
            text     = $text
            metadata = $metadata
            recorded = [DateTime]::UtcNow.ToString('o')
        }

        $path = Join-Path -Path $this.GlobalDirectory -ChildPath 'global-log.jsonl'
        $entry | ConvertTo-Json -Depth 6 | Add-Content -Path $path
    }
}


class Cybernetics {
    [CyberneticSession]$Session
    [CyberneticConsole]$Console
    [CyberneticFeedback]$Feedback
    [string]$WorkspaceRoot
    [string]$MemoryRoot
    [bool]$Initialized

    Cybernetics([string]$workspaceRoot, [string]$memoryRoot) {
        $this.WorkspaceRoot = $workspaceRoot
        $this.MemoryRoot = $memoryRoot
    }

    [void] Initialize() {
        if ($this.Initialized) {
            return
        }

        $this.Session = [CyberneticSession]::new($this.WorkspaceRoot, $this.MemoryRoot)
        $this.Session.Start()

        $transcriptPath = Join-Path -Path $this.Session.SessionDirectory -ChildPath "console-$($this.Session.SessionId).transcript"
        $this.Console = [CyberneticConsole]::new($this.WorkspaceRoot, $transcriptPath)
        $this.Console.InstallPrompt($this.Session.SessionId)
        $this.Console.StartCapture()

        $this.Feedback = [CyberneticFeedback]::new()

        $this.Session.RecordEvent(
            'ConsoleInitialized',
            @{
                transcript = $transcriptPath
                prompt     = 'CyberneticPrompt'
                sessionId  = $this.Session.SessionId
                timestamp  = [DateTime]::UtcNow.ToString('o')
            }
        )

        $this.Initialized = $true
    }

    [void] Shutdown() {
        try {
            if ($null -ne $this.Console) {
                $this.Console.StopCapture()
                $this.Console.RestorePrompt()
            }
            if ($null -ne $this.Session) {
                $this.Session.RecordEvent(
                    'SessionEnded',
                    @{
                        Timestamp = [DateTime]::UtcNow.ToString('o')
                    }
                )
                $this.Session.Dispose()
            }
        }
        catch {
            # Ensure shutdown is best-effort
        }
    }
}

function Invoke-MemoryHousekeeping {
    <#
    .SYNOPSIS
        Routine cleanup: compress old dumps, compact memory, archive
    #>
    [CmdletBinding()]
    param()

    $copilotRoot = Find-CopilotRoot
    if (-not $copilotRoot) { return }

    # 1. Compress dumps older than 1 day
    $dumpsDir = Join-Path $copilotRoot "dumps"
    $oldDumps = Get-ChildItem $dumpsDir -Filter "*.psd" |
        Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-1) }

    foreach ($dump in $oldDumps) {
        # Apply additional compression (gzip)
        $gzPath = "$($dump.FullName).gz"
        if (-not (Test-Path $gzPath)) {
            $content = Get-Content $dump.FullName -Raw
            $compressed = if (Get-Command Compress-WhitespaceRuns -ErrorAction SilentlyContinue) {
                Compress-WhitespaceRuns -Text $content
            } else {
                [regex]::Replace($content, '\s+', ' ').Trim()
            }
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($compressed)

            $gzStream = [System.IO.File]::Create($gzPath)
            $gzWriter = New-Object System.IO.Compression.GZipStream($gzStream,
                [System.IO.Compression.CompressionMode]::Compress)
            $gzWriter.Write($bytes, 0, $bytes.Length)
            $gzWriter.Close()

            # Remove uncompressed original
            Remove-Item $dump.FullName
            Write-Verbose "Compressed: $($dump.Name) → $($dump.Name).gz"
        }
    }

    # 2. Rotate dumps older than 7 days
    $veryOldDumps = Get-ChildItem $dumpsDir -Filter "*.psd.gz" |
        Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-7) }

    foreach ($dump in $veryOldDumps) {
        Remove-Item $dump.FullName
        Write-Verbose "Rotated: $($dump.Name)"
    }

    # 3. Memory compaction (TODO: implement based on memory.psd schema)

    Write-Verbose "✓ Housekeeping complete"
}
