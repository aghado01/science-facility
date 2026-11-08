#Requires -Version 7.2

<#
.SYNOPSIS
    Parallel processing engine (toolbox) with hybrid class/function architecture (v2).
    Inspired by MATLAB's original Parallel Computing Toolbox and adapted for VsCodePilot extension.

.DESCRIPTION
    User-friendly parallel processing module with internal class-based engine
    and public function API for idiomatic PowerShell usage.

    Features:
      - Class-based internal engine for performance and encapsulation
      - Function wrappers for familiar PowerShell API
      - parfor, parforeach, parrange: Simple parallel loop wrappers
      - parwhile, paruntil: Conditional parallel loops
      - Invoke-ParallelBatchProcessing: High-level batch file processor
      - Signal file support for async job detection
      - Thread-safe result collection optimized for PowerShell 7.2+
      - Error handling per item

    Performance Optimizations for PowerShell 7.2+:
      - Uses optimized += operator (10-100x faster than PS 7.0-7.1)
      - Class methods for faster internal dispatch
      - Leverages improved runspace pool management
      - Takes advantage of enhanced parallel foreach capabilities

.NOTES
    Author: azriy
    Adapted for: VsCodePilot Extension
    Version: 2.0.0 (Hybrid Architecture)
    Requires: PowerShell 7.2 or later (for optimal performance)
    Uses: RunspacePool for robust parallelism

.LINK
    https://github.com/azriy/vscodepilot
#>

# Import jso-engine module

Import-Module "$PSScriptRoot/jso-engine.psm1" -Force -ErrorAction Stop


# ============================================================
# INTERNAL CLASS (hidden implementation)
# ============================================================

class ParallelEngine {
    [int] $ThrottleLimit
    hidden [RunspacePool] $Pool

    # Constructor
    ParallelEngine([int]$throttle) {
        $this.ThrottleLimit = $this.EnforceThrottleLimit($throttle)
    }

    # Enforce sane throttle limits
    hidden [int] EnforceThrottleLimit([int]$limit) {
        $maxCores = [Environment]::ProcessorCount

        if ($limit -gt $maxCores) {
            Write-Warning "ThrottleLimit ($limit) exceeds logical processor count ($maxCores). Using $maxCores."
            return $maxCores
        }

        if ($limit -lt 1) {
            Write-Warning "ThrottleLimit must be at least 1. Using 1."
            return 1
        }

        return $limit
    }

    # Main execution method - orchestrates parallel work
    [array] ExecuteParallel(
        [string]$loopType,
        $data,
        [scriptblock]$scriptBlock,
        [scriptblock]$condition,
        [string]$cancelPath
    ) {
        # Create runspace pool
        $this.Pool = [runspacefactory]::CreateRunspacePool(1, $this.ThrottleLimit)
        $this.Pool.Open()

        try {
            # Dispatch work based on loop type
            $runspaces = $this.DispatchWork($loopType, $data, $scriptBlock, $condition, $cancelPath)

            # Collect results from all runspaces
            return $this.CollectResults($runspaces, $cancelPath)
        }
        finally {
            # Always clean up pool
            $this.Pool.Close()
            $this.Pool.Dispose()
        }
    }

    # Dispatch work to runspaces based on loop type
    hidden [array] DispatchWork(
        [string]$loopType,
        $data,
        [scriptblock]$scriptBlock,
        [scriptblock]$condition,
        [string]$cancelPath
    ) {
        $runspaces = @()

        switch ($loopType) {
            'foreach' {
                foreach ($item in $data) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $this.Pool
                    [void]$ps.AddScript($scriptBlock).AddArgument($item)

                    $runspaces += [PSCustomObject]@{
                        Pipe   = $ps
                        Handle = $ps.BeginInvoke()
                    }
                }
            }

            'for' {
                for ($i = 0; $i -lt $data; $i++) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $this.Pool
                    [void]$ps.AddScript($scriptBlock).AddArgument($i)

                    $runspaces += [PSCustomObject]@{
                        Pipe   = $ps
                        Handle = $ps.BeginInvoke()
                    }
                }
            }

