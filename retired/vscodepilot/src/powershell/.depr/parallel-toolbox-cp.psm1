#Requires -Version 7.2

<#
.SYNOPSIS
    Parallel processing toolbox inspired by MATLAB's legendary original implemented for PowerShell and adapted for VsCodePilot extension.

.DESCRIPTION
    User-friendly parallel processing module adapted for Copilot Chat integration.
    Provides simple, composable parallel loops with async job support.

    Features:
      - parfor, parforeach, parrange: Simple parallel loop wrappers
      - parwhile, paruntil: Conditional parallel loops
      - Invoke-ParallelBatchProcessing: High-level batch file processor
      - Signal file support for async job detection
      - Thread-safe result collection optimized for PowerShell 7.2+
      - Error handling per item

    Performance Optimizations for PowerShell 7.2+:
      - Uses optimized += operator (10-100x faster than PS 7.0-7.1)
      - Leverages improved runspace pool management
      - Takes advantage of enhanced parallel foreach capabilities

.NOTES
    Author: azriy
    Adapted for: VsCodePilot Extension
    Requires: PowerShell 7.2 or later (for optimal performance)
    Uses: RunspacePool for robust parallelism

.LINK
    https://github.com/azriy/vscodepilot
#>

# ============================================================
# HELPER FUNCTIONS
# ============================================================

function EnforceThrottleLimit {
    <#
    .SYNOPSIS
        Ensures ThrottleLimit doesn't exceed available processors.

    .DESCRIPTION
        Enforces sane throttle limits based on system resources.
        Uses [Environment]::ProcessorCount for logical processor detection.
    #>
    [CmdletBinding()]
    [OutputType([int])]
    param(
        [int]$ThrottleLimit = [Environment]::ProcessorCount
    )

    $maxCores = [Environment]::ProcessorCount

    if ($ThrottleLimit -gt $maxCores) {
        Write-Warning "ThrottleLimit ($ThrottleLimit) exceeds logical processor count ($maxCores). Using $maxCores."
        return $maxCores
    }

    if ($ThrottleLimit -lt 1) {
        Write-Warning "ThrottleLimit must be at least 1. Using 1."
        return 1
    }

    return $ThrottleLimit
}

function Test-JobCancellation {
    <#
    .SYNOPSIS
        Checks if a cancellation signal file exists for a job.

    .DESCRIPTION
        Used by parallel loops to check if the TypeScript extension
        has requested cancellation via a signal file.

        Optimized for minimal I/O overhead with fast path testing.
    #>
    [CmdletBinding()]
    [OutputType([bool])]
    param(
        [string]$CancelSignalPath
    )

    # Fast path: empty or whitespace
    if ([string]::IsNullOrWhiteSpace($CancelSignalPath)) {
        return $false
    }

    # Use Test-Path with -PathType Leaf for precise file detection
    return (Test-Path -LiteralPath $CancelSignalPath -PathType Leaf -ErrorAction Ignore)
}

# ============================================================
# CORE PARALLEL LOOP ENGINE (7.2+ Optimized)
# ============================================================

