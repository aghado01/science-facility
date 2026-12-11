# Callers own the per-restore staging directory and remove it on failure.
function Get-ParaVerifiedArchive($Artifact, [string] $Build, [string] $Stage) {
    $archive = Join-Path $Build ([IO.Path]::GetFileName($Artifact.url))
    $download = !(Test-Path -LiteralPath $archive -PathType Leaf)
    $candidate = $archive
    if ($download) {
        $candidate = Join-Path $Stage 'download'
        Invoke-WebRequest -Uri $Artifact.url -OutFile $candidate
    }
    $hash = (Get-FileHash -LiteralPath $candidate -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -ne $Artifact.sha256) {
        throw "Archive SHA-256 mismatch for $candidate (expected $($Artifact.sha256), got $hash)."
    }
    if ($download) { Move-Item -LiteralPath $candidate -Destination $archive }
    return $archive
}
