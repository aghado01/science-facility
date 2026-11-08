#Requires -Version 7.2

# ============================================================
# INTERNAL CLASS (hidden implementation)
# ============================================================

class ParallelEngine {
    [int] $ThrottleLimit
    hidden [System.Collections.Concurrent.ConcurrentBag[object]] $Results
    hidden [RunspacePool] $Pool

    ParallelEngine([int]$throttle) {
        $this.ThrottleLimit = $this.EnforceThrottleLimit($throttle)
        $this.Results = [System.Collections.Concurrent.ConcurrentBag[object]]::new()
    }

    hidden [int] EnforceThrottleLimit([int]$limit) {
        $maxCores = [Environment]::ProcessorCount
        if ($limit -gt $maxCores) { return $maxCores }
        if ($limit -lt 1) { return 1 }
        return $limit
    }

    # Core parallel execution engine
    [array] ExecuteParallel([string]$loopType, $data, [scriptblock]$scriptBlock, [scriptblock]$condition, [string]$cancelPath) {
        # Create pool
        $this.Pool = [runspacefactory]::CreateRunspacePool(1, $this.ThrottleLimit)
        $this.Pool.Open()

        try {
            return $this.DispatchWork($loopType, $data, $scriptBlock, $condition, $cancelPath)
        }
        finally {
            $this.Pool.Close()
            $this.Pool.Dispose()
        }
    }

    hidden [array] DispatchWork([string]$loopType, $data, [scriptblock]$scriptBlock, [scriptblock]$condition, [string]$cancelPath) {
        $runspaces = @()

        switch ($loopType) {
            'foreach' {
                foreach ($item in $data) {
                    $ps = [powershell]::Create()
                    $ps.RunspacePool = $this.Pool
                    [void]$ps.AddScript($scriptBlock).AddArgument($item)

                    $runspaces += [PSCustomObject]@{
                        Pipe = $ps
                        Handle = $ps.BeginInvoke()
                    }
                }
            }
            # ... other loop types
        }

        return $this.CollectResults($runspaces, $cancelPath)
    }

    hidden [array] CollectResults([array]$runspaces, [string]$cancelPath) {
        $results = @()
        $lastCheck = [DateTime]::Now

        foreach ($r in $runspaces) {
            # Periodic cancellation check (every 500ms)
            if (([DateTime]::Now - $lastCheck).TotalMilliseconds -ge 500) {
                if ($this.ShouldCancel($cancelPath)) {
                    $this.StopAllRunspaces($runspaces)
                    break
                }
                $lastCheck = [DateTime]::Now
            }

            try {
                $output = $r.Pipe.EndInvoke($r.Handle)
                if ($null -ne $output) {
                    $results += $output
                }
            }
            finally {
                $r.Pipe.Dispose()
            }
        }

        return $results
    }

    hidden [bool] ShouldCancel([string]$cancelPath) {
        if ([string]::IsNullOrWhiteSpace($cancelPath)) { return $false }
        return (Test-Path -LiteralPath $cancelPath -PathType Leaf -ErrorAction Ignore)
    }

    hidden [void] StopAllRunspaces([array]$runspaces) {
        foreach ($r in $runspaces) {
            try {
                if (-not $r.Handle.IsCompleted) {
                    $r.Pipe.Stop()
                }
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

function parforeach {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [object[]]$Data,

        [Parameter(Mandatory)]
        [scriptblock]$ScriptBlock,

        [ValidateRange(1, 128)]
        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [string]$CancelSignalPath
    )

    begin {
        $items = @()
    }

    process {
        $items += $Data
    }

    end {
        # Use class internally
        $engine = [ParallelEngine]::new($ThrottleLimit)
        return $engine.ExecuteParallel('foreach', $items, $ScriptBlock, $null, $CancelSignalPath)
    }
}

function parfor {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [int]$Count,

        [Parameter(Mandatory)]
        [scriptblock]$ScriptBlock,

        [int]$ThrottleLimit = [Environment]::ProcessorCount,

        [string]$CancelSignalPath
    )

    $engine = [ParallelEngine]::new($ThrottleLimit)
    return $engine.ExecuteParallel('for', $Count, $ScriptBlock, $null, $CancelSignalPath)
}

# ... other function wrappers

Export-ModuleMember -Function @('parfor', 'parforeach', 'parrange', 'parwhile', 'paruntil')
