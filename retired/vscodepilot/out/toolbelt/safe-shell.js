"use strict";
/**
 * safe-shell.ts
 *
 * Gargoyle-resistant shell access for VS Code Copilot.
 *
 * REPLACES native terminal tools (run_in_terminal, getTerminalOutput, etc.)
 * with safe alternatives that:
 * 1. Send commands to interactive shell WITHOUT waiting
 * 2. Read results from console dump files (JSONL) instead of live terminal
 * 3. Use jso-engine primitives for JSONL operations
 *
 * ============================================================================
 * EXTERNAL HOST DEPENDENCY CONTRACT
 * ============================================================================
 *
 * This module does NOT import or depend on any PowerShell console capture module.
 * Instead, it depends on the JSONL dump file format produced by an external
 * console system (e.g., CyberneticConsole-Lite.psm1) that must be configured
 * by the user in their PowerShell profile.
 *
 * REQUIRED EXTERNAL SYSTEM:
 * - A PowerShell console module that captures terminal activity
 * - Must write JSONL files to: $env:COPILOT_GLOBAL_HOME/dumps/YYYY-MM-DD.jsonl
 * - Must use the ConsoleRecord schema defined below
 *
 * INSTALLATION (User's PowerShell Profile):
 * ```powershell
 * Import-Module "C:\Path\To\CyberneticConsole-Lite.psm1" -Force
 * Initialize-CyberneticConsole -Scope Global
 * ```
 *
 * DUMP FILE SCHEMA:
 * Each line must be a JSON object with these fields (see ConsoleRecord interface):
 *
 * Command records (type="cmd"):
 * {
 *   "type": "cmd",
 *   "timestamp": "2025-11-17T10:30:00.000Z",  // ISO 8601
 *   "session": "a1b2c3d4",                     // 8-char hex session ID
 *   "seq": 1,                                   // Sequence number
 *   "cmd_hash": "abc123",                       // Content hash
 *   "cwd": "C:\\Path",                          // Working directory
 *   "command": "Get-Date",                      // Command text
 *   "exit_code": 0,                             // Exit code (optional)
 *   "duration_ms": 45                           // Duration (optional)
 * }
 *
 * Output records (type="out"):
 * {
 *   "type": "out",
 *   "timestamp": "2025-11-17T10:30:00.045Z",
 *   "session": "a1b2c3d4",
 *   "seq": 2,
 *   "out_hash": "def456",
 *   "output": "Sunday, November 17, 2025...",  // Output text
 *   "compressed": false                         // Whether output is compressed
 * }
 *
 * This contract allows the console implementation to evolve independently
 * of this extension, as long as the dump file format remains compatible.
 *
 * @module safe-shell
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.DISABLE_NATIVE_TOOLS_INSTRUCTIONS = void 0;
exports.getTodaysDumpPath = getTodaysDumpPath;
exports.getDumpInfo = getDumpInfo;
exports.sendToInteractiveShell = sendToInteractiveShell;
exports.readConsoleDump = readConsoleDump;
exports.getRecentConsoleRecords = getRecentConsoleRecords;
exports.getLastCommand = getLastCommand;
exports.getErrorCommands = getErrorCommands;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
// ==================== CORE FUNCTIONS ====================
/**
 * Get path to today's console dump file.
 * Uses COPILOT_GLOBAL_HOME env var or falls back to workspace .copilot
 */
function getTodaysDumpPath() {
    const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
    const globalHome = process.env.COPILOT_GLOBAL_HOME;
    if (globalHome) {
        return path.join(globalHome, "dumps", `${today}.jsonl`);
    }
    // Fallback: look for .copilot in workspace root
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (workspaceFolders && workspaceFolders.length > 0) {
        const wsRoot = workspaceFolders[0].uri.fsPath;
        return path.join(wsRoot, ".copilot", "dumps", `${today}.jsonl`);
    }
    throw new Error("Cannot determine console dump path: COPILOT_GLOBAL_HOME not set and no workspace open");
}
/**
 * Get info about today's console dump file.
 */
function getDumpInfo() {
    const dumpPath = getTodaysDumpPath();
    const date = new Date().toISOString().split("T")[0];
    const exists = fs.existsSync(dumpPath);
    const size = exists ? fs.statSync(dumpPath).size : undefined;
    return { dumpPath, exists, size, date };
}
/**
 * Send a command to the interactive PowerShell terminal.
 * Returns immediately without waiting for output.
 * Use readConsoleDump() to retrieve results from JSONL after execution.
 *
 * @param args - Command and options
 * @returns Promise with acknowledgment (not output!)
 */
async function sendToInteractiveShell(args) {
    const newLine = args.newLine ?? true;
    const targetName = args.terminalName || "Copilot";
    // Find or create the Copilot PowerShell terminal
    let term = vscode.window.terminals.find((t) => t.name.includes(targetName) ||
        t.name.includes("PowerShell (CP)") ||
        t.name.includes("Powershell (Copilot)"));
    if (!term) {
        // Create a new terminal with the Copilot profile
        term = vscode.window.createTerminal({
            name: "Copilot PS",
            shellPath: process.env.PORTABLE_ROOT
                ? path.join(process.env.PORTABLE_ROOT, "Apps", "PowerShell", "7CP", "pwsh.exe")
                : "pwsh",
        });
    }
    // Show terminal without stealing focus
    term.show(false);
    // Send command (fire and forget!)
    term.sendText(args.command, newLine);
    // Try to get session ID from environment
    const sessionId = process.env.VSCODE_SESSION_ID;
    return {
        ok: true,
        message: `Command dispatched to interactive shell (${term.name})`,
        sessionId,
    };
}
/**
 * Read console dump records using jso-engine primitives.
 *Reads from file artifacts, not live terminal output.
 * @param args - Query parameters
 * @returns Array of console records
 */
