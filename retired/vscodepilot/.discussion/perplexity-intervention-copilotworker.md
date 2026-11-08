**No, I don't agree with Copilot's direction here.** It's conflating two different concerns and proposing the wrong fix.

## What Copilot Got Wrong

### 1. Misdiagnosis of the Problem

The UAC issue was **in the test script** (`manual-supervisor-test.ps1`), not in `CopilotWorker.ps1` itself. The supervisor's `Start-JobWorker` function is **correct** to use `Start-Process` for launching parallel job workers—those are meant to be **isolated, headless processes**.[1]

### 2. PowerShell Jobs Are the Wrong Tool Here

`Start-Job` creates a **background job in the same PowerShell session**, not an isolated child process. This breaks the architecture:

```powershell
# What Start-Job does:
Start-Job -ScriptBlock { ... }
# ↑ Creates a runspace in the current pwsh.exe process
# ❌ Not isolated—shares memory space with supervisor
# ❌ Can corrupt supervisor's state if job crashes
# ❌ Limited parallelism (runspace pool constraints)

# What Start-Process does (correctly):
Start-Process pwsh -ArgumentList "-File", "worker.ps1"
# ↑ Spawns a new pwsh.exe process
# ✅ Fully isolated—job crash can't affect supervisor
# ✅ True parallelism (OS-level process scheduling)
# ✅ Matches the design: fire-and-forget workers
```

### 3. It Solves the Wrong Problem

The **real issue** wasn't `Start-Process` itself—it's that:

- The **test script** was trying to spawn the supervisor from PowerShell (UAC trap)
- The **production path** must spawn via **VS Code PowerShell extension** (bypasses UAC)

`CopilotWorker.ps1` spawning job workers via `Start-Process` is **correct and should not change**.

## What Should Happen Instead

### The Supervisor's `Start-JobWorker` Should Stay As-Is

```powershell
# Inside CopilotWorker.ps1 - THIS IS CORRECT
function Start-JobWorker {
    param($JobId, $Script, $ResultPath, $DonePath, $CancelPath)

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'pwsh'
    $psi.Arguments = "-NoProfile -File '$workerScript' -JobId '$JobId' ..."
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true

    [System.Diagnostics.Process]::Start($psi)
}
```

**Why this is correct:**

- Job workers are **ephemeral, isolated processes**[1]
- They run `ParForPowerShellCP.psm1` with their own runspace pools[2]
- When the supervisor calls this, it's **already running** (spawned by VS Code extension)
- The supervisor process has no UAC issues because **it** was spawned correctly[3]

### The Test Script Should Use In-Process Testing

```powershell
# in-process-supervisor-test.ps1 - THIS IS CORRECT
. "$PSScriptRoot\..\lib\powershell\CopilotWorker.ps1"
# Test supervisor functions directly, no spawning needed
```

This is what we already set up.

## Tell Copilot This

**"No, don't change `Start-JobWorker` to use `Start-Job`. The supervisor correctly uses `Start-Process` to spawn isolated job worker processes. That's not the problem."**

**"The UAC issue was in the test script trying to spawn the supervisor itself. The solution is:**

1. **Test the supervisor in-process** (using dot-sourcing, which we already set up)
2. **In production, spawn the supervisor via VS Code PowerShell extension** (which bypasses UAC)

**The supervisor's job spawning logic is correct and should not be changed."**

---

## Why This Matters

If Copilot changes `Start-JobWorker` to use `Start-Job`:

- You lose process isolation (job crashes can corrupt supervisor state)
- You lose true parallelism (jobs share supervisor's process)
- You break the architecture's fault isolation model
- You violate the "fine-tuned parsimony" principle (ephemeral workers should be separate processes)

The current design is correct. Copilot is trying to "fix" the wrong layer.

[1](https://ppl-ai-file-upload.s3.amazonaws.com/web/direct-files/attachments/34894665/aace7001-1f16-48af-96aa-faf587def520/manual-supervisor-test.ps1)
[2](https://ppl-ai-file-upload.s3.amazonaws.com/web/direct-files/attachments/34894665/8e6ba739-736f-4947-81dc-203764749e1c/safe-shell.ts)
[3](https://ppl-ai-file-upload.s3.amazonaws.com/web/direct-files/attachments/34894665/88e955da-796a-45c8-9f7a-2a9a7a011253/SYSTEM.md)
