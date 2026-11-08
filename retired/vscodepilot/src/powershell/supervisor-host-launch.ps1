#Requires -Version 7.2

<#
.SYNOPSIS
    Starts the persistent supervisor host (JSON-RPC server).

.DESCRIPTION
    Entry point that spawns the persistent supervisor process.
    Handles JSON-RPC communication with TypeScript extension.

    COMMUNICATION: JSON-RPC via stdin/stdout
    LIFECYCLE: Persistent (lives until shutdown request)
    SPAWNED BY: TypeScript extension on activation

.NOTES
    Domain: Supervisor
    Role: Launcher (Persistent Server)
    Pattern: JSON-RPC Server
#>


[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$WorkspacePath,

    [Parameter(Mandatory)]
    [string]$ExtensionPath
)

# ============================================================
# MODULE IMPORT
# ============================================================

$ErrorActionPreference = 'Stop'
$DebugPreference = 'Continue'

$moduleName = "supervisor-host"
$modulePath = Join-Path $PSScriptRoot "$moduleName.psm1"

try {
    Import-Module $modulePath -Force -ErrorAction Stop
}
catch {
    Write-Error "Failed to import module $moduleName : $_"
    exit 1
}

# ============================================================
# INITIALIZATION & STARTUP
# ============================================================

try {
    # Initialize the worker
    Initialize-CopilotWorker -WorkspacePath $WorkspacePath -ExtensionPath $ExtensionPath

    # Start the JSON-RPC message loop (blocks until shutdown)
    Start-JsonRpcLoop
}
catch {
    Write-Error "Copilot Worker failed: $_"
    Write-Error $_.ScriptStackTrace
    exit 1
}
