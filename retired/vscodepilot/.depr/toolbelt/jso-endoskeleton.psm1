using namespace System
using namespace System.IO
using namespace System.Text
using namespace System.Collections.Generic

#Requires -Version 7.2
Set-StrictMode -Version Latest


# Import hashing-primitives for primitive hash functions
# Provides: Get-Hash, Get-StreamHash, Get-BlockHashes, Get-RollingHashes, Get-ContentBoundaryOffsets
# Plus classes: FNV1a, SHA256, Polynomial, RollingWindow
Import-Module "$PSScriptRoot/hashing-primitives.psm1" -Force

<#
.SYNOPSIS
Jso-EndoSkeleton - Self-contained JSON/JSONL primitives for copilot-core

.DESCRIPTION
Pure, dependency-free JSON/JSONL infrastructure providing PRIMITIVE operations only:

HASH PRIMITIVES (not applications):
- RabinKarpHash class - Rabin-Karp rolling hash algorithm (O(1) sliding window)
- Get-PathHash - FNV-1a hash for path addressing (location-based)
- Get-ContentHash - Content fingerprinting using Rabin-Karp (whole-content hash)

STORAGE PRIMITIVES:
- JSONL streaming (constant memory, lazy evaluation)
- Binary indexing (O(1) line access with byte offsets)
- Bloom filters (probabilistic set membership)
- Canonical JSON (deterministic serialization)

This is the "endoskeleton" - structural backbone with no external dependencies.

HASH APPLICATIONS (implemented elsewhere):
- Content-Defined Chunking (CDC) - uses RabinKarpHash for boundary detection
- SimHash - combines multiple window hashes for near-duplicate detection
- Fuzzy matching - sliding window similarity with RabinKarpHash
- Temporal deduplication - hash-based change detection over time

.NOTES
Part of Memoria Architectura - provides storage layer for:
- Memoria.Experientia (experientia.jsonl streaming)
- Codex.Scientiae (corpus JSONL processing)
- Ars.Prudentia (pattern detection applications)
#>

# ================================================================
# SECTION 1: HASH PRIMITIVES & APPLICATIONS (~190 lines)
# ================================================================
# PRIMITIVES (three core hash algorithms):
# 1. RabinKarpHash class - Rabin-Karp rolling hash algorithm
# 2. Get-PathHash - FNV-1a hash for path addressing
# 3. Get-ContentHash - Whole-content fingerprint using RabinKarpHash
#
# APPLICATIONS (built on primitives):
# 4. Get-ContentChunks - Content-Defined Chunking using RabinKarpHash
# ================================================================

<#
.SYNOPSIS
Resolve path to canonical form for consistent hashing.
#>
function Resolve-CanonicalPath {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Path
    )

    # Normalize path separators and resolve relative paths
    $resolved = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)

    # Convert to lowercase for case-insensitive filesystems (Windows)
    if ($IsWindows) {
        $resolved = $resolved.ToLowerInvariant()
    }

    # Normalize separators to forward slash
    return $resolved.Replace('\', '/')
}

<#
.SYNOPSIS
Rabin-Karp polynomial rolling hash algorithm.

.DESCRIPTION
Implements the Rabin-Karp rolling hash algorithm with O(1) sliding window updates.
This is a PRIMITIVE hash algorithm that provides the rolling hash capability.

Uses:
- Base 257 (prime larger than ASCII range 0-255)
- Modulo 1000000007 (large prime for good distribution)
- Character-based operations (not byte-based)
- Precomputed BasePower for efficient character removal

Note: "Rolling hash" refers to the CAPABILITY of O(1) window sliding.
"Rabin-Karp" is the specific ALGORITHM that provides this capability.
#>
class RabinKarpHash {
    [uint32]$Hash
    [int]$WindowSize
    [uint32]$Base = 257
    [uint32]$Mod = 1000000007
    [uint32]$BasePower

    RabinKarpHash([int]$windowSize) {
        $this.WindowSize = $windowSize
        $this.Hash = 0

        # Precompute base^windowSize mod Mod for efficient removal
        $this.BasePower = 1
        for ($i = 0; $i -lt $windowSize; $i++) {
            $this.BasePower = ($this.BasePower * $this.Base) % $this.Mod
        }
    }

    [uint32] AddChar([char]$c) {
        # Hash = (Hash * Base + charValue) mod Mod
        $this.Hash = (($this.Hash * $this.Base) + [int]$c) % $this.Mod
        return $this.Hash
    }

    [uint32] RemoveChar([char]$c) {
        # Hash = (Hash - charValue * Base^(WindowSize-1)) mod Mod
        $removal = ([long][int]$c * $this.BasePower) % $this.Mod
        $this.Hash = ($this.Hash + $this.Mod - $removal) % $this.Mod
        return $this.Hash
    }

