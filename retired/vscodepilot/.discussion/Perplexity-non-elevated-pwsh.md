That's a UAC elevation error. `Start-Process` by default tries to launch processes with elevated privileges on Windows when certain conditions are met, but you don't need or want elevation for the supervisor—it should run as a normal user process.[1]

### The Fix: Explicit Non-Elevation

```powershell
# In your supervisor launch script
$supervisorProcess = Start-Process pwsh -ArgumentList @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', $supervisorScriptPath
) -NoNewWindow -PassThru -WindowStyle Hidden
# Add this critical parameter:
-Verb 'RunAs'  # ❌ This CAUSES elevation requirement

# Correct version - remove -Verb entirely:
$supervisorProcess = Start-Process pwsh -ArgumentList @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', $supervisorScriptPath
) -NoNewWindow -PassThru -WindowStyle Hidden
```

### Better: Use `System.Diagnostics.Process` Directly

`Start-Process` has quirks around elevation. For a daemon you fully control, use the .NET API directly:

```powershell
# More reliable for background processes
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = 'pwsh'
$psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$supervisorScriptPath`""
$psi.UseShellExecute = $false  # Critical: prevents elevation prompts
$psi.CreateNoWindow = $true
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.WorkingDirectory = $workingDir

$supervisorProcess = New-Object System.Diagnostics.Process
$supervisorProcess.StartInfo = $psi
$supervisorProcess.Start() | Out-Null

# Capture pipes for JSON-RPC
$global:SupervisorStdin = $supervisorProcess.StandardInput
$global:SupervisorStdout = $supervisorProcess.StandardOutput
```

### Why This Works

- `UseShellExecute = $false` → Launches directly without invoking the shell, which bypasses UAC elevation logic
- `CreateNoWindow = $true` → Headless, like you need for the supervisor
- Pipe redirection → Gives you stdin/stdout for JSON-RPC communication[1]

### Quick Test

Replace your current `Start-Process` call with this and rerun:

```powershell
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = 'pwsh'
$psi.Arguments = '-NoProfile -Command "Write-Host ''Supervisor alive''; Start-Sleep 60"'
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true

$proc = [System.Diagnostics.Process]::Start($psi)
Write-Host "✓ Supervisor started (PID: $($proc.Id))"
```

If that works without elevation errors, wire it into your full supervisor launch logic. The key is `UseShellExecute = $false`—that's what prevents the UAC prompt.

[1](https://ppl-ai-file-upload.s3.amazonaws.com/web/direct-files/attachments/34894665/ea2313d2-fb0f-4a71-987e-d819360d4ce6/early-design-with-dedicated-shell.md)
