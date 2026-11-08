You’re right to separate those: the problem is the **native Copilot terminal tools and their await pattern**, not “PowerShell” or “interactive shell” itself.[1][2]
You can absolutely disable `run_in_terminal` / friends and then expose your own “use the current shell” tool that just sends commands into the existing VS Code PowerShell terminal and relies on your console capture to read results later.[3][2]

### What to disable vs what to add

- Disable the built‑in Copilot tools that drive the VS Code terminal directly (`runInTerminal`, `getTerminalOutput`, `terminalLastCommand`, etc.) so the model cannot fall back to the buggy native console pipeline.[3][1]
- Keep the PowerShell terminal itself and your CyberneticConsole wiring as the **human + system shell of record**, capturing into `.copilot/dumps/YYYY-MM-DD.console.psd`.[2][3]
- Add a **single, simple tool** that does only this: send a command string to the active “Copilot” terminal and return an immediate ACK; no waiting for output, no reading from the terminal.[1][3]

Then, when Copilot needs to run something interactively, it calls your tool, and if it later needs the results, it uses your JSO/JSONL tools to read the console dump file instead of pulling from the terminal.[4][5][3]

### Shape of the custom interactive‑shell tool

Assuming you have a dedicated Copilot terminal (e.g. “PowerShell (CP)”) already defined in `settings.json`, the extension‑side tool can look like this:[6][2]

```ts
// interactive-shell-tool.ts
import * as vscode from "vscode";

export interface ShellCommandArgs {
  command: string;         // e.g. "ls" or "Invoke-Build"
  newLine?: boolean;       // default true
}

/**
 * Send a command to the existing Copilot PowerShell terminal.
 * Does NOT wait for output; relies on console capture + .copilot/dumps for logs.
 */
export async function sendToInteractiveShell(
  args: ShellCommandArgs
): Promise<{ ok: boolean; message?: string }> {
  const newLine = args.newLine ?? true;
  let term = vscode.window.terminals.find(t =>
    t.name.includes("Copilot") || t.name.includes("PowerShell (CP)")
  );

  if (!term) {
    term = vscode.window.createTerminal("Copilot PS");
  }

  term.show(false); // don't steal focus if already visible
  term.sendText(args.command, newLine);

  return { ok: true, message: "Command dispatched to interactive shell." };
}
```

This tool:

- Uses the **current VS Code PowerShell session** (or creates one) instead of spawning a separate `pwsh` per call.[2][6]
- Never tries to read from the terminal; it simply sends text and returns, which keeps you compliant with your anti‑gargoyle rule (“do not block waiting for terminal output”).[3][1]
- Works hand‑in‑hand with your console capture system, since CyberneticConsole already logs everything the shell prints into `.copilot/dumps/*.console.psd`.[2][3]

### Pair it with a “read from dump” tool

To close the loop, Copilot also needs a way to inspect results **without** terminal APIs: use your JSO belt to read today’s console dump.[5][4][3]

Example tool surface (on the TypeScript side, reusing `readJsonlWindow` or a similar helper):

```ts
export interface ConsoleReadArgs {
  dumpPath: string;   // e.g. "<COPILOT_GLOBAL_HOME>/.copilot/dumps/2025-11-16.console.psd.jsonl"
  skip?: number;
  take?: number;
}

/** Read a window of console entries from the capture dump. */
export async function readConsoleDump(
  args: ConsoleReadArgs
): Promise<any[]> {
  return readJsonlWindow<any>({
    filePath: args.dumpPath,
    skip: args.skip ?? 0,
    take: args.take ?? 100,
  });
}
```

This matches your existing `console-protocols.md` guidance (“Always read today’s console dump first…”).[4][3]

### How to describe this to Copilot

In your behavior/global instructions for this environment, you can be very explicit:[7][1][3]

- “Built‑in tools like `run_in_terminal` and `getTerminalOutput` are disabled; do not use them.”[7][1]
- “To execute a command in the interactive PowerShell terminal, call the `sendToInteractiveShell` tool; do not wait for its output.”[1][3]
- “When you need the result of a command, read from the console dump (`.copilot/dumps/YYYY-MM-DD.console.psd`) using the `readConsoleDump` / JSONL tools instead of reading the live terminal.”[5][4][3]

That way, Copilot still operates in “your” shell and respects your console capture architecture, but all the fragile, native `run_in_console` behavior is cut out and replaced with a predictable tool pair: *send to shell* + *read from dump*.[4][3][1][2]
