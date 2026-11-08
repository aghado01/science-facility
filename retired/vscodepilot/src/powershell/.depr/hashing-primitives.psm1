# ==================== HASH ALGORITHMS (PRIMITIVES) ====================

class FNV1a {
    <#
    .SYNOPSIS
        Provides a stateless, static method for FNV-1a hash calculations.
    #>
    static [long] Compute([string]$Content) {
        [long]$hash = 2166136261
        foreach ($char in $Content.ToCharArray()) {
            $hash = ($hash -bxor [int]$char) * 16777619
        }
        return [Math]::Abs($hash)
    }
}

class SHA256 {
    <#
    .SYNOPSIS
        Provides stateless, static methods for SHA256 hash calculations.
    #>

    static [string] Compute([string]$Content) {
        # This gives it the same "signature" as FNV1a for string content
        $algo = [System.Security.Cryptography.SHA256]::Create()
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($Content)
        try {
            return ($algo.ComputeHash($bytes) | ForEach-Object { $_.ToString('x2') }) -join ''
        }
        finally {
            $algo.Dispose()
        }
    }

    static [string] Compute([System.IO.Stream]$Stream) {
        # This is the more efficient version for files
        $algo = [System.Security.Cryptography.SHA256]::Create()
        try {
            return ($algo.ComputeHash($Stream) | ForEach-Object { $_.ToString('x2') }) -join ''
        }
        finally {
            $algo.Dispose()
        }
    }
}

class Polynomial {
    <#
    .SYNOPSIS
        A stateless "strategy" primitive for polynomial hashing.
        It follows the "rollable algorithm" contract.
    #>

    static [object] GetRollContext([int]$windowSize, [hashtable]$options) {
        # This method pre-computes and packages everything
        # the "Roll" methods will need.
        [uint32]$base = $options.Base
        [uint32]$mod = $options.Mod

        # *** BUG FIX from your original code ***
        # We need Base^(WindowSize-1) for removal.
        [uint32]$basePower = 1
        for ($i = 0; $i -lt ($windowSize - 1); $i++) {
            $basePower = ($basePower * $base) % $mod
        }

        # Return a state object for the RollingWindow to hold
        return [PSCustomObject]@{
            Base      = $base
            Mod       = $mod
            BasePower = $basePower
        }
    }

    static [uint32] Compute([string]$content, [object]$context) {
        # Computes a "one-shot" hash using the given context
        [uint32]$hash = 0
        foreach ($char in $content.ToCharArray()) {
            $hash = (($hash * $context.Base) + [int]$char) % $context.Mod
        }
        return $hash
    }

    static [uint32] RollAdd([uint32]$currentHash, [char]$newChar, [object]$context) {
        # Hash = (Hash * Base + charValue) mod Mod
        return (($currentHash * $context.Base) + [int]$newChar) % $context.Mod
    }

    static [uint32] RollRemove([uint32]$currentHash, [char]$oldChar, [object]$context) {
        # Hash = (Hash - charValue * Base^(WindowSize-1)) mod Mod
        [long]$removal = ([long][int]$oldChar * $context.BasePower) % $context.Mod
        return ($currentHash + $context.Mod - $removal) % $context.Mod
    }
}

# Rolling window

class RollingWindow {
    <#
    .SYNOPSIS
        The generic "rolling primitive."
        It manages the window state and delegates all hash
        calculations to a "pluggable" algorithm strategy.
    #>

    # --- Public State ---
    [uint32]$Hash
    [int]$WindowSize

    # --- Private State ---
    [System.Collections.Queue]$Window
    [type]$AlgorithmStrategy   # The plugged-in algorithm (e.g., [Polynomial])
    [object]$AlgorithmContext  # The pre-computed data (e.g., Base, Mod, BasePower)

    RollingWindow([type]$algorithm, [int]$windowSize, [hashtable]$options) {
        $this.WindowSize = $windowSize
        $this.AlgorithmStrategy = $algorithm
        $this.Window = [System.Collections.Queue]::new()

        # Ask the algorithm to pre-compute its context
        $this.AlgorithmContext = $this.AlgorithmStrategy::GetRollContext($windowSize, $options)
    }

