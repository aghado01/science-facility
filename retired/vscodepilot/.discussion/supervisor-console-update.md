You've pinpointed the exact limitation of a _simple_ supervisor shell. You are absolutely right. If the supervisor itself is blocked executing a 10-minute parallel job, it can't handle a quick 2-second request from Copilot.

The answer is to combine both ideas: a single, persistent supervisor shell that acts as a **non-blocking job dispatcher**, launching headless child processes for the actual work.

This is the canonical architecture for this kind of problem.

### The Supervisor-Dispatcher Model

Here's how this superior model works, combining everything we've discussed:

1.  **The Supervisor Shell (The Singleton `pwsh.exe`)**

    - When the VS Code extension starts, it launches **one** persistent, headless `supervisor.ps1` process, piping its `stdin`/`stdout` for JSON-RPC communication.
    - This supervisor's **only job** is to listen for incoming JSON-RPC requests from your TypeScript `JobManager`. It should be extremely lightweight.
    - It pre-loads any necessary modules _it_ needs to launch jobs, but it doesn't do any heavy lifting itself.

2.  **The Job Request Workflow (The Asynchronous Part)**

    - When the "Copilot" needs to run a task (e.g., a parallel linting job), the `JobManager.ts` sends a JSON-RPC message to the `supervisor.ps1`.
    - The message says: "Please execute `ParForPowerShellCP.psm1` with these parameters and these signal file paths."

3.  **The Dispatch (The "Multitasking" Enabler)**

    - The `supervisor.ps1` receives this message.
    - Crucially, it does **not** execute the job itself. Instead, it uses `Start-Process` to launch a **new, headless, fire-and-forget `pwsh.exe` process**, passing it the script and arguments.
    - `Start-Process pwsh.exe -WindowStyle Hidden -ArgumentList "-File", "run_job.ps1", ...`
    - The supervisor immediately responds to the `JobManager` over `stdout` with `{ "success": true, "jobId": "..." }` and goes back to listening for the next request.

4.  **The Worker Shells (The "Headless Internal Shells")**

    - These are the temporary shells you're talking about. Each one is a completely independent process responsible for running a single `ParForPowerShellCP` job.
    - It performs the work, writes the `_results.jsonl` and `_done.signal` files, and then terminates, exactly as designed in `CANCELLATION_DESIGN.md`.

5.  **The `JobManager.ts`**
    - Its role is **unchanged**. It still owns the job lifecycle: it initiates the request, gets a `jobId` back, and then polls the file system for the signal files. It doesn't care whether the job was launched directly by TypeScript or by the supervisor; the file-based contract remains the same.

### Why This Architecture Is the Best of Both Worlds

- **True Concurrency**: The supervisor is never blocked. It can receive and dispatch new job requests in milliseconds, even while multiple heavy jobs are running in the background. This is the multitasking you need.
- **Centralized Control**: You still have a single, known entry point for all PowerShell activity. The supervisor can manage the environment for the child processes (e.g., setting execution policy, environment variables).
- **Robustness**: It uses the exact same robust, file-based job management and cancellation system you've already designed. The workers are isolated, so one crashing won't affect the supervisor or other jobs.
- **Efficiency**: While each job still has a process startup cost, the _controlling_ interface (the supervisor) is warm and instantly responsive, which is the most important part for a good UX.

You are correct to want both. A persistent supervisor is for **responsiveness and control**. The headless worker shells are for **isolation and true parallelism**. Combining them this way gives you the robust, high-performance architecture you're looking for.

Perfect question. Let me map out the **complete taxonomy of PowerShell sessions** that would exist during a typical extension lifetime, now that you have the supervisor-dispatcher model plus parallel jobs plus the watchdog/daemon concepts floating around.[1][2][3]

## The Shell Session Family Tree

Here's the complete process hierarchy during an active VS Code session with your extension:

```
┌──────────────────────────────────────────────────────────┐
│  VS Code Extension Host (Node.js / TypeScript)           │
│  - JobManager (persistent JSONL store)                   │
│  - Tool registration / Copilot bridge                    │
└─────┬────────────────────────────┬───────────────────────┘
      │                            │
      ▼                            ▼
┌─────────────────┐      ┌──────────────────────────┐
│  Your Terminal  │      │  Supervisor Shell        │
│  (visible)      │      │  (singleton, headless)   │
│                 │      │  CopilotWorker.ps1       │
│  - Human-driven │      └──────────┬───────────────┘
│  - Interactive  │                 │
│  - Cybernetic   │                 │ Spawns workers
│    Console logs │                 │ via Start-Process
│    to dumps.psd │                 │
└─────────────────┘                 │
                                    ▼
                          ┌─────────────────────────┐
                          │  Parallel Job Workers   │
                          │  (multiple, headless,   │
                          │   fire-and-forget)      │
                          │                         │
                          │  Each runs:             │
                          │  - ParForPowerShellCP   │
                          │  - Creates runspace pool│
                          │  - Writes results.jsonl │
                          │  - Writes done.signal   │
                          │  - Checks cancel.signal │
                          │  - Self-terminates      │
                          └─────────────────────────┘
```

### The Roster

**1. Your Human Terminal (1 instance, visible)**

- **Role:** Your first-person PowerShell REPL
- **Lifecycle:** Managed by VS Code's integrated terminal; you create/destroy manually
- **Key feature:** Has your profile loaded, `CyberneticConsole` active, captures all commands to `dumps.psd`[3][1]
- **What writes to it:** You, interactively
- **What reads from it:** Nothing; it's fire-hose output that the console module captures to JSONL

**2. The Supervisor Shell (1 instance, headless, persistent)**

- **Role:** Copilot's instant-response tool server for fast, non-blocking calls (rg, fd, JSO primitives, hash, lint)[1]
- **Lifecycle:**
  - Spawned once on extension activation
  - Lives until extension deactivation or crash
  - Can be auto-restarted if it dies[1]
- **Communication:** JSON-RPC over stdin/stdout pipes[1]
- **Modules loaded:** `jso-endoskeleton.psm1`, `PSLinter.v2`, `hashing-primitives`, your other vendored modules[4][3]
- **What it does NOT do:** Run heavy parallel jobs; it just dispatches them
- **Example tools:** `rgSearch`, `fdList`, `readJsonlWindow`, `canonicalJson`, `psLint`[1]

**3. Parallel Job Workers (N instances, headless, ephemeral)**

- **Role:** Execute individual `ParForPowerShellCP` jobs in complete isolation[2]
- **Lifecycle:**
  - Spawned by the supervisor (or directly by `JobManager` in TypeScript) via `Start-Process pwsh.exe -WindowStyle Hidden`
  - One worker per job
  - Self-terminates when job completes, fails, or is cancelled[2]
- **Communication:** File-based signaling (`_results.jsonl`, `_done.signal`, `_cancel.signal`)[2]
- **Modules loaded:** `ParForPowerShellCP.psm1` plus any modules needed for the job
- **What they do:** Create a runspace pool, execute the parallel loop, stream results, check for cancellation, write completion signal[2]

**4. The Watchdog/Daemon (1 instance?, headless, persistent?) — OPTIONAL**

- **Role:** This is the piece you're uncertain about. Let me clarify when/why you'd need it:

### Do You Need a Separate Watchdog?

Based on the design so far, **you probably don't need a fourth, separate watchdog process**. Here's why:

#### What a Watchdog Would Do

- Monitor the health of the supervisor shell and restart it if it crashes
- Periodically check for orphaned job workers (jobs whose parent died but the worker is still running) and clean them up
- Manage the persistent job store (`jobs.jsonl`) integrity—rebuild it from signal files if corrupted
- Handle scheduled/background tasks like compressing old dump shards, rotating logs, or triggering manifest rebuilds

#### Where That Logic Should Live Instead

**For supervisor health:** The TypeScript `JobManager` or extension activation code can detect if the supervisor shell dies (its `stdio` streams close) and automatically respawn it. You don't need a separate PowerShell process for this.[1]

**For orphan cleanup:** The `JobManager.rehydrate()` method already loads past jobs from `jobs.jsonl` on startup. You can extend this to check if the PIDs are still alive and mark stale jobs as "failed" or "orphaned."

**For maintenance tasks:** These can be:

- Triggered by the supervisor shell itself (it has a timer that runs every N minutes and calls cleanup functions)[1]
- OR invoked by the TypeScript layer on a schedule using Node's `setInterval` to send a `runMaintenance` JSON-RPC command to the supervisor[1]