    [uint32] RollWindow([char]$oldChar, [char]$newChar) {
        # Efficiently slide window: remove old character, add new character
        $this.RemoveChar($oldChar)
        $this.AddChar($newChar)
        return $this.Hash
    }

    [void] Reset() {
        $this.Hash = 0
    }
}

<#
.SYNOPSIS
Compute FNV-1a hash for file path addressing.

.DESCRIPTION
PRIMITIVE hash function using FNV-1a (Fowler-Noll-Vo variant 1a) algorithm.
Provides fast, deterministic hashing for path-based addressing with good distribution.

Uses canonical path normalization for consistent hashing across:
- Path separators (/ vs \)
- Case sensitivity (Windows vs Linux)
- Relative vs absolute paths

.PARAMETER Path
File path to hash (relative or absolute)

.OUTPUTS
System.String - 8-character hexadecimal hash

.EXAMPLE
Get-PathHash -Path "src/utils/helper.ps1"
# Returns deterministic hash like "a3f2b1c0"

.NOTES
This is a PRIMITIVE hash function. It is NOT an application like CDC or SimHash.
Refactored in Phase 1 to use Get-Hash primitive from hashing-primitives.
#>
function Get-PathHash {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Path
    )

    $canonical = Resolve-CanonicalPath -Path $Path

    # Use Get-Hash primitive with FNV1a algorithm
    $hash = Get-Hash -Content $canonical -Algorithm FNV1a

    # Format as 8-character hex string (consistent with old implementation)
    return [Convert]::ToString($hash, 16).PadLeft(8, '0')
}

<#
.SYNOPSIS
Compute content hash using Rabin-Karp rolling hash algorithm.

.DESCRIPTION
PRIMITIVE hash function that computes a single hash value over entire content.
Uses the Rabin-Karp rolling hash algorithm for content-based addressing.

This is NOT content-defined chunking (CDC) - it simply hashes the entire content
to produce a fingerprint for deduplication and change detection.

.PARAMETER Content
Content string to hash

.PARAMETER WindowSize
Rolling window size for hash computation (default: 32 characters)

.OUTPUTS
System.Int64 - Content hash value

.EXAMPLE
Get-ContentHash -Content $fileContent
# Returns single hash for entire content

.NOTES
Applications built on this primitive:
- Content-Defined Chunking (CDC) - uses boundaries for chunk detection
- SimHash - combines multiple window hashes for near-duplicate detection
- Fuzzy matching - sliding window similarity detection
#>
function Get-ContentHash {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [AllowEmptyString()]
        [string]$Content,

        [int]$WindowSize = 32
    )

    if ([string]::IsNullOrWhiteSpace($Content)) {
        return 0L
    }

    $roller = [RabinKarpHash]::new($WindowSize)
    foreach ($char in $Content.ToCharArray()) {
        [void]$roller.AddChar($char)
    }

    return [long]$roller.Hash
}

<#
.SYNOPSIS
Perform content-defined chunking (CDC) using Rabin-Karp boundaries.

.DESCRIPTION
APPLICATION function (not a primitive) that uses RabinKarpHash to detect chunk boundaries.
This implements the CDC algorithm for efficient file synchronization and deduplication.

CDC finds natural boundaries in content based on hash values, making chunks stable
across edits (inserting text at the start doesn't re-chunk the entire file).

.PARAMETER Content
Content string to chunk

.PARAMETER WindowSize
Rolling window size for boundary detection (default: 64 characters)

.PARAMETER ChunkSize
Target chunk size for fallback fixed chunking (default: 4096 bytes)

.PARAMETER Mask
Bit mask for boundary detection (default: 0xFFF = ~1/4096 probability)

.OUTPUTS
Hashtable with Hash, Boundaries array, and ChunkCount

.EXAMPLE
$result = Get-ContentChunks -Content $largeFile
# Returns: @{ Hash=...; Boundaries=@(1024,3456,...); ChunkCount=5 }

.NOTES
This is an APPLICATION built on Get-ContentBoundaryOffsets primitive from hashing-primitives.
Uses rolling hash to detect content-defined boundaries for stable chunking.
Refactored in Phase 1 to use primitives instead of direct RabinKarpHash calls.
#>
function Get-ContentChunks {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Content,

        [int]$WindowSize = 64,

        [int]$ChunkSize = 4096,

        [int]$Mask = 0xFFF
    )

    # Convert mask to modulo for Get-ContentBoundaryOffsets
    # Mask 0xFFF means "last 12 bits = 0" which is equivalent to "divisible by 4096"
    # In general: Mask with N trailing bits set = modulo (2^N)
    $maskBits = [Math]::Floor([Math]::Log($Mask + 1, 2))
    $boundaryModulo = [Math]::Pow(2, $maskBits)

    # Use primitive to find boundaries
    $boundaryOffsets = @(Get-ContentBoundaryOffsets -Content $Content -WindowSize $WindowSize -BoundaryModulo $boundaryModulo -BoundaryValue 0)

    # Convert offset objects to simple array of integers
    $boundaries = [List[int]]::new()
    foreach ($boundary in $boundaryOffsets) {
        $boundaries.Add($boundary.Offset)
    }

    # If no boundaries found, use fixed chunking as fallback
    if ($boundaries.Count -eq 0) {
        for ($i = $ChunkSize; $i -lt $Content.Length; $i += $ChunkSize) {
            $boundaries.Add($i)
        }
    }

    # Compute final hash using Get-Hash primitive
    $finalHash = Get-Hash -Content $Content -Algorithm FNV1a

    return @{
        Hash = $finalHash
        Boundaries = $boundaries
        ChunkCount = $boundaries.Count + 1
    }
}

