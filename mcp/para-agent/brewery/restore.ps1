#requires -Version 7.0
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'node/restore-node.ps1')
if (!$env:PARA_NU_BIN) { & (Join-Path $PSScriptRoot 'nu/restore-nu.ps1') }
if ($IsWindows -and !$env:PARA_MUX_BIN) { & (Join-Path $PSScriptRoot 'mux/restore-mux.ps1') }