function ParallelLoop {
    <#
    .SYNOPSIS
        Core parallel loop engine supporting multiple loop types.

    .DESCRIPTION
        Unified parallel execution engine that handles:
        - foreach: Iterate over collection
        - for: Iterate 0 to N-1
        - range: Iterate over range (e.g., 1..100)
        - while: Loop while condition is true
        - until: Loop until condition is true

        Supports cancellation via signal file monitoring.

        PERFORMANCE NOTES (PowerShell 7.2+):
        - Uses optimized += operator for result collection (10-100x faster)
        - Runspace pool automatically reuses runspaces (7.1+ default)
        - Array concatenation is now efficient, no need for ArrayList workarounds
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [ValidateSet('for', 'foreach', 'while', 'until', 'range')]
        [string]$LoopType,

        [Parameter(Mandatory)]
        $Data,

        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [scriptblock]$Condition,

        [Parameter(Mandatory)]
        [scriptblock]$ScriptBlock,

        [string]$CancelSignalPath
    )

    $ThrottleLimit = EnforceThrottleLimit -ThrottleLimit $ThrottleLimit

    # PowerShell 7.2+: Array initialization is optimized, += is fast
    $runspaces = @()

    # Create runspace pool (automatically reuses runspaces in 7.1+)
    $pool = [runspacefactory]::CreateRunspacePool(1, $ThrottleLimit)
    $pool.Open()

    try {
        # Dispatch work based on loop type
        switch ($LoopType) {
            'foreach' {
                foreach ($item in $Data) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $pool
                    [void]$ps.AddScript($ScriptBlock).AddArgument($item)

                    # PowerShell 7.2+: += is now efficient, no need for List<T>
                    $runspaces += [PSCustomObject]@{
                        Pipe   = $ps
                        Handle = $ps.BeginInvoke()
                    }
                }
            }

            'for' {
                for ($i = 0; $i -lt $Data; $i++) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $pool
                    [void]$ps.AddScript($ScriptBlock).AddArgument($i)

                    $runspaces += [PSCustomObject]@{
                        Pipe   = $ps
                        Handle = $ps.BeginInvoke()
                    }
                }
            }

            'range' {
                foreach ($i in $Data) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $pool
                    [void]$ps.AddScript($ScriptBlock).AddArgument($i)

                    $runspaces += [PSCustomObject]@{
                        Pipe   = $ps
                        Handle = $ps.BeginInvoke()
                    }
                }
            }

            'while' {
                $counter = 0
                while (& $Condition) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $pool
                    [void]$ps.AddScript($ScriptBlock).AddArgument($counter)

                    $runspaces += [PSCustomObject]@{
                        Pipe   = $ps
                        Handle = $ps.BeginInvoke()
                    }

                    $counter++

                    # Safety: prevent infinite loop runaway
                    if ($counter -gt 1000000) {
                        Write-Warning "While loop exceeded 1,000,000 iterations. Breaking."
                        break
                    }
                }
            }

            'until' {
                $counter = 0
                while (-not (& $Condition)) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $pool
                    [void]$ps.AddScript($ScriptBlock).AddArgument($counter)

                    $runspaces += [PSCustomObject]@{
                        Pipe   = $ps
                        Handle = $ps.BeginInvoke()
                    }

                    $counter++

                    # Safety: prevent infinite loop runaway
                    if ($counter -gt 1000000) {
                        Write-Warning "Until loop exceeded 1,000,000 iterations. Breaking."
                        break
                    }
                }
            }
        }

        # Collect results with optimized += (PowerShell 7.2+)
        $results = @()
        $cancelled = $false
        $lastCancelCheck = [DateTime]::Now

        foreach ($r in $runspaces) {
            # Check for cancellation periodically (every 500ms instead of every item)
            # This improves performance for large result sets
            $now = [DateTime]::Now
            if (($now - $lastCancelCheck).TotalMilliseconds -ge 500) {
                if (Test-JobCancellation -CancelSignalPath $CancelSignalPath) {
                    $cancelled = $true
                    Write-Warning "Job cancellation detected. Stopping result collection."

                    # Stop all remaining runspaces
                    foreach ($remaining in $runspaces) {
                        try {
                            if (-not $remaining.Handle.IsCompleted) {
                                $remaining.Pipe.Stop()
                            }
                        }
                        catch {
                            # Best effort stop - don't throw
                        }
                        finally {
                            $remaining.Pipe.Dispose()
                        }
                    }

                    break
                }
                $lastCancelCheck = $now
            }

            try {
                # Collect output from completed runspace
                $output = $r.Pipe.EndInvoke($r.Handle)
                $errors = $r.Pipe.Streams.Error

                if ($errors.Count -gt 0) {
                    # Include errors in results for transparency
                    foreach ($err in $errors) {
                        $results += [PSCustomObject]@{
                            Error = $err.Exception.Message
                            Type  = 'Error'
                        }
                    }
                }
                else {
                    # Add successful output
                    # PowerShell 7.2+: += handles collections efficiently
                    if ($null -ne $output) {
                        if ($output -is [System.Collections.IEnumerable] -and $output -isnot [string]) {
                            # Flatten collections into results array
                            $results += @($output)
                        }
                        else {
                            # Single result
                            $results += $output
                        }
                    }
                }
            }
            catch {
                # Capture any EndInvoke errors
                $results += [PSCustomObject]@{
                    Error = $_.Exception.Message
                    Type  = 'InvocationError'
                }
            }
            finally {
                # Always dispose runspace
                $r.Pipe.Dispose()
            }
        }

        # If cancelled, add cancellation metadata to results
        if ($cancelled) {
            $results += [PSCustomObject]@{
                Cancelled = $true
                Message   = 'Job was cancelled by user'
                Timestamp = (Get-Date).ToString('o')
            }
        }

        return $results
    }
    finally {
        # Always clean up pool
        $pool.Close()
        $pool.Dispose()
    }
}

