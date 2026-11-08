# powershell/simhash.psm1
#Requires -Version 7.2

# Import your existing primitives (The Endoskeleton)
Import-Module "$PSScriptRoot/hashing-primitives.psm1" -Force

class SimHashFeature {
    [string]$Feature
    [int]$Weight
}

function Get-SimHash {
    <#
    .SYNOPSIS
        Generates a 64-bit Locality Sensitive Hash (SimHash) for text content.
    .DESCRIPTION
        Projects high-dimensional content features onto a 64-bit fingerprint.
        Hamming distance between fingerprints approximates Jaccard similarity.
        Uses the existing FNV1a primitive for feature hashing.
    .PARAMETER Text
        The content to hash.
    .PARAMETER SlidingWindow
        If set, uses rolling N-grams as features (Context-Aware).
        If 0 (default), uses whitespace tokenization (Bag-of-Words).
    .EXAMPLE
        $sig1 = Get-SimHash -Text "function Get-User { return $user }"
        $sig2 = Get-SimHash -Text "function Get-Client { return $client }"
        # High similarity -> Low Hamming distance
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)]
        [string]$Text,

        [int]$SlidingWindow = 0
    )

    # 1. Feature Extraction (The Sensory Layer)
    $features = if ($SlidingWindow -gt 0) {
        # Use your existing RollingHash primitive for N-gram features
        $rolling = Get-RollingHashes -Content $Text -WindowSize $SlidingWindow
        $rolling | ForEach-Object { $_.Hash.ToString() }
    }
    else {
        # Simple tokenization (can be replaced by SemanticSegmentation later)
        $Text -split '\s+' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
    }

    # 2. Vector Accumulation (The Projection)
    # We simulate a 64-dimension vector initialized to 0
    $v = New-Object int[] 64

    foreach ($feat in $features) {
        # Hash the feature into 64-bit space using FNV1a (from primitives)
        # We rely on the fact that your FNV1a returns a [long] (64-bit signed)
        $hash = [FNV1a]::Compute($feat)

        # For each bit in the hash
        for ($i = 0; $i -lt 64; $i++) {
            # Check if the i-th bit is set
            $bitSet = ($hash -band (1L -shl $i)) -ne 0

            if ($bitSet) {
                $v[$i] += 1  # Add weight
            } else {
                $v[$i] -= 1  # Subtract weight
            }
        }
    }

    # 3. Fingerprint Generation (The Thresholding)
    [long]$fingerprint = 0
    for ($i = 0; $i -lt 64; $i++) {
        if ($v[$i] -gt 0) {
            $fingerprint = $fingerprint -bor (1L -shl $i)
        }
    }

    # Return hex signature for JSON manifest compatibility
    return "{0:x16}" -f $fingerprint
}

function Get-HammingDistance {
    <#
    .SYNOPSIS
        Calculates Hamming distance between two hex SimHash signatures.
    .DESCRIPTION
        Returns number of differing bits (0-64).
        Lower distance = Higher similarity.
    #>
    param(
        [string]$Sig1,
        [string]$Sig2
    )

    $n1 = [Convert]::ToInt64($Sig1, 16)
    $n2 = [Convert]::ToInt64($Sig2, 16)

    $xor = $n1 -bxor $n2
    $dist = 0

    # Population count (Kernighan's algorithm)
    while ($xor -ne 0) {
        $dist++
        $xor = $xor -band ($xor - 1)
    }

    return $dist
}

function Get-MahalanobisDistance {
    <#
    .SYNOPSIS
        Calculates Mahalanobis distance of observation from the current distribution.
        d(x) = sqrt( (x-u)^T * C^-1 * (x-u) )
    #>
    [CmdletBinding()]
    param(
        [hashtable]$Mean,
        [hashtable]$M2,
        [int]$Count,
        [hashtable]$Vector
    )
    [double] GetMahalanobisDistance([hashtable]$Vector) {
        if ($this.Count -lt 2) { return 0.0 } # Not enough data to be surprised

        # Simplified: Calculating diagonal distance (Z-score sum) for performance
        # Full Mahalanobis inversion is O(d^3), might be too heavy for endoskeleton loops
        # We use a diagonal approximation (Euclidean distance normalized by Variance)
        # USER: But we will give the full monty a shot, eventually.

        $sumSqDist = 0.0

        foreach ($key in $Vector.Keys) {
            if ($this.Mean.ContainsKey($key)) {
                $mu = $this.Mean[$key]
                $var = $this.M2[$key][$key] / ($this.Count - 1)

                if ($var -gt 1e-9) {
                    $diff = [double]$Vector[$key] - $mu
                    $sumSqDist += ($diff * $diff) / $var
                }
            }
        }

        return [Math]::Sqrt($sumSqDist)
    }
}

# need to port over other distance metrics later (manhattan, mahalanboiss, etcs)

Export-ModuleMember -Function Get-SimHash, Get-HammingDistance, Get-MahalanobisDistance