<#
.SYNOPSIS
    Finds all occurrences of a pattern in a text using Rabin-Karp algorithm.

.DESCRIPTION
    APPLICATION function (not a primitive) that uses RollingWindow and Polynomial classes
    from hashing-primitives to perform pattern matching with rolling polynomial hash.

    This is the Rabin-Karp string search algorithm - efficient for finding exact matches
    of a pattern string within a larger text. Uses O(1) rolling hash updates.

    Moved from hashing-primitives to jso-endoskeleton in Phase 1 refactor.

.PARAMETER Text
    The text to search within.

.PARAMETER Pattern
    The pattern string to find.

.OUTPUTS
    System.Int32[] - Array of 0-based indices where pattern was found.

.EXAMPLE
    Find-StringPattern -Text "abcabcabc" -Pattern "cab"
    # Returns: @(2, 5) - pattern found at positions 2 and 5

.EXAMPLE
    "the quick brown fox" | Find-StringPattern -Pattern "quick"
    # Returns: @(4) - pattern found at position 4

.NOTES
    This is an APPLICATION built on Polynomial and RollingWindow primitives.
    For more flexible rolling hash operations, use Get-RollingHashes directly.
#>
function Find-StringPattern {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [string]$Text,

        [Parameter(Mandatory)]
        [string]$Pattern
    )

    $patternLength = $Pattern.Length
    $textLength = $Text.Length
    if ($patternLength -gt $textLength) { return }

    # Setup polynomial hash algorithm options
    $polyOptions = @{
        Base = 257
        Mod  = 1000000007
    }

    # Get the algorithm context for pattern length
    $polyContext = [Polynomial]::GetRollContext($patternLength, $polyOptions)

    # Compute hash of pattern (one-shot)
    [uint32]$patternHash = [Polynomial]::Compute($Pattern, $polyContext)

    # Create rolling window for text scanning
    $roller = [RollingWindow]::new([Polynomial], $patternLength, $polyOptions)

    # Initialize with first window of text
    [void]$roller.Initialize($Text.Substring(0, $patternLength))

    # Track found match indices
    $foundIndices = [System.Collections.Generic.List[int]]::new()

    # Check the initial window
    if ($roller.Hash -eq $patternHash) {
        # Hash match - verify with actual substring comparison
        if ($Text.Substring(0, $patternLength) -eq $Pattern) {
            $foundIndices.Add(0)
        }
    }

    # Roll through remaining text
    for ($i = $patternLength; $i -lt $textLength; $i++) {
        [char]$newChar = $Text[$i]
        [void]$roller.Roll($newChar)

        # Check if hash matches
        if ($roller.Hash -eq $patternHash) {
            $matchIndex = $i - $patternLength + 1
            # Hash match - verify with actual substring comparison
            if ($Text.Substring($matchIndex, $patternLength) -eq $Pattern) {
                $foundIndices.Add($matchIndex)
            }
        }
    }

    return $foundIndices
}

# ================================================================
# SECTION 2: JSO-SCRIPTS ORCHESTRATION (~165 lines)
# ================================================================
# CONTENT TRANSFORMATION & FILE SHARDING
# Provides data processing coordination without external dependencies:
# - JsoEncoder: Content transformation (minify, canonical, jsonpath, tabular)
# - JsoSharding: Generic file splitting logic
# - New-JsoEncoder: Factory for creating encoders
#
# Note: JsoProcessor class (full orchestration) and whitespace compression
# modes are NOT included - they require additional jso-primitives functions.
# ================================================================

<#
.SYNOPSIS
JsoEncoder - Generic content transformation class.