    [uint32] Initialize([string]$initialContent) {
        # Initializes the hash and fills the window
        $this.Reset()
        $content = $initialContent.Substring(0, [Math]::Min($initialContent.Length, $this.WindowSize))

        foreach ($char in $content.ToCharArray()) {
            $this.Window.Enqueue($char) | Out-Null
        }

        # Ask the algorithm to compute the initial hash
        $this.Hash = $this.AlgorithmStrategy::Compute($content, $this.AlgorithmContext)
        return $this.Hash
    }

    [uint32] Roll([char]$newChar) {
        # This is the generic roll mechanic

        if ($this.Window.Count -lt $this.WindowSize) {
            # Window isn't full yet, just add
            $this.Hash = $this.AlgorithmStrategy::RollAdd($this.Hash, $newChar, $this.AlgorithmContext)
            $this.Window.Enqueue($newChar) | Out-Null
            return $this.Hash
        }

        # Window is full, perform the O(1) roll
        [char]$oldChar = $this.Window.Dequeue()

        # 1. Ask the algorithm to remove the old char
        $this.Hash = $this.AlgorithmStrategy::RollRemove($this.Hash, $oldChar, $this.AlgorithmContext)

        # 2. Ask the algorithm to add the new char
        $this.Hash = $this.AlgorithmStrategy::RollAdd($this.Hash, $newChar, $this.AlgorithmContext)

        $this.Window.Enqueue($newChar) | Out-Null
        return $this.Hash
    }

    [void] Reset() {
        $this.Hash = 0
        $this.Window.Clear()
    }
}


# ==================== PRIMITIVE API FUNCTIONS ====================

function Get-Hash {
    <#
    .SYNOPSIS
        One-shot hash of string or byte array using named algorithm.
    .DESCRIPTION
        Provides unified interface for FNV1a (fast, 32-bit) or SHA256 (crypto, hex string).
        Used by Logger for event fingerprinting, Memory for quick comparisons.
        This is a primitive function - the building block for higher-level operations.
    .PARAMETER Content
        The string content to hash.
    .PARAMETER Algorithm
        The hashing algorithm to use: FNV1a (fast, returns long) or SHA256 (crypto, returns hex string).
    .EXAMPLE
        Get-Hash -Content "hello world" -Algorithm FNV1a
        # Returns: [long] 2166136261 (or similar FNV1a result)
    .EXAMPLE
        Get-Hash -Content "session data" -Algorithm SHA256
        # Returns: [string] "abc123..." (hex SHA256)
    .EXAMPLE
        $eventJson = @{ timestamp = Get-Date; kind = 'info' } | ConvertTo-Json -Compress
        $hash = Get-Hash $eventJson -Algorithm FNV1a
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [string]$Content,

        [Parameter()]
        [ValidateSet('FNV1a', 'SHA256')]
        [string]$Algorithm = 'FNV1a'
    )

    switch ($Algorithm) {
        'FNV1a' {
            return [FNV1a]::Compute($Content)
        }
        'SHA256' {
            return [SHA256]::Compute($Content)
        }
    }
}

function Get-StreamHash {
    <#
    .SYNOPSIS
        One-shot hash of a stream using named algorithm (memory-efficient).
    .DESCRIPTION
        Computes hash without loading entire file into memory.
        Used by Memory for file integrity checks, content-addressable storage.
        This is a primitive function - the building block for file-based operations.
    .PARAMETER Stream
        The System.IO.Stream to hash.
    .PARAMETER Algorithm
        The hashing algorithm to use. Currently only SHA256 is supported for streaming.
    .EXAMPLE
        $stream = [System.IO.File]::OpenRead("large-file.json")
        try {
            Get-StreamHash -Stream $stream -Algorithm SHA256
        } finally {
            $stream.Dispose()
        }
    .EXAMPLE
        # Memory use case: verify file integrity
        $stream = [System.IO.File]::OpenRead($sessionFile)
        try {
            $hash = Get-StreamHash -Stream $stream
            if ($hash -eq $expectedHash) {
                Write-Host "File integrity verified"
            }
        } finally {
            $stream.Dispose()
        }
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [System.IO.Stream]$Stream,

        [Parameter()]
        [ValidateSet('SHA256')]
        [string]$Algorithm = 'SHA256'
    )

    switch ($Algorithm) {
        'SHA256' {
            return [SHA256]::Compute($Stream)
        }
        # Future: Add streaming FNV1a if needed
    }
}

