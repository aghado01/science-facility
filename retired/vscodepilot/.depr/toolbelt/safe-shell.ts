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

import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

// ==================== INTERFACES ====================

export interface ShellCommandArgs {
  /** Command string to execute in the interactive shell */
  command: string;
  /** Whether to append newline (default: true) */
  newLine?: boolean;
  /** Optional: specific terminal name to target */
  terminalName?: string;
}

export interface ShellCommandResult {
  /** Success flag */
  ok: boolean;
  /** Human-readable message */
  message?: string;
  /** Optional: session ID if console capture is active */
  sessionId?: string;
}

export interface ConsoleReadArgs {
  /** Path to console dump JSONL file */
  dumpPath?: string;
  /** Number of records to skip from start (pagination) */
  skip?: number;
  /** Number of records to return (default: 100) */
  take?: number;
  /** Filter by record type: 'cmd' or 'out' */
  type?: "cmd" | "out";
  /** Filter by session ID */
  sessionId?: string;
  /** Filter by sequence number */
  seq?: number;
}

export interface ConsoleRecord {
  /** Record type: 'cmd' or 'out' */
  type: "cmd" | "out";
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Session ID (8-char hex) */
  session: string;
  /** Sequence number within session */
  seq: number;
  /** Content hash (string) */
  cmd_hash?: string;
  /** Output hash (for 'out' records) */
  out_hash?: string;
  /** Current working directory (for 'cmd' records) */
  cwd?: string;
  /** Command string (for 'cmd' records) */
  command?: string;
  /** Exit code (for 'cmd' records) */
  exit_code?: number;
  /** Duration in milliseconds (for 'cmd' records) */
  duration_ms?: number;
  /** Output text (for 'out' records) */
  output?: string;
  /** Whether output was compressed (for 'out' records) */
  compressed?: boolean;
}

export interface ConsoleDumpInfo {
  /** Path to today's dump file */
  dumpPath: string;
  /** Whether dump file exists */
  exists: boolean;
  /** File size in bytes (if exists) */
  size?: number;
  /** Date of dump (YYYY-MM-DD) */
  date: string;
}

// ==================== CORE FUNCTIONS ====================

/**
 * Get path to today's console dump file.
 * Uses COPILOT_GLOBAL_HOME env var or falls back to workspace .copilot
 */
export function getTodaysDumpPath(): string {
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

  throw new Error(
    "Cannot determine console dump path: COPILOT_GLOBAL_HOME not set and no workspace open"
  );
}

/**
 * Get info about today's console dump file.
 */
export function getDumpInfo(): ConsoleDumpInfo {
  const dumpPath = getTodaysDumpPath();
  const date = new Date().toISOString().split("T")[0];

  const exists = fs.existsSync(dumpPath);
  const size = exists ? fs.statSync(dumpPath).size : undefined;

  return { dumpPath, exists, size, date };
}

/**
 * Send a command to the interactive PowerShell terminal.
 *
 * GARGOYLE-RESISTANT: Returns immediately without waiting for output.
 * Use readConsoleDump() to retrieve results from JSONL after execution.
 *
 * @param args - Command and options
 * @returns Promise with acknowledgment (not output!)
 */
