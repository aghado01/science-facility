Right. Copilot is stuck trying to fix the broken `Start-Process` pattern when the entire approach needs to change. Here's the pivot instruction:

---

## Instruction for Copilot

**Stop trying to spawn the supervisor from PowerShell test scripts. That path hits UAC and will fail on many systems.**

**New approach:**

1. **The supervisor must be spawned via the VS Code PowerShell extension**, not from a standalone PowerShell script
2. **The test should validate supervisor functionality**, not the launch mechanism
3. **For manual testing, use in-process execution** (dot-source the supervisor script) instead of spawning a child process

### Concrete next steps:

**Option A: Convert to in-process test (fastest)**

Rewrite `manual-supervisor-test.ps1` to:

```powershell
# Source supervisor directly (no process spawn)
. "$PSScriptRoot\..\lib\powershell\CopilotWorker.ps1"

# Initialize supervisor state
Initialize-Supervisor -ExtensionPath $extensionPath -WorkspacePath $workspacePath

# Test supervisor functions directly
$result = Invoke-SupervisorQuery -JsonRequest '{"command":"getSessionStats","params":{}}'
Write-Host "Result: $result"
```

**Option B: Create TypeScript test harness (production path)**

Create `test/supervisor-launch.test.ts` that:

1. Uses VS Code's PowerShell extension API to spawn supervisor
2. Uses `vscode.commands.executeCommand('PowerShell.EvaluateScript', ...)` to launch via the extension
3. Tests JSON-RPC communication over pipes

**The key insight:** Direct process spawning from PowerShell scripts is unreliable on Windows. The production launch mechanism (TypeScript → PowerShell extension → supervisor) is the only path that bypasses UAC consistently.

### What NOT to do:

- ❌ Keep trying `Start-Process` variations
- ❌ Add `-Verb RunAs` (requires elevation)
- ❌ Try to "fix" the UAC problem with registry hacks or policy changes

### What TO do:

- ✅ Test supervisor logic in-process for now
- ✅ Build the real TypeScript launch mechanism next
- ✅ Accept that manual PowerShell scripts can't reliably spawn child processes on locked-down systems

**The manual test script is a temporary diagnostic tool. The real supervisor launch happens from TypeScript via the PowerShell extension. Focus there.**

---

Give Copilot that block verbatim. It reframes the problem from "fix this spawn error" to "use the right launch mechanism for the context."