.DESCRIPTION
Provides pluggable content transformation strategies:
- Identity: Pass-through (no transformation)
- Minifier: Whitespace reduction for strings
- Canonical: Deterministic JSON serialization
- JsonPath: Extract specific JSON paths
- Tabular: Convert arrays to tabular format
- Custom: User-provided transformation scriptblock
#>
class JsoEncoder {
    [string]$Name
    [hashtable]$Options
    [scriptblock]$EncodeFunction

    JsoEncoder([string]$Name, [hashtable]$Options, [scriptblock]$EncodeFunction) {
        $this.Name = $Name
        $this.Options = $Options
        $this.EncodeFunction = $EncodeFunction
    }

    [object] Encode([object]$Content) {
        return & $this.EncodeFunction.Invoke($Content, $this.Options)
    }

    static [JsoEncoder] CreateIdentity() {
        return [JsoEncoder]::new('identity', @{}, { param($content, $options) return $content })
    }

    static [JsoEncoder] CreateMinifier() {
        $minifyScript = {
            param($content, $options)
            if ($content -is [string]) {
                return ($content -replace '\s+', ' ').Trim()
            }
            return $content
        }
        return [JsoEncoder]::new('minifier', @{}, $minifyScript)
    }

    static [JsoEncoder] CreateCanonical() {
        $canonicalScript = {
            param($content, $options)
            if ($content -is [pscustomobject] -or $content -is [hashtable]) {
                return ConvertTo-CanonicalJson -InputObject $content -Depth ($options.Depth ?? 100)
            }
            return $content
        }
        return [JsoEncoder]::new('canonical', @{}, $canonicalScript)
    }

    static [JsoEncoder] CreateJsonPath([string]$Path) {
        $jsonPathScript = {
            param($content, $options)
            $path = $options.Path
            # Simple JSONPath implementation (dot notation only)
            if ($content -is [pscustomobject] -or $content -is [hashtable]) {
                $result = $content
                foreach ($segment in $path.Split('.')) {
                    if ($null -eq $result) { return $null }
                    $result = $result.$segment
                }
                return $result
            }
            return $content
        }
        return [JsoEncoder]::new('jsonpath', @{Path = $Path}, $jsonPathScript)
    }

    static [JsoEncoder] CreateTabular([string[]]$Columns = $null) {
        $tabularScript = {
            param($content, $options)
            if ($content -is [array] -or $content -is [System.Collections.IEnumerable]) {
                # Simple tabular conversion - collect all unique keys if no columns specified
                $allItems = @($content)
                if ($allItems.Count -eq 0) { return @() }

                $columns = $options.Columns
                if (-not $columns) {
                    $uniqueKeys = [System.Collections.Generic.HashSet[string]]::new()
                    foreach ($item in $allItems) {
                        if ($item -is [pscustomobject] -or $item -is [hashtable]) {
                            foreach ($prop in $item.PSObject.Properties) {
                                [void]$uniqueKeys.Add($prop.Name)
                            }
                        }
                    }
                    $columns = @($uniqueKeys)
                }

                # Build table
                $table = @()
                foreach ($item in $allItems) {
                    $row = [ordered]@{}
                    foreach ($col in $columns) {
                        $row[$col] = if ($item.PSObject.Properties[$col]) { $item.$col } else { $null }
                    }
                    $table += [pscustomobject]$row
                }
                return $table
            }
            return $content
        }
        $opts = @{}
        if ($Columns) { $opts.Columns = $Columns }
        return [JsoEncoder]::new('tabular', $opts, $tabularScript)
    }
}

<#
.SYNOPSIS
JsoSharding - Generic file splitting logic.

.DESCRIPTION
Manages file sharding state for splitting large files into smaller chunks.
Tracks shard indices, record counts, and generates shard file paths.
#>
class JsoSharding {
    [int]$RecordsPerFile
    [string]$NamingPattern  # Generic: "{0}_{1}{2}" where {0}=basename, {1}=index, {2}=ext
    [int]$CurrentIndex
    [int]$CurrentRecordCount

    JsoSharding([int]$RecordsPerFile, [string]$NamingPattern) {
        $this.RecordsPerFile = $RecordsPerFile
        $this.NamingPattern = $NamingPattern
        $this.CurrentIndex = 1
        $this.CurrentRecordCount = 0
    }

    [string] GetShardPath([string]$BasePath) {
        $directory = [System.IO.Path]::GetDirectoryName($BasePath)
        $nameWithoutExt = [System.IO.Path]::GetFileNameWithoutExtension($BasePath)
        $extension = [System.IO.Path]::GetExtension($BasePath)

        $fileName = $this.NamingPattern -f $nameWithoutExt, $this.CurrentIndex, $extension
        return Join-Path $directory $fileName
    }

    [bool] ShouldCreateNewShard() {
        return $this.CurrentRecordCount -ge $this.RecordsPerFile
    }

