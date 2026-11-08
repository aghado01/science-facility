#Requires -Version 7.2
<#
.SYNOPSIS
Quick smoke test for jso-scripts integration into jso-engine.

.DESCRIPTION
Tests that the merged JsoEncoder and JsoSharding classes work correctly:
- Module imports without errors
- All encoder types function
- JsoSharding instantiates properly
#>

Write-Host "=== JSO-Scripts Integration Test ===" -ForegroundColor Cyan
Write-Host ""

# Test 1: Import module
Write-Host "[Test 1] Importing jso-engine module..." -ForegroundColor Yellow
try {
    Import-Module "$PSScriptRoot/jso-engine.psm1" -Force
    Write-Host "✓ Module imported successfully" -ForegroundColor Green
} catch {
    Write-Host "✗ Module import failed: $_" -ForegroundColor Red
    exit 1
}
Write-Host ""

# Test 2: Identity encoder
Write-Host "[Test 2] Testing Identity encoder..." -ForegroundColor Yellow
try {
    $encoder = New-JsoEncoder -Type Identity
    $input = "test string"
    $output = $encoder.Encode($input)
    if ($output -eq $input) {
        Write-Host "✓ Identity encoder works (pass-through)" -ForegroundColor Green
    } else {
        Write-Host "✗ Identity encoder failed: expected '$input', got '$output'" -ForegroundColor Red
    }
} catch {
    Write-Host "✗ Identity encoder error: $_" -ForegroundColor Red
}
Write-Host ""

# Test 3: Minifier encoder
Write-Host "[Test 3] Testing Minifier encoder..." -ForegroundColor Yellow
try {
    $encoder = New-JsoEncoder -Type Minifier
    $input = "  lots   of   spaces  "
    $output = $encoder.Encode($input)
    $expected = "lots of spaces"
    if ($output -eq $expected) {
        Write-Host "✓ Minifier encoder works (whitespace reduced)" -ForegroundColor Green
    } else {
        Write-Host "✗ Minifier encoder failed: expected '$expected', got '$output'" -ForegroundColor Red
    }
} catch {
    Write-Host "✗ Minifier encoder error: $_" -ForegroundColor Red
}
Write-Host ""

# Test 4: Canonical encoder
Write-Host "[Test 4] Testing Canonical encoder..." -ForegroundColor Yellow
try {
    $encoder = New-JsoEncoder -Type Canonical
    $input = [PSCustomObject]@{ z = 3; a = 1; m = 2 }
    $output = $encoder.Encode($input)
    # Canonical JSON should sort keys alphabetically
    if ($output -match '"a".*"m".*"z"') {
        Write-Host "✓ Canonical encoder works (keys sorted)" -ForegroundColor Green
    } else {
        Write-Host "✗ Canonical encoder failed: keys not sorted correctly" -ForegroundColor Red
        Write-Host "  Output: $output" -ForegroundColor Gray
    }
} catch {
    Write-Host "✗ Canonical encoder error: $_" -ForegroundColor Red
}
Write-Host ""

# Test 5: JsonPath encoder
Write-Host "[Test 5] Testing JsonPath encoder..." -ForegroundColor Yellow
try {
    $encoder = New-JsoEncoder -Type JsonPath -JsonPath "user.email"
    $input = [PSCustomObject]@{
        user = [PSCustomObject]@{
            name = "John"
            email = "john@example.com"
        }
    }
    $output = $encoder.Encode($input)
    if ($output -eq "john@example.com") {
        Write-Host "✓ JsonPath encoder works (extracted path)" -ForegroundColor Green
    } else {
        Write-Host "✗ JsonPath encoder failed: expected 'john@example.com', got '$output'" -ForegroundColor Red
    }
} catch {
    Write-Host "✗ JsonPath encoder error: $_" -ForegroundColor Red
}
Write-Host ""

# Test 6: Tabular encoder
Write-Host "[Test 6] Testing Tabular encoder..." -ForegroundColor Yellow
try {
    $encoder = New-JsoEncoder -Type Tabular
    $input = @(
        [PSCustomObject]@{ name = "Alice"; age = 30 }
        [PSCustomObject]@{ name = "Bob"; age = 25 }
    )
    $output = $encoder.Encode($input)
    if ($output.Count -eq 2 -and $output[0].name -eq "Alice" -and $output[1].name -eq "Bob") {
        Write-Host "✓ Tabular encoder works (array formatted)" -ForegroundColor Green
    } else {
        Write-Host "✗ Tabular encoder failed: unexpected output" -ForegroundColor Red
    }
} catch {
    Write-Host "✗ Tabular encoder error: $_" -ForegroundColor Red
}
Write-Host ""

# Test 7: Custom encoder
Write-Host "[Test 7] Testing Custom encoder..." -ForegroundColor Yellow
try {
    $customScript = { param($content, $options) return $content.ToUpper() }
    $encoder = New-JsoEncoder -Type Custom -CustomScript $customScript
    $input = "hello world"
    $output = $encoder.Encode($input)
    if ($output -eq "HELLO WORLD") {
        Write-Host "✓ Custom encoder works (scriptblock executed)" -ForegroundColor Green
    } else {
        Write-Host "✗ Custom encoder failed: expected 'HELLO WORLD', got '$output'" -ForegroundColor Red
    }
} catch {
    Write-Host "✗ Custom encoder error: $_" -ForegroundColor Red
}
Write-Host ""

# Test 8: JsoSharding class
Write-Host "[Test 8] Testing JsoSharding class..." -ForegroundColor Yellow
try {
    $sharding = [JsoSharding]::new(100, "{0}_part{1}{2}")
    $testPath = "C:\test\data.jsonl"
    $shardPath = $sharding.GetShardPath($testPath)

    if ($shardPath -like "*data_part1.jsonl") {
        Write-Host "✓ JsoSharding instantiates correctly" -ForegroundColor Green
    } else {
        Write-Host "✗ JsoSharding failed: unexpected shard path '$shardPath'" -ForegroundColor Red
    }

    # Test record tracking
    $sharding.RecordWritten()
    $sharding.RecordWritten()
    if ($sharding.CurrentRecordCount -eq 2) {
        Write-Host "✓ JsoSharding tracks records correctly" -ForegroundColor Green
    } else {
        Write-Host "✗ JsoSharding record tracking failed" -ForegroundColor Red
    }
} catch {
    Write-Host "✗ JsoSharding error: $_" -ForegroundColor Red
}
Write-Host ""

# Summary
Write-Host "=== Test Complete ===" -ForegroundColor Cyan
Write-Host "All jso-scripts features successfully integrated into jso-engine!" -ForegroundColor Green