            'range' {
                foreach ($i in $data) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $this.Pool
                    [void]$ps.AddScript($scriptBlock).AddArgument($i)

                    $runspaces += [PSCustomObject]@{
                        Pipe   = $ps
                        Handle = $ps.BeginInvoke()
                    }
                }
            }

            'while' {
                $counter = 0
                while (& $condition) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $this.Pool
                    [void]$ps.AddScript($scriptBlock).AddArgument($counter)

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
                while (-not (& $condition)) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $this.Pool
                    [void]$ps.AddScript($scriptBlock).AddArgument($counter)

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

        return $runspaces
    }

    # Collect results from runspaces with cancellation support
    hidden [array] CollectResults([array]$runspaces, [string]$cancelPath) {
        $results = @()
        $cancelled = $false
        $lastCheck = [DateTime]::Now

        foreach ($r in $runspaces) {
            # Periodic cancellation check (every 500ms)
            if (([DateTime]::Now - $lastCheck).TotalMilliseconds -ge 500) {
                if ($this.ShouldCancel($cancelPath)) {
                    $cancelled = $true
                    Write-Warning "Job cancellation detected. Stopping result collection."
                    $this.StopAllRunspaces($runspaces)
                    break
                }
                $lastCheck = [DateTime]::Now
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

    # Check if cancellation signal file exists
    hidden [bool] ShouldCancel([string]$cancelPath) {
        if ([string]::IsNullOrWhiteSpace($cancelPath)) {
            return $false
        }
        return (Test-Path -LiteralPath $cancelPath -PathType Leaf -ErrorAction Ignore)
    }

    # Stop all running runspaces
    hidden [void] StopAllRunspaces([array]$runspaces) {
        foreach ($r in $runspaces) {
            try {
                if (-not $r.Handle.IsCompleted) {
                    $r.Pipe.Stop()
                }
            }
            catch {
                # Best effort stop - don't throw
            }
            finally {
                $r.Pipe.Dispose()
            }
        }
    }
}

# ============================================================
# PUBLIC API (function wrappers)
# ============================================================

function parfor {
    <#
    .SYNOPSIS
        Parallel for loop (0 to N-1).

    .DESCRIPTION
        Executes a scriptblock N times in parallel, passing iteration index as parameter.
        Uses internal class engine for performance, exposed via idiomatic function API.
        Optimized for PowerShell 7.2+ with fast array operations.

    .PARAMETER Count
        Number of iterations (0 to Count-1)

    .PARAMETER ScriptBlock
        ScriptBlock to execute for each iteration. Receives iteration index as param($i)

    .PARAMETER ThrottleLimit
        Maximum number of concurrent runspaces (defaults to processor count)

    .PARAMETER CancelSignalPath
        Optional path to signal file for cancellation detection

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

    $engine = [ParallelEngine]::new($ThrottleLimit)
    return $engine.ExecuteParallel('for', $Count, $ScriptBlock, $null, $CancelSignalPath)
}

function parforeach {
    <#
    .SYNOPSIS
        Parallel foreach over a collection.

    .DESCRIPTION
        Executes a scriptblock for each item in a collection in parallel.
        Supports pipeline input with begin/process/end blocks.
        Uses internal class engine for performance.
        Optimized for PowerShell 7.2+ with efficient array concatenation.

    .PARAMETER Data
        Collection of items to process

    .PARAMETER ScriptBlock
        ScriptBlock to execute for each item. Receives item as param($item)

    .PARAMETER ThrottleLimit
        Maximum number of concurrent runspaces (defaults to processor count)

    .PARAMETER CancelSignalPath
        Optional path to signal file for cancellation detection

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
        # Use class internally
        $engine = [ParallelEngine]::new($ThrottleLimit)
        return $engine.ExecuteParallel('foreach', $items, $ScriptBlock, $null, $CancelSignalPath)
    }
}

function parrange {
    <#
    .SYNOPSIS
        Parallel iteration over a range.

    .DESCRIPTION
        Executes a scriptblock for each item in a numeric range in parallel.
        Uses internal class engine for performance.
        Optimized for PowerShell 7.2+ performance.

    .PARAMETER Range
        Numeric range (e.g., 1..100) or array of numbers

    .PARAMETER ScriptBlock
        ScriptBlock to execute for each item. Receives item as param($n)

    .PARAMETER ThrottleLimit
        Maximum number of concurrent runspaces (defaults to processor count)

    .PARAMETER CancelSignalPath
        Optional path to signal file for cancellation detection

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

    $engine = [ParallelEngine]::new($ThrottleLimit)
    return $engine.ExecuteParallel('range', $Range, $ScriptBlock, $null, $CancelSignalPath)
}

function parwhile {
    <#
    .SYNOPSIS
        Parallel while loop (runs while condition is true).

    .DESCRIPTION
        Executes a scriptblock repeatedly in parallel while condition evaluates to true.
        Uses internal class engine for performance.
        Includes safety limit of 1,000,000 iterations to prevent runaway loops.

    .PARAMETER Condition
        ScriptBlock condition to evaluate (loop continues while true)

    .PARAMETER ScriptBlock
        ScriptBlock to execute for each iteration. Receives counter as param($i)

    .PARAMETER ThrottleLimit
        Maximum number of concurrent runspaces (defaults to processor count)

    .PARAMETER CancelSignalPath
        Optional path to signal file for cancellation detection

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

    $engine = [ParallelEngine]::new($ThrottleLimit)
    return $engine.ExecuteParallel('while', 0, $ScriptBlock, $Condition, $CancelSignalPath)
}

function paruntil {
    <#
    .SYNOPSIS
        Parallel until loop (runs until condition is true).

    .DESCRIPTION
        Executes a scriptblock repeatedly in parallel until condition evaluates to true.
        Uses internal class engine for performance.
        Includes safety limit of 1,000,000 iterations to prevent runaway loops.

    .PARAMETER Condition
        ScriptBlock condition to evaluate (loop continues until true)

    .PARAMETER ScriptBlock
        ScriptBlock to execute for each iteration. Receives counter as param($i)

    .PARAMETER ThrottleLimit
        Maximum number of concurrent runspaces (defaults to processor count)

    .PARAMETER CancelSignalPath
        Optional path to signal file for cancellation detection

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

    $engine = [ParallelEngine]::new($ThrottleLimit)
    return $engine.ExecuteParallel('until', 0, $ScriptBlock, $Condition, $CancelSignalPath)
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

        Uses parforeach internally (class-based engine).
        Optimized for PowerShell 7.2+ with efficient result collection.

    .PARAMETER InputPath
        Directory path containing files to process

    .PARAMETER OutputPath
        Optional path to save results JSON file

    .PARAMETER ProcessingType
        Type of processing to perform (FileHash, LogAnalysis, FileStats, TextProcessing)

    .PARAMETER ThrottleLimit
        Maximum number of concurrent runspaces (defaults to processor count)

    .PARAMETER ShowProgress
        Display progress messages to console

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

    # Get all files
    $files = Get-ChildItem -Path $InputPath -File -Recurse

    if ($ShowProgress) {
        Write-Host "🔍 Found $($files.Count) files to process" -ForegroundColor Cyan
        Write-Host "⚡ Processing with $ThrottleLimit threads..." -ForegroundColor Green
    }

    # Process files in parallel using parforeach (which uses class engine)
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
        if (Test-Path -LiteralPath $CancelSignalPath -PathType Leaf -ErrorAction Ignore) {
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
                jobId      = $JobId
                status     = 'cancelled'
                timestamp  = (Get-Date).ToString('o')
                resultPath = $ResultPath
                itemCount  = ($results | Where-Object { -not $_.Cancelled }).Count
                message    = 'Job was cancelled during execution'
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