# ============================================================
# USER-FRIENDLY PARALLEL LOOP WRAPPERS
# ============================================================

function parfor {
    <#
    .SYNOPSIS
        Parallel for loop (0 to N-1).

    .DESCRIPTION
        Executes a scriptblock N times in parallel, passing iteration index as parameter.
        Optimized for PowerShell 7.2+ with fast array operations.

    .EXAMPLE
        parfor 10 { param($i) "Iteration $i" }

    .EXAMPLE
        parfor 100 { param($i) Get-Process | Select-Object -First 1 } -ThrottleLimit 8
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, Position = 0)]
        [ValidateRange(0, [int]::MaxValue)]
        [int]$Count,

        [Parameter(Mandatory, Position = 1)]
        [scriptblock]$ScriptBlock,

        [ValidateRange(1, 128)]
        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [string]$CancelSignalPath
    )

    $ThrottleLimit = EnforceThrottleLimit -ThrottleLimit $ThrottleLimit

    $params = @{
        LoopType      = 'for'
        Data          = $Count
        ScriptBlock   = $ScriptBlock
        ThrottleLimit = $ThrottleLimit
    }

    if ($CancelSignalPath) {
        $params.CancelSignalPath = $CancelSignalPath
    }

    ParallelLoop @params
}

function parforeach {
    <#
    .SYNOPSIS
        Parallel foreach over a collection.

    .DESCRIPTION
        Executes a scriptblock for each item in a collection in parallel.
        Supports pipeline input with begin/process/end blocks.
        Optimized for PowerShell 7.2+ with efficient array concatenation.

    .EXAMPLE
        parforeach @(1..10) { param($n) $n * 2 }

    .EXAMPLE
        $files = Get-ChildItem -Recurse
        parforeach $files { param($f) Get-FileHash $f.FullName }

    .EXAMPLE
        Get-ChildItem -Recurse | parforeach { param($f) $f.Length } -ThrottleLimit 4
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, Position = 0, ValueFromPipeline)]
        [object[]]$Data,

        [Parameter(Mandatory, Position = 1)]
        [scriptblock]$ScriptBlock,

        [ValidateRange(1, 128)]
        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [string]$CancelSignalPath
    )

    begin {
        # PowerShell 7.2+: Array initialization and += are optimized
        $items = @()
    }

    process {
        # Accumulate pipeline input efficiently (7.2+ optimized +=)
        $items += $Data
    }

    end {
        $ThrottleLimit = EnforceThrottleLimit -ThrottleLimit $ThrottleLimit

        $params = @{
            LoopType      = 'foreach'
            Data          = $items
            ScriptBlock   = $ScriptBlock
            ThrottleLimit = $ThrottleLimit
        }

        if ($CancelSignalPath) {
            $params.CancelSignalPath = $CancelSignalPath
        }

        ParallelLoop @params
    }
}

function parrange {
    <#
    .SYNOPSIS
        Parallel iteration over a range.

    .DESCRIPTION
        Executes a scriptblock for each item in a numeric range in parallel.
        Optimized for PowerShell 7.2+ performance.

    .EXAMPLE
        parrange (1..100) { param($n) $n * $n }

    .EXAMPLE
        parrange (10..20) { param($n) "Number: $n" } -ThrottleLimit 2
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, Position = 0)]
        [object[]]$Range,

        [Parameter(Mandatory, Position = 1)]
        [scriptblock]$ScriptBlock,

        [ValidateRange(1, 128)]
        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [string]$CancelSignalPath
    )

    $ThrottleLimit = EnforceThrottleLimit -ThrottleLimit $ThrottleLimit

    $params = @{
        LoopType      = 'range'
        Data          = $Range
        ScriptBlock   = $ScriptBlock
        ThrottleLimit = $ThrottleLimit
    }

    if ($CancelSignalPath) {
        $params.CancelSignalPath = $CancelSignalPath
    }

    ParallelLoop @params
}