    [void] NextShard() {
        $this.CurrentIndex++
        $this.CurrentRecordCount = 0
    }

    [void] RecordWritten() {
        $this.CurrentRecordCount++
    }

    [void] Reset() {
        $this.CurrentIndex = 1
        $this.CurrentRecordCount = 0
    }
}

<#
.SYNOPSIS
Create a new JsoEncoder with the specified transformation.

.DESCRIPTION
Factory function for creating content encoders. Supported types:
- Identity: No transformation
- Minifier: Simple whitespace reduction
- Canonical: Deterministic JSON serialization
- JsonPath: Extract specific JSON paths (dot notation)
- Tabular: Convert arrays to tabular format with column alignment
- Custom: User-provided transformation scriptblock

.PARAMETER Type
The type of encoder to create.

.PARAMETER Options
Optional configuration hashtable for the encoder.

.PARAMETER CustomScript
Required for Custom type - scriptblock accepting ($content, $options).

.PARAMETER JsonPath
Required for JsonPath type - dot-notation path (e.g., "data.items.name").

.PARAMETER TableColumns
Optional for Tabular type - array of column names to include.

.EXAMPLE
$encoder = New-JsoEncoder -Type Minifier
$minified = $encoder.Encode("  lots   of   spaces  ")
# Returns: "lots of spaces"

.EXAMPLE
$encoder = New-JsoEncoder -Type JsonPath -JsonPath "user.email"
$email = $encoder.Encode($jsonObject)
#>
function New-JsoEncoder {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [ValidateSet('Identity', 'Minifier', 'Canonical', 'JsonPath', 'Tabular', 'Custom')]
        [string]$Type,

        [hashtable]$Options = @{},

        [scriptblock]$CustomScript,

        [string]$JsonPath,

        [string[]]$TableColumns
    )

    switch ($Type) {
        'Identity' { return [JsoEncoder]::CreateIdentity() }
        'Minifier' { return [JsoEncoder]::CreateMinifier() }
        'Canonical' { return [JsoEncoder]::CreateCanonical() }
        'JsonPath' {
            if (-not $JsonPath) {
                throw "JsonPath parameter is required for JsonPath encoder type"
            }
            return [JsoEncoder]::CreateJsonPath($JsonPath)
        }
        'Tabular' {
            return [JsoEncoder]::CreateTabular($TableColumns)
        }
        'Custom' {
            if (-not $CustomScript) {
                throw "CustomScript is required for Custom encoder type"
            }
            return [JsoEncoder]::new('custom', $Options, $CustomScript)
        }
    }
}

# ================================================================
# SECTION 3: BLOOM FILTERS (~128 lines)
# ================================================================

<#
.SYNOPSIS
Create new Bloom filter for probabilistic set membership testing.
#>
function New-BloomFilter {
    [CmdletBinding()]
    param(
        [int]$ExpectedItems = 10000,
        [double]$FalsePositiveRate = 0.01
    )

    # Calculate optimal bit array size
    $m = [Math]::Ceiling(($ExpectedItems * [Math]::Log($FalsePositiveRate)) / [Math]::Log(1 / [Math]::Pow(2, [Math]::Log(2))))

    # Calculate optimal number of hash functions
    $k = [Math]::Ceiling(($m / $ExpectedItems) * [Math]::Log(2))

    return [PSCustomObject]@{
        PSTypeName = 'Jso.BloomFilter'
        BitArray = [System.Collections.BitArray]::new([int]$m)
        Size = [int]$m
        HashCount = [int]$k
        ItemCount = 0
        ExpectedItems = $ExpectedItems
        FalsePositiveRate = $FalsePositiveRate
    }
}

<#
.SYNOPSIS
Get multiple hash values for Bloom filter (double hashing).
#>
function Get-BloomFilterHashes {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Item,

        [Parameter(Mandatory)]
        [int]$HashCount,

        [Parameter(Mandatory)]
        [int]$Size
    )

    $bytes = [Text.Encoding]::UTF8.GetBytes($Item)

    # Primary hash (FNV-1a)
    [long]$hash1 = 2166136261
    foreach ($byte in $bytes) {
        $hash1 = $hash1 -bxor $byte
        $hash1 = ($hash1 * 16777619) % [Math]::Pow(2, 32)
    }

    # Secondary hash (djb2)
    [long]$hash2 = 5381
    foreach ($byte in $bytes) {
        $hash2 = (($hash2 -shl 5) + $hash2) + $byte
    }

    # Generate k hashes using double hashing
    $hashes = [List[int]]::new()
    for ($i = 0; $i -lt $HashCount; $i++) {
        $combined = ($hash1 + $i * $hash2) % $Size
        if ($combined -lt 0) { $combined += $Size }
        $hashes.Add([int]$combined)
    }

    return $hashes
}

