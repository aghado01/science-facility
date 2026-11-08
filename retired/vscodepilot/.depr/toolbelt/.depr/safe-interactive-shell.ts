// safe-interactive-shell.ts
// Gargoyle-resistant terminal command dispatcher
// NEVER waits for output - use .copilot/dumps/YYYY-MM-DD.jsonl for results
import * as vscode from "vscode";

export interface ShellCommandArgs {
  command: string;         // e.g. "ls" or "Invoke-Build"
  newLine?: boolean;       // default true (press Enter after command)
  focus?: boolean;         // default false (don't steal focus)
}

export interface ShellCommandResult {
  ok: boolean;
  message: string;
  terminalName?: string;
  dumpLocation?: string;   // Where to find the output later
}

/**
 * Send a command to the existing Copilot PowerShell terminal.
 *
 * GARGOYLE-RESISTANT DESIGN:
 * - Does NOT wait for output
 * - Does NOT capture terminal streams
 * - Does NOT block on terminal state
 * - Returns immediately after sending command
 *
 * To see command results:
 * - Read .copilot/dumps/YYYY-MM-DD.jsonl
 * - Use Get-CaptureStatus in the terminal
 * - Query JSONL with ConvertFrom-Json
 *
 * @param args - Command and optional newLine/focus flags
 * @returns Promise resolving immediately with dispatch status
 */
export async function sendToInteractiveShell(
  args: ShellCommandArgs
): Promise<ShellCommandResult> {
  const { command, newLine = true, focus = false } = args;

  // Find existing Copilot terminal
  let term = vscode.window.terminals.find(t =>
    t.name.includes("Copilot") || t.name.includes("PowerShell (Copilot)")
  );

  if (!term) {
    // Create new terminal if none exists
    term = vscode.window.createTerminal({
      name: "PowerShell (Copilot)",
      // Terminal will use profile from settings.json
    });
  }

  // Show terminal without stealing focus (unless explicitly requested)
  term.show(!focus);

  // Send command (fire and forget)
  term.sendText(command, newLine);

  // Construct dump file path hint
  const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
  const dumpHint = `.copilot/dumps/${today}.jsonl`;

  return {
    ok: true,
    message: `Command dispatched to ${term.name}. Check ${dumpHint} for results.`,
    terminalName: term.name,
    dumpLocation: dumpHint
  };
}

/**
 * Helper: Send multiple commands in sequence
 * Still gargoyle-resistant - doesn't wait between commands
 */
export async function sendCommandBatch(
  commands: string[]
): Promise<ShellCommandResult> {
  const results = [];

  for (const cmd of commands) {
    const result = await sendToInteractiveShell({ command: cmd });
    results.push(result);
  }

  return {
    ok: true,
    message: `Dispatched ${commands.length} commands. Check dump files for results.`,
    dumpLocation: results[0]?.dumpLocation
  };
}