export async function sendToInteractiveShell(
  args: ShellCommandArgs
): Promise<ShellCommandResult> {
  const newLine = args.newLine ?? true;
  const targetName = args.terminalName || "Copilot";

  // Find or create the Copilot PowerShell terminal
  let term = vscode.window.terminals.find(
    (t) =>
      t.name.includes(targetName) ||
      t.name.includes("PowerShell (CP)") ||
      t.name.includes("Powershell (Copilot)")
  );

  if (!term) {
    // Create a new terminal with the Copilot profile
    term = vscode.window.createTerminal({
      name: "Copilot PS",
      shellPath: process.env.PORTABLE_ROOT
        ? path.join(
            process.env.PORTABLE_ROOT,
            "Apps",
            "PowerShell",
            "7CP",
            "pwsh.exe"
          )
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
 *
 * GARGOYLE-RESISTANT: Reads from file artifacts, not live terminal output.
 *
 * @param args - Query parameters
 * @returns Array of console records
 */
export async function readConsoleDump(
  args: ConsoleReadArgs = {}
): Promise<ConsoleRecord[]> {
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
    ${
      args.take
        ? `$records = $records | Select-Object -First ${args.take}`
        : "$records = $records | Select-Object -First 100"
    }
    ${
      args.type
        ? `$records = $records | Where-Object type -eq '${args.type}'`
        : ""
    }
    ${
      args.sessionId
        ? `$records = $records | Where-Object session -eq '${args.sessionId}'`
        : ""
    }
    ${
      args.seq !== undefined
        ? `$records = $records | Where-Object seq -eq ${args.seq}`
        : ""
    }

    # Output as JSON array
    $records | ConvertTo-Json -Depth 5 -AsArray
  `;

  try {
    const result = execSync(
      `pwsh -NoProfile -Command "${psScript.replace(/"/g, '\\"')}"`,
      {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024, // 10MB
      }
    );

    return JSON.parse(result) as ConsoleRecord[];
  } catch (error) {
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
export async function getRecentConsoleRecords(
  count: number = 10
): Promise<ConsoleRecord[]> {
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
export async function getLastCommand(): Promise<{
  cmd: ConsoleRecord;
  out: ConsoleRecord;
} | null> {
  const records = await getRecentConsoleRecords(20);

  // Find last cmd record
  const cmdRecords = records.filter((r) => r.type === "cmd");
  if (cmdRecords.length === 0) {
    return null;
  }

  const lastCmd = cmdRecords[cmdRecords.length - 1];

  // Find corresponding output
  const outRecord = records.find(
    (r) =>
      r.type === "out" && r.seq === lastCmd.seq && r.session === lastCmd.session
  );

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
export async function getErrorCommands(
  limit: number = 10
): Promise<ConsoleRecord[]> {
  const records = await readConsoleDump({ type: "cmd", take: 500 });
  return records.filter((r) => r.exit_code && r.exit_code !== 0).slice(-limit);
}

// ==================== HELPER: DISABLE NATIVE TOOLS ====================

/**
 * Instructions for disabling native terminal tools.
 *
 * Add this to your copilot-instructions.md or global instructions:
 */
export const DISABLE_NATIVE_TOOLS_INSTRUCTIONS = `
## Terminal Tool Usage (CRITICAL)

**DISABLED TOOLS - DO NOT USE:**
- \`run_in_terminal\` / \`runInTerminal\`
- \`getTerminalOutput\`
- \`terminalLastCommand\`
- Any native VS Code terminal reading tools

**USE INSTEAD:**
- \`sendToInteractiveShell\` - Send command, returns immediately (no waiting!)
- \`readConsoleDump\` - Read results from \`.copilot/dumps/YYYY-MM-DD.jsonl\`
- \`getLastCommand\` - Get most recent command and output
- \`getErrorCommands\` - Find commands with non-zero exit codes

**PATTERN:**
1. Send command: \`await sendToInteractiveShell({ command: "Get-Process" })\`
2. Wait briefly (1-2 seconds) for command to complete
3. Read results: \`await getLastCommand()\` or \`readConsoleDump()\`

**WHY:** Native terminal tools create gargoyle loops (blocking, waiting on output).
Console capture writes to JSONL files - read those instead!
`;

// ==================== EXPORTS ====================

export default {
  // Core functions
  sendToInteractiveShell,
  readConsoleDump,
  getRecentConsoleRecords,
  getLastCommand,
  getErrorCommands,
  getTodaysDumpPath,
  getDumpInfo,

  // Instructions
  DISABLE_NATIVE_TOOLS_INSTRUCTIONS,
};