<#
.SYNOPSIS
Add item to Bloom filter.
#>
function Add-BloomFilterItem {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [PSCustomObject]$BloomFilter,

        [Parameter(Mandatory)]
        [string]$Item
    )

    $hashes = Get-BloomFilterHashes -Item $Item -HashCount $BloomFilter.HashCount -Size $BloomFilter.Size

    foreach ($hash in $hashes) {
        $BloomFilter.BitArray[$hash] = $true
    }

    $BloomFilter.ItemCount++
}

<#
.SYNOPSIS
Test if item might be in Bloom filter (no false negatives, possible false positives).
#>
function Test-BloomFilterItem {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [PSCustomObject]$BloomFilter,

        [Parameter(Mandatory)]
        [string]$Item
    )

    $hashes = Get-BloomFilterHashes -Item $Item -HashCount $BloomFilter.HashCount -Size $BloomFilter.Size

    foreach ($hash in $hashes) {
        if (-not $BloomFilter.BitArray[$hash]) {
            return $false  # Definitely not in set
        }
    }

    return $true  # Probably in set
}

# ================================================================
# SECTION 4: JSONL STREAMING (~92 lines)
# ================================================================

<#
.SYNOPSIS
JSONL enumerator for constant-memory streaming.
#>
class JsonlEnumerator : System.Collections.IEnumerable {
    [string]$FilePath
    [int]$Skip
    [int]$Take

    JsonlEnumerator([string]$filePath, [int]$skip, [int]$take) {
        $this.FilePath = $filePath
        $this.Skip = $skip
        $this.Take = $take
    }

    [System.Collections.IEnumerator] GetEnumerator() {
        return [JsonlEnumeratorImpl]::new($this.FilePath, $this.Skip, $this.Take)
    }
}

class JsonlEnumeratorImpl : System.Collections.IEnumerator {
    [string]$FilePath
    [System.IO.StreamReader]$Reader
    [int]$Skip
    [int]$Take
    [int]$CurrentIndex
    [int]$EmittedCount
    [object]$Current

    JsonlEnumeratorImpl([string]$filePath, [int]$skip, [int]$take) {
        $this.FilePath = $filePath
        $this.Skip = $skip
        $this.Take = $take
        $this.CurrentIndex = -1
        $this.EmittedCount = 0
        $this.Reader = [System.IO.StreamReader]::new($filePath, [Text.Encoding]::UTF8)
    }

    [bool] MoveNext() {
        while ($true) {
            $line = $this.Reader.ReadLine()
            if ($null -eq $line) {
                return $false  # EOF
            }

            $this.CurrentIndex++

            # Skip blank lines
            if ([string]::IsNullOrWhiteSpace($line)) {
                continue
            }

            # Apply skip offset
            if ($this.CurrentIndex -lt $this.Skip) {
                continue
            }

            # Apply take limit
            if ($this.Take -gt 0 -and $this.EmittedCount -ge $this.Take) {
                return $false
            }

            # Parse JSON
            try {
                $this.Current = $line | ConvertFrom-Json -ErrorAction Stop
                $this.EmittedCount++
                return $true
            }
            catch {
                Write-Warning "Skipping invalid JSON at line $($this.CurrentIndex): $_"
                continue
            }
        }
        # This should never be reached due to while($true), but satisfies parser
        return $false
    }

    [void] Reset() {
        $this.Reader.Close()
        $this.Reader = [System.IO.StreamReader]::new($this.FilePath, [Text.Encoding]::UTF8)
        $this.CurrentIndex = -1
        $this.EmittedCount = 0
        $this.Current = $null
    }

    [object] get_Current() {
        return $this.Current
    }

    [void] Dispose() {
        if ($this.Reader) {
            $this.Reader.Close()
        }
    }
}

<#
.SYNOPSIS
Get JSONL enumerator for lazy streaming (constant memory).
#>
function Get-JsonlEnumerator {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$FilePath,

        [int]$Skip = 0,

        [int]$Take = 0
    )

    if (-not (Test-Path $FilePath)) {
        throw "JSONL file not found: $FilePath"
    }

    return [JsonlEnumerator]::new($FilePath, $Skip, $Take)
}

# ================================================================
# SECTION 5: BINARY INDEXING (~118 lines)
# ================================================================

