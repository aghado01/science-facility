#!/usr/bin/env -S pwsh -NoProfile -ExecutionPolicy Bypass -File
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../brewery/node/runtime.ps1')
exit (Invoke-ParaNodeEntry 'quarantine-admin.js' $args)
