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
/**
 * Get path to today's console dump file.
 * Uses COPILOT_GLOBAL_HOME env var or falls back to workspace .copilot
 */
export declare function getTodaysDumpPath(): string;
/**
 * Get info about today's console dump file.
 */
export declare function getDumpInfo(): ConsoleDumpInfo;
/**
 * Send a command to the interactive PowerShell terminal.
 * Returns immediately without waiting for output.
 * Use readConsoleDump() to retrieve results from JSONL after execution.
 *
 * @param args - Command and options
 * @returns Promise with acknowledgment (not output!)
 */
export declare function sendToInteractiveShell(args: ShellCommandArgs): Promise<ShellCommandResult>;
/**
 * Read console dump records using jso-engine primitives.
 *Reads from file artifacts, not live terminal output.
 * @param args - Query parameters
 * @returns Array of console records
 */
export declare function readConsoleDump(args?: ConsoleReadArgs): Promise<ConsoleRecord[]>;
/**
 * Get the most recent console records.
 * Convenience wrapper around readConsoleDump.
 *
 * @param count - Number of recent records to retrieve (default: 10)
 * @returns Array of most recent console records
 */
export declare function getRecentConsoleRecords(count?: number): Promise<ConsoleRecord[]>;
/**
 * Get the last command and its output from console dump.
 *
 * @returns Object with command and output records, or null if not found
 */
export declare function getLastCommand(): Promise<{
    cmd: ConsoleRecord;
    out: ConsoleRecord;
} | null>;
/**
 * Get commands with non-zero exit codes (errors).
 *
 * @param limit - Maximum number of error commands to return
 * @returns Array of command records that failed
 */
export declare function getErrorCommands(limit?: number): Promise<ConsoleRecord[]>;
/**
 * Instructions for disabling native terminal tools.
 *
 * Add this to your copilot-instructions.md or global instructions:
 */
export declare const DISABLE_NATIVE_TOOLS_INSTRUCTIONS = "\n## Terminal Tool Usage (CRITICAL)\n\n**PROBLEM:** Native terminal tools (`run_in_terminal`, `getTerminalOutput`)\nhang indefinitely when awaiting command output, creating timeouts and blocking.\n\n**SOLUTION:** Use fire-and-forget dispatch + read from JSONL dumps instead.\n\n**USE THESE TOOLS:**\n- `sendToInteractiveShell` - Dispatch command, returns immediately (no await on output)\n- `readConsoleDump` - Read command history from `.copilot/dumps/YYYY-MM-DD.jsonl`\n- `getLastCommand` - Get most recent command + output pair\n- `getErrorCommands` - Find commands with non-zero exit codes\n\n**PATTERN:**\n1. `await sendToInteractiveShell({ command: \"Get-Process\" })` \u2192 returns instantly\n2. Wait 1-2 seconds for command to execute in terminal\n3. `await getLastCommand()` \u2192 reads result from dump file, not terminal\n\n**WHY IT WORKS:** Commands write to JSONL as they execute. Reading files never blocks.\n";
declare const _default: {
    sendToInteractiveShell: typeof sendToInteractiveShell;
    readConsoleDump: typeof readConsoleDump;
    getRecentConsoleRecords: typeof getRecentConsoleRecords;
    getLastCommand: typeof getLastCommand;
    getErrorCommands: typeof getErrorCommands;
    getTodaysDumpPath: typeof getTodaysDumpPath;
    getDumpInfo: typeof getDumpInfo;
    DISABLE_NATIVE_TOOLS_INSTRUCTIONS: string;
};
export default _default;
//# sourceMappingURL=safe-shell.d.ts.map