async function readConsoleDump(args = {}) {
    // Determine dump path
    const dumpPath = args.dumpPath || getTodaysDumpPath();
    if (!fs.existsSync(dumpPath)) {
        return []; // No dump file yet
    }
    // Read JSONL file using PowerShell + jso-engine
    // This avoids reinventing JSONL parsing in TypeScript
    const psScript = `
    $ErrorActionPreference = 'Stop'

    # Import jso-engine from extension's lib directory
    $extensionRoot = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $jsoPath = Join-Path $extensionRoot "lib/powershell/jso-engine.psm1"
    if (Test-Path $jsoPath) {
      Import-Module $jsoPath -Force -DisableNameChecking
    } else {
      throw "jso-engine.psm1 not found at: $jsoPath"
    }

    # Read JSONL records
    $records = Get-Content "${dumpPath}" | ForEach-Object {
      $_ | ConvertFrom-Json
    }

    # Apply filters
    ${args.skip ? `$records = $records | Select-Object -Skip ${args.skip}` : ""}
    ${args.take
        ? `$records = $records | Select-Object -First ${args.take}`
        : "$records = $records | Select-Object -First 100"}
    ${args.type
        ? `$records = $records | Where-Object type -eq '${args.type}'`
        : ""}
    ${args.sessionId
        ? `$records = $records | Where-Object session -eq '${args.sessionId}'`
        : ""}
    ${args.seq !== undefined
        ? `$records = $records | Where-Object seq -eq ${args.seq}`
        : ""}

    # Output as JSON array
    $records | ConvertTo-Json -Depth 5 -AsArray
  `;
    try {
        const result = (0, child_process_1.execSync)(`pwsh -NoProfile -Command "${psScript.replace(/"/g, '\\"')}"`, {
            encoding: "utf8",
            maxBuffer: 10 * 1024 * 1024, // 10MB
        });
        return JSON.parse(result);
    }
    catch (error) {
        console.error("Error reading console dump:", error);
        return [];
    }
}
/**
 * Get the most recent console records.
 * Convenience wrapper around readConsoleDump.
 *
 * @param count - Number of recent records to retrieve (default: 10)
 * @returns Array of most recent console records
 */
async function getRecentConsoleRecords(count = 10) {
    const info = getDumpInfo();
    if (!info.exists) {
        return [];
    }
    // Read all records and take last N
    // (More efficient would be to read file backwards, but this is simpler)
    const allRecords = await readConsoleDump({ take: 1000 });
    return allRecords.slice(-count);
}
/**
 * Get the last command and its output from console dump.
 *
 * @returns Object with command and output records, or null if not found
 */
async function getLastCommand() {
    const records = await getRecentConsoleRecords(20);
    // Find last cmd record
    const cmdRecords = records.filter((r) => r.type === "cmd");
    if (cmdRecords.length === 0) {
        return null;
    }
    const lastCmd = cmdRecords[cmdRecords.length - 1];
    // Find corresponding output
    const outRecord = records.find((r) => r.type === "out" && r.seq === lastCmd.seq && r.session === lastCmd.session);
    if (!outRecord) {
        return null;
    }
    return { cmd: lastCmd, out: outRecord };
}
/**
 * Get commands with non-zero exit codes (errors).
 *
 * @param limit - Maximum number of error commands to return
 * @returns Array of command records that failed
 */
async function getErrorCommands(limit = 10) {
    const records = await readConsoleDump({ type: "cmd", take: 500 });
    return records.filter((r) => r.exit_code && r.exit_code !== 0).slice(-limit);
}
// ==================== HELPER: DISABLE NATIVE TOOLS ====================
/**
 * Instructions for disabling native terminal tools.
 *
 * Add this to your copilot-instructions.md or global instructions:
 */
exports.DISABLE_NATIVE_TOOLS_INSTRUCTIONS = `
## Terminal Tool Usage (CRITICAL)

**PROBLEM:** Native terminal tools (\`run_in_terminal\`, \`getTerminalOutput\`)
hang indefinitely when awaiting command output, creating timeouts and blocking.

**SOLUTION:** Use fire-and-forget dispatch + read from JSONL dumps instead.

**USE THESE TOOLS:**
- \`sendToInteractiveShell\` - Dispatch command, returns immediately (no await on output)
- \`readConsoleDump\` - Read command history from \`.copilot/dumps/YYYY-MM-DD.jsonl\`
- \`getLastCommand\` - Get most recent command + output pair
- \`getErrorCommands\` - Find commands with non-zero exit codes

**PATTERN:**
1. \`await sendToInteractiveShell({ command: "Get-Process" })\` → returns instantly
2. Wait 1-2 seconds for command to execute in terminal
3. \`await getLastCommand()\` → reads result from dump file, not terminal

**WHY IT WORKS:** Commands write to JSONL as they execute. Reading files never blocks.
`;
// ==================== EXPORTS ====================
exports.default = {
    // Core functions
    sendToInteractiveShell,
    readConsoleDump,
    getRecentConsoleRecords,
    getLastCommand,
    getErrorCommands,
    getTodaysDumpPath,
    getDumpInfo,
    // Instructions
    DISABLE_NATIVE_TOOLS_INSTRUCTIONS: exports.DISABLE_NATIVE_TOOLS_INSTRUCTIONS,
};
//# sourceMappingURL=safe-shell.js.map