function parwhile {
    <#
    .SYNOPSIS
        Parallel while loop (runs while condition is true).

    .DESCRIPTION
        Executes a scriptblock repeatedly in parallel while condition evaluates to true.
        Includes safety limit of 1,000,000 iterations to prevent runaway loops.

    .EXAMPLE
        $counter = 0
        parwhile { $counter -lt 10 } { param($i) $script:counter++; "Item $i" }
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, Position = 0)]
        [scriptblock]$Condition,

        [Parameter(Mandatory, Position = 1)]
        [scriptblock]$ScriptBlock,

        [ValidateRange(1, 128)]
        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [string]$CancelSignalPath
    )

    $ThrottleLimit = EnforceThrottleLimit -ThrottleLimit $ThrottleLimit

    $params = @{
        LoopType      = 'while'
        Data          = 0
        Condition     = $Condition
        ScriptBlock   = $ScriptBlock
        ThrottleLimit = $ThrottleLimit
    }

    if ($CancelSignalPath) {
        $params.CancelSignalPath = $CancelSignalPath
    }

    ParallelLoop @params
}

function paruntil {
    <#
    .SYNOPSIS
        Parallel until loop (runs until condition is true).

    .DESCRIPTION
        Executes a scriptblock repeatedly in parallel until condition evaluates to true.
        Includes safety limit of 1,000,000 iterations to prevent runaway loops.

    .EXAMPLE
        $counter = 0
        paruntil { $counter -ge 10 } { param($i) $script:counter++; "Item $i" }
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, Position = 0)]
        [scriptblock]$Condition,

        [Parameter(Mandatory, Position = 1)]
        [scriptblock]$ScriptBlock,

        [ValidateRange(1, 128)]
        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [string]$CancelSignalPath
    )

    $ThrottleLimit = EnforceThrottleLimit -ThrottleLimit $ThrottleLimit

    $params = @{
        LoopType      = 'until'
        Data          = 0
        Condition     = $Condition
        ScriptBlock   = $ScriptBlock
        ThrottleLimit = $ThrottleLimit
    }

    if ($CancelSignalPath) {
        $params.CancelSignalPath = $CancelSignalPath
    }

    ParallelLoop @params
}

# ============================================================
# HIGH-LEVEL BATCH PROCESSING
# ============================================================

function Invoke-ParallelBatchProcessing {
    <#
    .SYNOPSIS
        Process files in parallel with built-in processing types.

    .DESCRIPTION
        High-level batch file processor supporting:
        - FileHash: Calculate file hashes
        - FileStats: Collect file metadata
        - TextProcessing: Count lines in text files
        - LogAnalysis: Count ERROR occurrences in logs

        Optimized for PowerShell 7.2+ with efficient result collection.

    .EXAMPLE
        Invoke-ParallelBatchProcessing -InputPath .\logs -OutputPath .\results.json -ProcessingType LogAnalysis

    .EXAMPLE
        Invoke-ParallelBatchProcessing -InputPath .\src -ProcessingType FileHash -ThrottleLimit 4
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [ValidateScript({ Test-Path $_ })]
        [string]$InputPath,

        [string]$OutputPath,

        [ValidateSet('FileHash', 'LogAnalysis', 'FileStats', 'TextProcessing')]
        [string]$ProcessingType = 'FileStats',

        [ValidateRange(1, 128)]
        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [switch]$ShowProgress
    )

    $ThrottleLimit = EnforceThrottleLimit -ThrottleLimit $ThrottleLimit

    # Get all files
    $files = Get-ChildItem -Path $InputPath -File -Recurse

    if ($ShowProgress) {
        Write-Host "🔍 Found $($files.Count) files to process" -ForegroundColor Cyan
        Write-Host "⚡ Processing with $ThrottleLimit threads..." -ForegroundColor Green
    }

    # Process files in parallel (PowerShell 7.2+ optimized)
    $results = parforeach $files {
        param($file)

        $result = [ordered]@{
            File    = $file.FullName
            Success = $true
            Error   = $null
        }

        try {
            switch ($using:ProcessingType) {
                'FileHash' {
                    $hash = Get-FileHash $file.FullName -Algorithm SHA256
                    $result.Hash = $hash.Hash
                    $result.Algorithm = $hash.Algorithm
                }
                'FileStats' {
                    $result.Stats = @{
                        Name          = $file.Name
                        Length        = $file.Length
                        LastWriteTime = $file.LastWriteTime.ToString('o')
                        Extension     = $file.Extension
                    }
                }
                'TextProcessing' {
                    $lines = (Get-Content $file.FullName -ErrorAction Stop).Count
                    $result.Lines = $lines
                }
                'LogAnalysis' {
                    $errors = (Get-Content $file.FullName -ErrorAction Stop | Select-String 'ERROR').Count
                    $result.ErrorCount = $errors
                }
            }
        }
        catch {
            $result.Success = $false
            $result.Error = $_.Exception.Message
        }

        $result
    } -ThrottleLimit $ThrottleLimit

    # Save results if OutputPath provided
    if ($OutputPath) {
        $results | ConvertTo-Json -Depth 10 | Set-Content $OutputPath -Encoding UTF8

        if ($ShowProgress) {
            Write-Host "✅ Results saved to: $OutputPath" -ForegroundColor Green
        }
    }

    return $results
}