function Get-BlockHashes {
    <#
    .SYNOPSIS
        Chunk content into fixed-size blocks and hash each.
    .DESCRIPTION
        Divides content into fixed blocks (e.g., 4KB) and applies non-rollable hash
        to each block. Useful for block-level deduplication, segment identity.
        This is a primitive function - provides building blocks for chunking strategies.
    .PARAMETER Content
        The string content to chunk and hash.
    .PARAMETER BlockSize
        The fixed size of each block in bytes. Default is 4096 (4KB).
    .PARAMETER Algorithm
        The hashing algorithm to use for each block.
    .OUTPUTS
        PSCustomObject with BlockIndex, Offset, Length, Hash
    .EXAMPLE
        Get-BlockHashes -Content $largeText -BlockSize 4096 -Algorithm SHA256
        # Yields: [PSCustomObject]@{ BlockIndex=0; Offset=0; Length=4096; Hash="abc..." }
    .EXAMPLE
        # Block-level deduplication
        $blocks = Get-BlockHashes -Content $fileContent -BlockSize 8192 -Algorithm FNV1a
        $uniqueBlocks = $blocks | Group-Object Hash | Where-Object Count -eq 1
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [string]$Content,

        [Parameter()]
        [int]$BlockSize = 4096,

        [Parameter()]
        [ValidateSet('FNV1a', 'SHA256')]
        [string]$Algorithm = 'FNV1a'
    )

    $contentLength = $Content.Length
    $blockIndex = 0
    $offset = 0

    while ($offset -lt $contentLength) {
        $length = [Math]::Min($BlockSize, $contentLength - $offset)
        $block = $Content.Substring($offset, $length)
        $hash = Get-Hash -Content $block -Algorithm $Algorithm

        [PSCustomObject]@{
            BlockIndex = $blockIndex
            Offset     = $offset
            Length     = $length
            Hash       = $hash
        }

        $offset += $length
        $blockIndex++
    }
}

function Get-RollingHashes {
    <#
    .SYNOPSIS
        Compute rolling polynomial hash at every position.
    .DESCRIPTION
        Uses RollingWindow with Polynomial algorithm to generate hash
        at each sliding window position. Building block for Rabin-Karp search.
        This is a primitive function - provides the raw rolling hash sequence.
    .PARAMETER Content
        The string content to scan with rolling window.
    .PARAMETER WindowSize
        The size of the sliding window.
    .PARAMETER Base
        The base for polynomial hash calculation. Default is 257.
    .PARAMETER Modulus
        The modulus for polynomial hash calculation. Default is 1000000007.
    .OUTPUTS
        PSCustomObject with WindowIndex, Offset, Hash
    .EXAMPLE
        Get-RollingHashes -Content "abcdefg" -WindowSize 3 -Base 257 -Modulus 1000000007
        # Yields hash at positions 0, 1, 2, 3, 4 (5 total: "abc", "bcd", "cde", "def", "efg")
    .EXAMPLE
        # Find matching windows
        $targetHash = [Polynomial]::Compute("abc", $context)
        $matches = Get-RollingHashes -Content $text -WindowSize 3 |
            Where-Object { $_.Hash -eq $targetHash }
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [string]$Content,

        [Parameter(Mandatory)]
        [int]$WindowSize,

        [Parameter()]
        [int]$Base = 257,

        [Parameter()]
        [int]$Modulus = 1000000007
    )

    $textLength = $Content.Length
    if ($WindowSize -gt $textLength) {
        Write-Warning "WindowSize ($WindowSize) exceeds content length ($textLength)"
        return
    }

    # Setup rolling window
    $polyOptions = @{
        Base = $Base
        Mod  = $Modulus
    }
    $roller = [RollingWindow]::new([Polynomial], $WindowSize, $polyOptions)

    # Initialize with first window
    [void]$roller.Initialize($Content.Substring(0, $WindowSize))

    # Yield initial window
    [PSCustomObject]@{
        WindowIndex = 0
        Offset      = 0
        Hash        = $roller.Hash
    }

    # Roll through remaining content
    for ($i = $WindowSize; $i -lt $textLength; $i++) {
        [char]$newChar = $Content[$i]
        [void]$roller.Roll($newChar)

        [PSCustomObject]@{
            WindowIndex = $i - $WindowSize + 1
            Offset      = $i - $WindowSize + 1
            Hash        = $roller.Hash
        }
    }
}