<#
.SYNOPSIS
Create binary index for JSONL file (byte offsets for O(1) access).
#>
function New-JsonlBinaryIndex {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$JsonlPath,

        [string]$IndexPath = $null
    )

    if (-not (Test-Path $JsonlPath)) {
        throw "JSONL file not found: $JsonlPath"
    }

    if (-not $IndexPath) {
        $IndexPath = "$JsonlPath.idx"
    }

    # Create index file
    $stream = [FileStream]::new($IndexPath, [FileMode]::Create, [FileAccess]::Write, [FileShare]::None)
    $writer = [BinaryWriter]::new($stream)

    try {
        # Write magic header: "JSOI" (JSON Index)
        $writer.Write([byte[]]@(0x4A, 0x53, 0x4F, 0x49))

        # Write version: 1
        $writer.Write([int32]1)

        # Write line count placeholder (will update at end)
        $lineCountPos = $stream.Position
        $writer.Write([int32]0)

        # Read JSONL and write offsets
        $reader = [StreamReader]::new($JsonlPath, [Text.Encoding]::UTF8)
        $lineCount = 0
        $byteOffset = 0

        while ($null -ne ($line = $reader.ReadLine())) {
            if (-not [string]::IsNullOrWhiteSpace($line)) {
                $writer.Write([int64]$byteOffset)
                $lineCount++
            }

            # Calculate byte offset (UTF-8 encoding + newline)
            $byteOffset += [Text.Encoding]::UTF8.GetByteCount($line) + 1
        }

        $reader.Close()

        # Update line count in header
        $stream.Seek($lineCountPos, [SeekOrigin]::Begin) | Out-Null
        $writer.Write([int32]$lineCount)

        Write-Verbose "Created index with $lineCount entries at $IndexPath"

        return @{
            IndexPath = $IndexPath
            LineCount = $lineCount
        }
    }
    finally {
        $writer.Close()
        $stream.Close()
    }
}

<#
.SYNOPSIS
Read JSONL line by index using binary index (O(1) access).
#>
function Read-JsonlBinaryIndex {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$JsonlPath,

        [Parameter(Mandatory)]
        [int]$LineIndex,

        [string]$IndexPath = $null
    )

    if (-not $IndexPath) {
        $IndexPath = "$JsonlPath.idx"
    }

    if (-not (Test-Path $IndexPath)) {
        throw "Index not found: $IndexPath. Run New-JsonlBinaryIndex first."
    }

    # Read index file
    $indexStream = [FileStream]::new($IndexPath, [FileMode]::Open, [FileAccess]::Read, [FileShare]::Read)
    $indexReader = [BinaryReader]::new($indexStream)

    try {
        # Verify magic header
        $magic = $indexReader.ReadBytes(4)
        if ($magic[0] -ne 0x4A -or $magic[1] -ne 0x53 -or $magic[2] -ne 0x4F -or $magic[3] -ne 0x49) {
            throw "Invalid index file format"
        }

        # Read version
        $version = $indexReader.ReadInt32()
        if ($version -ne 1) {
            throw "Unsupported index version: $version"
        }

        # Read line count
        $lineCount = $indexReader.ReadInt32()

        if ($LineIndex -lt 0 -or $LineIndex -ge $lineCount) {
            throw "Line index out of range: $LineIndex (valid: 0-$($lineCount-1))"
        }

        # Seek to offset position (header: 12 bytes, each offset: 8 bytes)
        $offsetPos = 12 + ($LineIndex * 8)
        $indexStream.Seek($offsetPos, [SeekOrigin]::Begin) | Out-Null

        # Read byte offset
        $byteOffset = $indexReader.ReadInt64()

        # Read line from JSONL file
        $jsonlStream = [FileStream]::new($JsonlPath, [FileMode]::Open, [FileAccess]::Read, [FileShare]::Read)
        $jsonlReader = [StreamReader]::new($jsonlStream, [Text.Encoding]::UTF8)

        try {
            $jsonlStream.Seek($byteOffset, [SeekOrigin]::Begin) | Out-Null
            $line = $jsonlReader.ReadLine()

            return $line | ConvertFrom-Json
        }
        finally {
            $jsonlReader.Close()
            $jsonlStream.Close()
        }
    }
    finally {
        $indexReader.Close()
        $indexStream.Close()
    }
}

# ================================================================
# SECTION 6: JSON UTILITIES (~112 lines)
# ================================================================

<#
.SYNOPSIS
Convert to canonical JSON (deterministic serialization).
#>
function ConvertTo-CanonicalJson {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory, ValueFromPipeline)]
        [object]$InputObject,

        [int]$Depth = 100,

        [switch]$Compress
    )

    process {
        if ($Compress) {
            return $InputObject | ConvertTo-Json -Depth $Depth -Compress
        }
        else {
            return $InputObject | ConvertTo-Json -Depth $Depth
        }
    }
}