# ============================================================
# ASYNC JOB SUPPORT (for VS Code Extension)
# ============================================================

function Invoke-ParallelJobWithSignal {
    <#
    .SYNOPSIS
        Execute parallel job with signal file support for async detection.

    .DESCRIPTION
        Wraps a parallel operation with signal file writing for VS Code extension
        to detect completion asynchronously. Used internally by the extension.

        Supports cancellation via cancel signal file monitoring.

        Optimized for PowerShell 7.2+ with efficient JSONL writing.

    .PARAMETER ScriptBlock
        The parallel operation to execute (should use parforeach/parfor/etc)

    .PARAMETER SignalPath
        Path where completion signal JSON will be written

    .PARAMETER ResultPath
        Path where results JSONL will be written

    .PARAMETER CancelSignalPath
        Path to monitor for cancellation signal (optional)

    .PARAMETER JobId
        Unique job identifier
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [scriptblock]$ScriptBlock,

        [Parameter(Mandatory)]
        [string]$SignalPath,

        [Parameter(Mandatory)]
        [string]$ResultPath,

        [string]$CancelSignalPath,

        [Parameter(Mandatory)]
        [string]$JobId
    )

    try {
        # Check for cancellation before starting
        if (Test-JobCancellation -CancelSignalPath $CancelSignalPath) {
            $cancelSignal = @{
                jobId     = $JobId
                status    = 'cancelled'
                timestamp = (Get-Date).ToString('o')
                message   = 'Job cancelled before execution'
            }

            $cancelSignal | ConvertTo-Json | Set-Content $SignalPath -Encoding UTF8
            return
        }

        # Execute the parallel operation
        $results = & $ScriptBlock

        # Check if cancellation occurred during execution
        $wasCancelled = $results | Where-Object { $_.Cancelled -eq $true }

        # Write results to JSONL (PowerShell 7.2+ optimized)
        # Using pipeline for memory efficiency with large result sets
        $results | ForEach-Object {
            $_ | ConvertTo-Json -Compress -Depth 10
        } | Set-Content $ResultPath -Encoding UTF8

        # Write signal file (phone home to extension)
        if ($wasCancelled) {
            $signal = @{
                jobId     = $JobId
                status    = 'cancelled'
                timestamp = (Get-Date).ToString('o')
                resultPath = $ResultPath
                itemCount = ($results | Where-Object { -not $_.Cancelled }).Count
                message   = 'Job was cancelled during execution'
            }
        }
        else {
            $signal = @{
                jobId      = $JobId
                status     = 'completed'
                timestamp  = (Get-Date).ToString('o')
                resultPath = $ResultPath
                itemCount  = $results.Count
            }
        }

        $signal | ConvertTo-Json | Set-Content $SignalPath -Encoding UTF8

        return $results
    }
    catch {
        # Write error signal
        $errorSignal = @{
            jobId     = $JobId
            status    = 'failed'
            timestamp = (Get-Date).ToString('o')
            error     = $_.Exception.Message
        }

        $errorSignal | ConvertTo-Json | Set-Content $SignalPath -Encoding UTF8
        throw
    }
}

# ============================================================
# MODULE EXPORTS
# ============================================================

Export-ModuleMember -Function @(
    'parfor',
    'parforeach',
    'parrange',
    'parwhile',
    'paruntil',
    'Invoke-ParallelBatchProcessing',
    'Invoke-ParallelJobWithSignal'
)
