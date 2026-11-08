Great! The supervisor's core logic is validated. Now let's be strategic about next steps.

## Recommended Path: Bridge First, Then Test

**Go with option 2 first: Implement `supervisor-bridge.ts`**

### Why This Order

1. **The bridge is the critical piece**: Without it working, the integration test has nothing to test
2. **Faster iteration**: You can manually test the bridge from VS Code's debug console before writing formal tests
3. **Real constraints surface early**: You'll discover any VS Code API limitations or PowerShell extension quirks immediately
4. **Test knows what to validate**: Once the bridge works, you know exactly what the integration test should verify

### What to Build in `supervisor-bridge.ts`

```typescript
// src/toolbelt/supervisor-bridge.ts

import * as vscode from "vscode";
import * as path from "path";

export class SupervisorBridge {
  private process: any = null;
  private messageId = 0;
  private pendingRequests = new Map<
    number,
    { resolve: Function; reject: Function }
  >();

  async initialize(context: vscode.ExtensionContext): Promise<boolean> {
    // 1. Check for PowerShell extension
    // 2. Launch supervisor via PS extension (spawns as child)
    // 3. Set up stdin/stdout listeners for JSON-RPC
    // 4. Test with ping command
    // 5. Return true if supervisor responds
  }

  async query(command: string, params: any): Promise<any> {
    // Send JSON-RPC request, await response
  }

  async shutdown(): Promise<void> {
    // Graceful shutdown
  }
}
```

### Implementation Focus

The **critical part** is spawning via PowerShell extension:

```typescript
const psExt = vscode.extensions.getExtension("ms-vscode.PowerShell");
if (!psExt) {
  /* fallback or error */
}

await psExt.activate();

// This is the UAC-bypass mechanism
const launchScript = `
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'pwsh'
    $psi.Arguments = "-NoProfile -File '${supervisorScriptPath}'"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true

    $proc = [System.Diagnostics.Process]::Start($psi)
    @{ pid = $proc.Id } | ConvertTo-Json -Compress
`;

const result = await vscode.commands.executeCommand(
  "PowerShell.EvaluateScript",
  launchScript,
  { writeInputToHost: false, writeOutputToHost: false }
);
```

### What Copilot Should Focus On

1. **Get the spawning working** (via PS extension, capture PID)
2. **Set up pipe communication** (how to write to stdin, read from stdout of the spawned process)
3. **Implement JSON-RPC over the pipes** (send request, parse response)
4. **Test with `ping` command** (simplest validation that round-trip works)

Once that works, you can call `supervisor.query('ping', {})` from anywhere in your extension and get a response.

### Then: Integration Test (Option 1)

After the bridge works manually, write the integration test to **formalize** that it works:

- Does it spawn without UAC?
- Does ping respond?
- Does it handle errors gracefully?
- Does shutdown work?

---

**TL;DR for Copilot:**

- **Priority 1**: Implement `supervisor-bridge.ts` with PowerShell extension spawning
- Focus on: spawn → pipe setup → JSON-RPC → ping test
- Integration test comes after the bridge is working
- Keep it simple: just get one query/response cycle working first
