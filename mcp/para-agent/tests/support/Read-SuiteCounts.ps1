function Read-SuiteCounts {
    param([object[]] $Lines, [string] $Id, [switch] $Live)

    $summaryPrefix = 'PARA_TEST_SUMMARY '
    $terminal = @($Lines | Where-Object { ([string]$_).StartsWith($summaryPrefix, [StringComparison]::Ordinal) })
    if ($terminal.Count -ne 1) {
        throw "suite '$Id' emitted $($terminal.Count) terminal summaries"
    }
    $summaryJson = ([string]$terminal[0]).Substring($summaryPrefix.Length)
    $summary = $summaryJson | ConvertFrom-Json -Depth 20 -NoEnumerate
    if ($summary -isnot [pscustomobject] -or $summary.schema_version -ne 1) {
        throw "suite '$Id' emitted an unsupported summary"
    }
    $counts = @{}
    foreach ($field in 'discovered', 'completed', 'passed', 'failed', 'skipped', 'cancelled') {
        $property = $summary.PSObject.Properties[$field]
        if ($null -eq $property) {
            throw "suite '$Id' summary is missing required count '$field'"
        }
        $value = $property.Value
        if ($value -is [bool] -or -not ($value -is [ValueType])) {
            throw "suite '$Id' summary count '$field' is not an integer"
        }
        try {
            $number = [decimal]$value
        }
        catch {
            throw "suite '$Id' summary count '$field' is not an integer"
        }
        if ($number -lt 0 -or $number -ne [decimal]::Truncate($number) -or $number -gt [long]::MaxValue) {
            throw "suite '$Id' summary count '$field' must be a nonnegative integer"
        }
        $counts[$field] = [long]$number
    }
    if ($counts.discovered -le 0) {
        throw "suite '$Id' discovered zero tests"
    }
    if ($counts.discovered -ne $counts.completed) {
        throw "suite '$Id' discovered/completed mismatch: $($counts.discovered)/$($counts.completed)"
    }
    $accounted = $counts.passed + $counts.failed + $counts.skipped + $counts.cancelled
    if ($accounted -ne $counts.completed) {
        throw "suite '$Id' completed/accounted mismatch: $($counts.completed)/$accounted"
    }
    if ($counts.failed -ne 0 -or $counts.cancelled -ne 0) {
        throw "suite '$Id' reported failed or cancelled tests"
    }
    if ($Live -and $counts.skipped -ne 0) {
        throw "live-mode suite '$Id' reported $($counts.skipped) skipped tests"
    }
    return $counts
}