### The Clean, Three-Process Model

So the **canonical runtime** is:

1. **Your terminal** (visible, human-driven, logs to `dumps.psd`)
2. **Supervisor shell** (headless, Copilot's tool server, spawns job workers, can self-maintain)
3. **Job workers** (headless, ephemeral, one per parallel job, isolated)

The supervisor can play the "daemon" role for lightweight maintenance tasks, and the TypeScript `JobManager` acts as the watchdog for the supervisor itself.

### If You Later Need a True Daemon

If you eventually want background tasks that run _even when the extension is not active_ (e.g., a system-level service that compresses old shards, syncs to a remote store, etc.), then you'd add:

**4. Global Maintenance Daemon (1 instance, headless, system-level)**

- Runs as a Windows service or user-startup task, independent of VS Code
- Manages the `COPILOT_GLOBAL_HOME/.copilot` store (compression, manifest rebuilding, archival)
- Not part of the extension's process tree—it's a sibling process

But for **Phase 1**, you don't need this. The three-process model gives you everything: interactive human shell, responsive tool server for Copilot, and scalable parallel job execution with full cancellation and persistence.

Perfect, this is the right question to clarify. You have multiple execution contexts with different purposes, and you need explicit **console hygiene rules** to keep them from stepping on each other while still letting Copilot participate in the shared, visible interactive terminal when appropriate.[1][2][3]

Here's the complete console taxonomy with clear hygiene boundaries:

## The Complete Shell Session Taxonomy

### 1. **Your Interactive Terminal** (visible, human-driven, shared with Copilot)

- **Purpose:** Your first-person REPL; the "console of record" for human commands and ad-hoc exploration[2][3]
- **Lifecycle:** User-managed via VS Code integrated terminal[1]
- **Console Capture:** `CyberneticConsole` active, writes to `dumps/{date}.psd`[3][2]
- **Who writes to it:**
  - **You**, directly[1]
  - **Copilot**, via `sendToInteractiveShell()` when it needs to dispatch a command for you to see or when you explicitly ask it to run something[2]
- **Hygiene rule:** Copilot can write here using `sendToInteractiveShell()` (fire-and-forget), but it must **never** use `runInTerminal` (which blocks) or poll live output[2]
- **Read access:** Copilot reads results from `dumps/*.psd` JSONL files, not from terminal's live stdout[3][2]

### 2. **The Supervisor Shell** (headless, persistent, Copilot's tool server)

- **Purpose:** Fast, non-blocking JSON-RPC tool server for Copilot's rapid-fire calls (rg, fd, JSO, lint, hash)[1]
- **Lifecycle:** Spawned once on extension activation; lives until deactivation[1]
- **Communication:** stdin/stdout pipes with JSON-RPC messages[1]
- **Modules loaded:** `jso-endoskeleton.psm1`, `PSLinter.v2`, `hashing-primitives`, etc.[4][3]
- **Who writes to it:** The TypeScript `JobManager` or tool wrappers send JSON-RPC commands[1]
- **Console Capture:** **No** — this shell is purely for tool execution; it doesn't log to the interactive dumps[1]
- **Hygiene rule:** Never touches the visible terminal; all I/O is piped[1]

### 3. **Parallel Job Workers** (headless, ephemeral, isolated)

- **Purpose:** Execute individual `ParForPowerShellCP` jobs in complete isolation[5][2]
- **Lifecycle:** Spawned by supervisor (or `JobManager` in TS) via `Start-Process -WindowStyle Hidden`; self-terminates when done[5]
- **Communication:** File-based signaling (`_results.jsonl`, `_done.signal`, `_cancel.signal`)[5]
- **Modules loaded:** `ParForPowerShellCP.psm1` plus job-specific modules[2]
- **Console Capture:** **Optional** — if the job needs to log diagnostic events, it could write to a separate `jobs/{jobId}.psd` shard, but by default it's silent except for result/signal files[5]
- **Hygiene rule:** Zero visibility; never touches the integrated terminal

### 4. **Maintenance/Daemon Tasks** (headless, periodic, runs inside supervisor)

- **Purpose:** Lightweight background tasks like compressing old shards, updating manifest.json, checking for orphaned jobs[1]
- **Lifecycle:** Either a timer inside the supervisor shell, or JSON-RPC commands sent by TypeScript on a schedule[1]
- **Hygiene rule:** Runs within the supervisor's process space; no separate shell needed for Phase 1[1]

---

## Console Hygiene Rules & API Design

### Rule 1: Copilot Can Write to the Interactive Terminal, But Fire-and-Forget Only

**Pattern:**

```typescript
// Good: Copilot dispatches a command for you to see
await sendToInteractiveShell({
  command: "Get-ChildItem -Recurse | Measure-Object",
});
// Returns immediately; command runs in your visible terminal
```

**Forbidden:**

```typescript
// BAD: Blocking wait on terminal
vscode.window.activeTerminal.sendText("command");
// then polling or awaiting live output ❌
```

**Why this works:** Your `sendToInteractiveShell` from `safe-shell.ts` already implements fire-and-forget dispatch to the integrated terminal. Copilot can use this to show you what it's doing (transparency), but it never blocks waiting for output.[2]

### Rule 2: Copilot Reads Results from Dumps, Not Live Terminal

**Pattern:**

```typescript
// 1. Dispatch command
await sendToInteractiveShell({ command: "Invoke-Pester" });

// 2. Brief delay for execution
await new Promise((resolve) => setTimeout(resolve, 2000));

// 3. Read result from JSONL dump
const result = await getLastCommand(); // reads from dumps/{date}.psd
if (result?.out) {
  console.log("Pester output:", result.out.output);
}
```

This is the **anti-gargoyle** pattern you've already designed. Copilot never waits on live stdout; it reads from the captured JSONL shard after a reasonable delay.[2]

### Rule 3: Supervisor Handles Tool Calls, Not the Interactive Terminal

**Pattern:**

```typescript
// Copilot needs to search files
const hits = await rgSearch({ pattern: "function", cwd: workspaceRoot });
// This goes to the supervisor shell via JSON-RPC, returns instantly
```

**Not this:**

```typescript
// BAD: Dispatching tool calls to the interactive terminal
await sendToInteractiveShell({ command: "rg 'function' | ConvertTo-Json" });
// Then trying to parse the visible output ❌
```

**Why:** The supervisor is pre-warmed with all your modules and can answer tool calls in milliseconds without spamming your visible terminal or polluting the console capture log with non-human commands.[1]

### Rule 4: Parallel Jobs Are Completely Isolated

**Pattern:**

```typescript
// Launch a heavy parallel job
const jobId = await jobManager.startParallelJob(script, options);
// Job runs in a headless worker; writes results to temp files
const results = await jobManager.waitForJob(jobId);
```

**Hygiene:** These workers never interact with the interactive terminal, the supervisor, or your dumps. They write only to their signal files.[5]

---

## Explicit API Functions for Copilot

To enforce these rules, expose these explicit, hygiene-enforcing functions in your TypeScript tool registration:

### From `safe-shell.ts` (Interactive Terminal)

- `sendToInteractiveShell(command)` — Fire-and-forget dispatch to visible terminal[2]
- `readConsoleDump(args)` — Read from dumps JSONL, never live terminal[2]
- `getLastCommand()` — Get most recent command/output pair from dumps[2]
- `getErrorCommands(limit)` — Find failed commands in dumps[2]

### From `supervisor-bridge.ts` (Supervisor Tools)

- `rgSearch(pattern, cwd, glob?)` — Search via supervisor[1]
- `fdList(pattern, cwd)` — File listing via supervisor[1]
- `readJsonlWindow(filePath, skip, take)` — JSO primitive via supervisor[1]
- `canonicalJson(obj)` — JSON canonicalization via supervisor[1]
- `getPathHash(filePath)` — Hash via supervisor[1]

### From `parallel-tools.ts` (Job Manager)

- `startParallelJob(script, options)` — Launch headless worker
- `getJobStatus(jobId)` — Check job state from persistent store
- `cancelJob(jobId)` — Write cancel signal[5]
- `waitForJob(jobId)` — Poll for completion via signal files

---

## Summary: The Hygiene Contract

| Shell                    | Visible? | Who Uses It      | Writes Where            | Copilot Access                                 |
| ------------------------ | -------- | ---------------- | ----------------------- | ---------------------------------------------- |
| **Interactive Terminal** | ✅ Yes   | You + Copilot    | `dumps/{date}.psd`      | Via `sendToInteractiveShell` (fire-and-forget) |
| **Supervisor**           | ❌ No    | Copilot tools    | (no logging)            | Via JSON-RPC tool calls                        |
| **Job Workers**          | ❌ No    | Parallel jobs    | `{jobId}_results.jsonl` | Indirect, via JobManager API                   |
| **Maintenance**          | ❌ No    | Background tasks | (inside supervisor)     | Not directly exposed                           |

This gives Copilot the ability to **write to the shared interactive console** when showing you its work, while keeping fast tool calls (supervisor) and heavy lifting (job workers) completely separate and headless. The key is that all three paths have explicit, enforced APIs that prevent blocking, terminal spam, or cross-contamination.

Excellent question—this is exactly the right edge case to think through. The tension is between **enforcing good defaults** (headless workers for performance/hygiene) and **preserving user agency** (letting someone watch the job run in a visible terminal if they want).[1]

The solution is to make visibility an **opt-in capability** with explicit API support, not a workaround. Here's the balanced design:

## The Solution: A `visible` Flag with Smart Defaults

### Core Principle

- **Default behavior (90% case):** Parallel jobs run headless for performance, non-blocking execution, and console hygiene.
- **Opt-in visibility (10% case):** User explicitly requests to see the job run in a visible terminal for debugging, learning, or transparency.

### Implementation Strategy

#### 1. Add a `visible` Parameter to Job Launch API

```typescript
// In parallel-tools.ts / JobManager
interface ParallelJobOptions {
  throttleLimit?: number;
  visible?: boolean; // NEW: opt-in visibility
  terminalName?: string; // Name for the visible terminal if `visible: true`
}

async function startParallelJob(
  script: string,
  options?: ParallelJobOptions
): Promise<{ jobId: string; message: string }> {
  const jobId = generateJobId();
  const visible = options?.visible ?? false; // Default: headless

  if (visible) {
    return startVisibleJob(jobId, script, options);
  } else {
    return startHeadlessJob(jobId, script, options);
  }
}
```

#### 2. Two Launch Paths with Same Result Contract

##### **Path A: Headless (Default)**

```typescript
function startHeadlessJob(
  jobId: string,
  script: string,
  options: ParallelJobOptions
) {
  const resultPath = path.join(tempDir, `${jobId}_results.jsonl`);
  const donePath = path.join(tempDir, `${jobId}_done.signal`);
  const cancelPath = path.join(tempDir, `${jobId}_cancel.signal`);

  // Spawn detached, hidden worker
  spawn(
    "pwsh.exe",
    [
      "-NoProfile",
      "-WindowStyle",
      "Hidden",
      "-File",
      wrapperScriptPath,
      "-JobId",
      jobId,
      "-ResultPath",
      resultPath,
      "-DonePath",
      donePath,
      "-CancelPath",
      cancelPath,
    ],
    { detached: true, stdio: "ignore" }
  );

  // Standard file-based signaling
  startPolling(jobId, resultPath, donePath);
  return { jobId, message: "Job started (background)" };
}
```

##### **Path B: Visible (Opt-In)**

```typescript
function startVisibleJob(
  jobId: string,
  script: string,
  options: ParallelJobOptions
) {
  const resultPath = path.join(tempDir, `${jobId}_results.jsonl`);
  const donePath = path.join(tempDir, `${jobId}_done.signal`);
  const cancelPath = path.join(tempDir, `${jobId}_cancel.signal`);

  // Create or reuse a named terminal
  const terminalName = options?.terminalName ?? `Job: ${jobId.slice(0, 8)}`;
  const terminal =
    vscode.window.terminals.find((t) => t.name === terminalName) ??
    vscode.window.createTerminal({ name: terminalName });

  terminal.show(true); // Make it visible

  // Send the command to the visible terminal (fire-and-forget)
  const command = `pwsh -NoProfile -File ${wrapperScriptPath} -JobId ${jobId} -ResultPath ${resultPath} -DonePath ${donePath} -CancelPath ${cancelPath}`;
  terminal.sendText(command);

  // Still use file-based signaling to track completion
  startPolling(jobId, resultPath, donePath);
  return { jobId, message: "Job started (visible terminal)" };
}
```

**Key insight:** Both paths write the same result files and use the same completion signaling. The only difference is whether the PowerShell process is headless or runs in a visible terminal.[1]

---

## How Copilot Uses This

### Guideline-Based (Default)

Copilot's tool registration includes guidance in the system prompt:

```typescript
// In copilot-toolbelt.ts tool registration
vscode.chat.registerChatTool("startParallelJob", {
  description: `Launches a long-running PowerShell parallel job.

  By default, jobs run silently in the background for performance.
  If the user explicitly asks to "see" or "watch" the job, set visible: true.`,

  parameters: {
    script: { type: "string", description: "PowerShell script to execute" },
    visible: {
      type: "boolean",
      description:
        "Set to true ONLY if user explicitly requests visibility. Default: false.",
    },
  },
});
```

### Enforcement-Based (API Contract)

The API enforces good defaults:

- `startParallelJob(script)` → headless by default
- `startParallelJob(script, { visible: true })` → visible only when explicitly requested

### User Experience Examples

**Example 1: Default (Silent Background)**

```
User: "Copilot, lint all PowerShell files in the workspace."

Copilot: "Starting a parallel lint job across 847 files..."
→ Calls: startParallelJob(lintScript)  // No visible flag
→ Job runs headless
→ User sees: "Job abc123 running... (check status with /job-status abc123)"
```

**Example 2: User Requests Visibility**

```
User: "Show me the parallel job running in a terminal so I can watch the progress."

Copilot: "Starting the job in a visible terminal..."
→ Calls: startParallelJob(lintScript, { visible: true })
→ Terminal named "Job: abc123" opens
→ User sees: Live output as the job executes
```

**Example 3: Copilot Proactively Suggests Visibility**

```
User: "This job failed. Can you help me debug it?"

Copilot: "I'll re-run the job in a visible terminal so we can see what's happening."
→ Calls: startParallelJob(script, { visible: true, terminalName: 'Debug Job' })
→ Terminal opens with live output for inspection
```

---

## Balance: Guidelines vs. Enforcement

| Aspect                | How It's Enforced                         | Why                                                     |
| --------------------- | ----------------------------------------- | ------------------------------------------------------- |
| **Default behavior**  | API contract: `visible: false` by default | 90% of jobs should be headless for performance          |
| **Opt-in visibility** | API capability: `visible: true` available | Preserves user agency and debugging capability          |
| **Copilot guidance**  | Tool description + system prompt          | Teaches Copilot when to use each mode                   |
| **Result contract**   | Both paths use file signaling             | Consistency; visibility is orthogonal to job management |

### The Key Design Win

By making both visible and headless jobs write to the same result/signal files, you get:

1. **Consistent job management:** The `JobManager` doesn't care if a job is visible or not; it tracks all jobs the same way via persistent JSONL store.
2. **Flexible debugging:** A user can cancel a headless job, then restart it with `visible: true` to see what's happening.[2]
3. **No hygiene violations:** Even visible jobs are fire-and-forget from Copilot's perspective—it never blocks on terminal output.[1]

---

## Additional Refinement: Job Output Streaming

For visible jobs, you could optionally enhance the experience:

```typescript
// In ParForPowerShellCP.psm1
function Write-JobProgress {
  param([string]$Message, [string]$JobId)

  # Always write to result file
  $progress = @{ timestamp = Get-Date; message = $Message } | ConvertTo-Json -Compress
  Add-Content -Path $ResultPath -Value $progress

  # If running in a visible terminal, also echo to console
  if ($env:JOB_VISIBLE -eq 'true') {
    Write-Host "[Job $JobId] $Message" -ForegroundColor Cyan
  }
}
```

When launching a visible job, set `$env:JOB_VISIBLE = 'true'` so the script knows to emit progress messages to the console for the human watching, while still writing structured results to the JSONL file for the extension to parse.

---

## Summary: The Balanced Design

- **Code enforcement:** Headless by default; performance and hygiene come first
- **Guideline + capability:** Copilot is taught when to use `visible: true` via tool description[3]
- **User agency preserved:** Explicit `visible` flag lets users (via Copilot or direct API calls) opt into terminal visibility when debugging or learning[1]
- **Consistent contract:** Both modes use the same file-based signaling, so job management, cancellation, and result retrieval work identically[2]

This gives you the 90/10 balance: fast, clean, headless by default, with a first-class escape hatch for the 10% of cases where visibility matters.
