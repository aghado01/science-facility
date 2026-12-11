$ErrorActionPreference = 'Stop'
$runner = Join-Path $PSScriptRoot 'run.ps1'
$fixtureRoot = Join-Path $PSScriptRoot 'fixtures/runner'
. (Join-Path $PSScriptRoot 'support/Read-SuiteCounts.ps1')
$completed = 0

function Test-RunnerCase {
    param([string] $Fixture, [string] $ExpectedError, [switch] $Live, [string[]] $Suite)
    $manifest = Join-Path $fixtureRoot "$Fixture/manifest.json"
    # Invoke the actual script in child scope. Its exit sets LASTEXITCODE.
    $out = [Console]::Out
    $err = [Console]::Error
    $capture = [IO.StringWriter]::new()
    try {
        [Console]::SetOut($capture)
        [Console]::SetError($capture)
        & $runner -ManifestPath $manifest -Live:$Live -Suite $Suite
        $exitCode = $LASTEXITCODE
        $text = $capture.ToString()
    } finally {
        [Console]::SetOut($out)
        [Console]::SetError($err)
        $capture.Dispose()
    }
    if ($ExpectedError) {
        if ($exitCode -ne 1 -or !$text.Contains('SUITE-ABORTED') -or !$text.Contains($ExpectedError) -or $text.Contains('PARA_MANIFEST_SUMMARY ')) {
            throw "Expected '$ExpectedError' for $Fixture (exit $exitCode): $text"
        }
    } else {
        $terminal = @($text -split '\r?\n' | Where-Object { $_.StartsWith('PARA_MANIFEST_SUMMARY ') })
        if ($exitCode -ne 0 -or $terminal.Count -ne 1) { throw "Expected one summary for $Fixture (exit $exitCode): $text" }
        $result = $terminal[0].Substring('PARA_MANIFEST_SUMMARY '.Length) | ConvertFrom-Json
        if ($result.suites -ne 1 -or $result.passed -ne 1 -or $result.live -ne [bool]$Live -or !$text.Contains("[$Suite] PARA_TEST_SUMMARY ")) {
            throw "Wrong suite selected for $Fixture ($Suite): $text"
        }
    }
    $script:completed++
}

Test-RunnerCase selection -Suite bounded-pass
Test-RunnerCase selection -Live -Suite live-pass
Test-RunnerCase selection 'zero manifest.live suites' -Live -Suite bounded-pass
Test-RunnerCase selection "unknown or ineligible suite 'typo'" -Suite bounded-pass,typo
Test-RunnerCase selection "unknown or ineligible suite 'live-pass'" -Suite live-pass
Test-RunnerCase zero 'manifest selected zero suites'
Test-RunnerCase missing "listed suite 'missing' is missing"
Test-RunnerCase nonzero 'child exited 7'
Test-RunnerCase abort 'child exited 1'
Test-RunnerCase no-summary 'emitted 0 terminal summaries'
Test-RunnerCase skip '2 skipped tests' -Live

# Count validation is pure. Exercise the same validator the runner calls after child exit.
foreach ($case in @(
    @{ change = @{ schema_version = 2 }; error = 'unsupported summary' }
    @{ change = @{ passed = 0; failed = 1 }; error = 'failed or cancelled' }
    @{ change = @{ passed = 0; cancelled = 1 }; error = 'failed or cancelled' }
    @{ change = @{ passed = $true }; error = 'is not an integer' }
    @{ change = @{ discovered = 0; completed = 0; passed = 0 }; error = 'discovered zero tests' }
    @{ change = @{ discovered = 2 }; error = 'discovered/completed mismatch' }
    @{ change = @{ passed = 0 }; error = 'completed/accounted mismatch' }
    @{ change = @{ skipped = -1 }; error = 'must be a nonnegative integer' }
    @{ change = @{ passed = 0.5 }; error = 'must be a nonnegative integer' }
    @{ change = @{ passed = '1' }; error = 'is not an integer' }
    @{ change = @{ skipped = $null }; error = "missing required count 'skipped'" }
)) {
    $summary = @{ schema_version = 1; discovered = 1; completed = 1; passed = 1; failed = 0; cancelled = 0; skipped = 0 }
    foreach ($key in $case.change.Keys) {
        if ($null -eq $case.change[$key]) { $summary.Remove($key) }
        else { $summary[$key] = $case.change[$key] }
    }
    $message = ''
    try { $null = Read-SuiteCounts -Lines "PARA_TEST_SUMMARY $($summary | ConvertTo-Json -Compress)" -Id fixture }
    catch { $message = $_.Exception.Message }
    if (!$message.Contains($case.error)) { throw "Expected '$($case.error)', got '$message'" }
    $completed++
}

$message = ''
try { $null = Read-SuiteCounts -Lines @('PARA_TEST_SUMMARY {}', 'PARA_TEST_SUMMARY {}') -Id fixture }
catch { $message = $_.Exception.Message }
if (!$message.Contains('emitted 2 terminal summaries')) { throw "Expected duplicate summaries, got '$message'" }
$completed++

$counts = @{ schema_version = 1; discovered = $completed; completed = $completed; passed = $completed; failed = 0; skipped = 0; cancelled = 0 }
[Console]::Out.WriteLine("PARA_TEST_SUMMARY $($counts | ConvertTo-Json -Compress)")
