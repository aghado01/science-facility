# rs.core.learning.psm1
#Requires -Version 7.2

using namespace System.Collections.Generic

<#
.SYNOPSIS
    Online learning primitive for tracking "Expected Uncertainty".
.DESCRIPTION
    Implements Welford's Algorithm for one-pass variance/covariance updates.
    Serves as the "Internal Model" for the Supervisor, allowing it to
    quantify Surprisal (Mahalanobis distance) without storing history.
#>
class OnlineLearner {
    # The "Internal Model" state
    [long] $Count
    [Dictionary[string, double]] $Mean
    [Dictionary[string, Dictionary[string, double]]] $M2 # Sum of squares of differences

    # Configuration
    [double] $LearningRate # For exponential moving average (forgetting factor)

    OnlineLearner([double]$learningRate = 0.0) {
        $this.Count = 0
        $this.Mean = [Dictionary[string, double]]::new()
        $this.M2 = [Dictionary[string, Dictionary[string, double]]]::new()
        $this.LearningRate = $learningRate
    }

    <#
    .SYNOPSIS
        Updates the internal model with a new observation.
        Returns the "Surprisal" (Anomaly Score) of this observation *before* integration.
    #>
    [double] Learn([hashtable]$Observation) {
        # 1. Calculate Surprisal (Prediction Error) against CURRENT model
        $surprise = $this.GetMahalanobisDistance($Observation)

        # 2. Update Model (Homeostasis)
        $this.Count++

        foreach ($key in $Observation.Keys) {
            $x = [double]$Observation[$key]

            # Initialize if new dimension discovered
            if (-not $this.Mean.ContainsKey($key)) {
                $this.Mean[$key] = 0.0
                $this.M2[$key] = [Dictionary[string, double]]::new()
            }

            # Welford's Update: Delta from old mean
            $delta = $x - $this.Mean[$key]

            # Update Mean
            if ($this.LearningRate -gt 0) {
                # Exponential Moving Average (Adaptation)
                $this.Mean[$key] += $this.LearningRate * $delta
            } else {
                # Standard Cumulative Average
                $this.Mean[$key] += $delta / $this.Count
            }

            # Update Covariance Matrix (M2)
            foreach ($otherKey in $Observation.Keys) {
                if (-not $this.M2[$key].ContainsKey($otherKey)) {
                    $this.M2[$key][$otherKey] = 0.0
                }

                $y = [double]$Observation[$otherKey]
                # Critical: Use Mean *after* update for one term, *before* for the other?
                # Welford standard: M2 += (x - oldMean)(x - newMean)
                # Simplification for diagonal (Variance):
                if ($key -eq $otherKey) {
                    $delta2 = $x - $this.Mean[$key]
                    $this.M2[$key][$key] += $delta * $delta2
                }
            }
        }

        return $surprise
    }

    <#
    .SYNOPSIS
        Calculates Mahalanobis distance of observation from the current distribution.
        d(x) = sqrt( (x-u)^T * C^-1 * (x-u) )
    #>
    [double] GetMahalanobisDistance([hashtable]$Vector) {
        if ($this.Count -lt 2) { return 0.0 } # Not enough data to be surprised

        # Simplified: Calculating diagonal distance (Z-score sum) for performance
        # Full Mahalanobis inversion is O(d^3), might be too heavy for endoskeleton loops
        # We use a diagonal approximation (Euclidean distance normalized by Variance)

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

    <#
    .SYNOPSIS
        Exports the internal model state (Semantic Memory).
    #>
    [PSCustomObject] GetState() {
        return [PSCustomObject]@{
            Count = $this.Count
            Mean = $this.Mean
            # Return Variance vector instead of full Covariance matrix for readability
            Variance = $this.Mean.Keys | ForEach-Object {
                @{$_ = $this.M2[$_][$_] / [Math]::Max(1, $this.Count - 1)}
            }
        }
    }
}