function Get-ContentBoundaryOffsets {
    <#
    .SYNOPSIS
        Find content-defined chunk boundaries using rolling hash.
    .DESCRIPTION
        Scans content with rolling window, yields offsets where hash % BoundaryModulo == BoundaryValue.
        Used for CDC (content-defined chunking). Returns OFFSETS ONLY, not substrings.
        This is a primitive function - provides boundary positions for chunking algorithms.
    .PARAMETER Content
        The string content to scan for boundaries.
    .PARAMETER WindowSize
        The size of the sliding window.
    .PARAMETER BoundaryModulo
        The modulo value for boundary detection (e.g., 1024 means boundaries ~every 1KB).
    .PARAMETER BoundaryValue
        The target value after modulo operation. Default is 0.
    .PARAMETER Base
        The base for polynomial hash calculation. Default is 257.
    .PARAMETER Modulus
        The modulus for polynomial hash calculation. Default is 1000000007.
    .OUTPUTS
        PSCustomObject with Offset, Hash (at boundary positions)
    .EXAMPLE
        Get-ContentBoundaryOffsets -Content $text -WindowSize 48 -BoundaryModulo 1024
        # Yields offsets where hash divisible by 1024
    .EXAMPLE
        # CDC chunking
        $boundaries = @(Get-ContentBoundaryOffsets -Content $fileContent -WindowSize 48 -BoundaryModulo 1024)
        Write-Host "Found $($boundaries.Count) natural chunk boundaries"
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [string]$Content,

        [Parameter(Mandatory)]
        [int]$WindowSize,

        [Parameter(Mandatory)]
        [int]$BoundaryModulo,

        [Parameter()]
        [int]$BoundaryValue = 0,

        [Parameter()]
        [int]$Base = 257,

        [Parameter()]
        [int]$Modulus = 1000000007
    )

    $textLength = $Content.Length
    if ($WindowSize -gt $textLength) {
        # Content too small, no boundaries
        return
    }

    # Setup rolling window
    $polyOptions = @{
        Base = $Base
        Mod  = $Modulus
    }
    $roller = [RollingWindow]::new([Polynomial], $WindowSize, $polyOptions)

    # Initialize with first window
    [void]$roller.Initialize($Content.Substring(0, $WindowSize))

    # Check initial window (optional, usually skip first boundary)
    # if (($roller.Hash % $BoundaryModulo) -eq $BoundaryValue) {
    #     [PSCustomObject]@{ Offset = $WindowSize - 1; Hash = $roller.Hash }
    # }

    # Roll through content and detect boundaries
    for ($i = $WindowSize; $i -lt $textLength; $i++) {
        [char]$newChar = $Content[$i]
        [void]$roller.Roll($newChar)

        # Boundary detection
        if (($roller.Hash % $BoundaryModulo) -eq $BoundaryValue) {
            [PSCustomObject]@{
                Offset = $i
                Hash   = $roller.Hash
            }
        }
    }
}


# ==================== EXPORTS ====================

# Export primitive functions (building blocks for higher-level operations)
Export-ModuleMember -Function @(
    'Get-Hash',
    'Get-StreamHash',
    'Get-BlockHashes',
    'Get-RollingHashes',
    'Get-ContentBoundaryOffsets'
)