<#
.SYNOPSIS
Get SHA256 hash of file content.
#>
function Get-FileSha256 {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$FilePath
    )

    if (-not (Test-Path $FilePath)) {
        throw "File not found: $FilePath"
    }

    $stream = [FileStream]::new($FilePath, [FileMode]::Open, [FileAccess]::Read, [FileShare]::Read)
    try {
        $sha256 = [Security.Cryptography.SHA256]::Create()
        $hashBytes = $sha256.ComputeHash($stream)
        return [BitConverter]::ToString($hashBytes).Replace('-', '').ToLowerInvariant()
    }
    finally {
        $stream.Close()
    }
}


# Move this somewhere appropriate during update
function Get-FileSha256 {
    [CmdletBinding()]
    param([Parameter(Mandatory)] [string] $Path)

    if (-not (Test-Path -Path $Path)) { throw "File not found: $Path" }

    $fs = [IO.File]::OpenRead($Path)
    try {
        # It just delegates to the primitive
        return [SHA256]::Compute($fs)
    }
    finally {
        $fs.Dispose()
    }
}


function Get-FileContentHashSafe {
    <#
    .SYNOPSIS
    Safely computes MD5 hash of file content.
    #>
    [CmdletBinding()]
    param([string]$FilePath)

    if (-not (Test-Path $FilePath)) { return "" }

    try {
        $content = Get-Content $FilePath -Raw -ErrorAction SilentlyContinue
        if (-not $content) { return "" }

        $bytes = [System.Text.Encoding]::UTF8.GetBytes($content)
        $hash = [System.Security.Cryptography.MD5]::Create().ComputeHash($bytes)
        return [System.BitConverter]::ToString($hash).Replace("-", "")
    } catch {
        return ""
    }
}


<#
.SYNOPSIS
Merge JSON objects (shallow merge, right precedence).
#>
function Merge-JsonObjects {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [PSCustomObject]$Left,

        [Parameter(Mandatory)]
        [PSCustomObject]$Right
    )

    $merged = [PSCustomObject]@{}

    # Copy left properties
    foreach ($prop in $Left.PSObject.Properties) {
        $merged | Add-Member -MemberType NoteProperty -Name $prop.Name -Value $prop.Value
    }

    # Overwrite with right properties
    foreach ($prop in $Right.PSObject.Properties) {
        if ($merged.PSObject.Properties[$prop.Name]) {
            $merged.PSObject.Properties[$prop.Name].Value = $prop.Value
        }
        else {
            $merged | Add-Member -MemberType NoteProperty -Name $prop.Name -Value $prop.Value
        }
    }

    return $merged
}

<#
.SYNOPSIS
Get maximum depth of JSON structure.
#>
function Get-JsonDepth {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [object]$InputObject
    )

    function Get-Depth {
        param($obj, $currentDepth = 0)

        if ($obj -is [PSCustomObject] -or $obj -is [hashtable]) {
            $maxChildDepth = $currentDepth
            foreach ($prop in $obj.PSObject.Properties) {
                $childDepth = Get-Depth -obj $prop.Value -currentDepth ($currentDepth + 1)
                if ($childDepth -gt $maxChildDepth) {
                    $maxChildDepth = $childDepth
                }
            }
            return $maxChildDepth
        }
        elseif ($obj -is [array] -or $obj -is [System.Collections.IEnumerable]) {
            $maxChildDepth = $currentDepth
            foreach ($item in $obj) {
                $childDepth = Get-Depth -obj $item -currentDepth ($currentDepth + 1)
                if ($childDepth -gt $maxChildDepth) {
                    $maxChildDepth = $childDepth
                }
            }
            return $maxChildDepth
        }
        else {
            return $currentDepth
        }
    }

    return Get-Depth -obj $InputObject
}

# ================================================================
# EXPORTS
# ================================================================

Export-ModuleMember -Function @(
    # Hash Primitives
    'Resolve-CanonicalPath',

    # Hash Applications (built on hashing-primitives)
    # Refactored in Phase 1 to use primitives from hashing-primitives
    'Get-PathHash',          # Uses Get-Hash primitive
    'Get-ContentHash',       # Uses RabinKarpHash (different algorithm)
    'Get-ContentChunks',     # Uses Get-ContentBoundaryOffsets primitive
    'Find-StringPattern',    # Moved from hashing-primitives, uses Polynomial/RollingWindow

    # JSO-Scripts Orchestration
    'New-JsoEncoder',

    # Bloom Filters
    'New-BloomFilter',
    'Add-BloomFilterItem',
    'Test-BloomFilterItem',
    'Get-BloomFilterHashes',

    # JSONL Streaming
    'Get-JsonlEnumerator',

    # Binary Indexing
    'New-JsonlBinaryIndex',
    'Read-JsonlBinaryIndex',

    # JSON Utilities
    'ConvertTo-CanonicalJson',
    'Get-FileSha256',
    'Merge-JsonObjects',
    'Get-JsonDepth'
)
