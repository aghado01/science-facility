# Job Cancellation Implementation

## Signal File Mechanism

**File**: `{jobId}_cancel.signal`
**Created by**: TypeScript (cancelJob function)
**Monitored by**: PowerShell (ParallelLoop engine)
**Checked**: Before processing each result item

## Flow

```
TypeScript Extension         File System              PowerShell Module
────────────────             ───────────              ─────────────────

cancelJob(jobId)
    │
    └─> Write signal ───────> {jobId}_cancel.signal
                                       │
                                       │ (File exists)
                                       │
                              Test-JobCancellation() <─┘
                                       │
                                       ├─> Stop runspaces
                                       ├─> Collect partial results
                                       └─> Write cancelled status
```

## PowerShell Implementation

### Test-JobCancellation Helper

```powershell
function Test-JobCancellation {
    param([string]$CancelSignalPath)

    if ([string]::IsNullOrWhiteSpace($CancelSignalPath)) {
        return $false
    }

    return (Test-Path $CancelSignalPath -PathType Leaf)
}
```

### ParallelLoop Check

```powershell
foreach ($r in $runspaces) {
    # Check before processing each result
    if (Test-JobCancellation -CancelSignalPath $CancelSignalPath) {
        $cancelled = $true

        # Stop remaining runspaces
        foreach ($remaining in $runspaces) {
            if (-not $remaining.Handle.IsCompleted) {
                $remaining.Pipe.Stop()
            }
            $remaining.Pipe.Dispose()
        }
        break
    }
    # ... process result
}
```

### Wrapper Functions

All functions accept optional `-CancelSignalPath`:

- parfor
- parforeach
- parrange
- parwhile
- paruntil

## TypeScript Implementation

### cancelJob Function

```typescript
export async function cancelJob(jobId: string): Promise<boolean> {
  const job = activeJobs.get(jobId);

  if (!job || job.status !== "running") {
    return false;
  }

  // Write cancellation signal
  const signal = {
    jobId,
    cancelledAt: new Date().toISOString(),
    reason: "user_requested",
  };

  fs.writeFileSync(
    job.cancelSignalPath,
    JSON.stringify(signal, null, 2),
    "utf-8"
  );

  job.status = "cancelled";
  return true;
}
```

### checkJobStatus Enhancement

```typescript
// Check for cancellation first
if (fs.existsSync(job.cancelSignalPath)) {
  job.status = "cancelled";
  return "cancelled";
}

// Then check completion signal
if (fs.existsSync(job.signalPath)) {
  const signal = JSON.parse(fs.readFileSync(job.signalPath, "utf-8"));
  return signal.status; // 'completed', 'failed', or 'cancelled'
}
```

## Signal File Formats

### Cancellation Request (TypeScript → PowerShell)

```json
{
  "jobId": "job_123",
  "cancelledAt": "2025-11-19T10:30:00Z",
  "reason": "user_requested"
}
```

### Cancelled Status (PowerShell → TypeScript)

```json
{
  "jobId": "job_123",
  "status": "cancelled",
  "timestamp": "2025-11-19T10:31:00Z",
  "resultPath": "C:\\temp\\job_123.jsonl",
  "itemCount": 42,
  "message": "Job was cancelled during execution"
}
```

## User Experience

### Extension Command

```typescript
vscode.commands.registerCommand("vscodepilot.cancelJob", async () => {
  const jobs = parallelTools.getJobsByStatus("running");

  if (jobs.length === 0) {
    vscode.window.showWarningMessage("No running jobs");
    return;
  }

  // Show picker
  const selected = await vscode.window.showQuickPick(
    jobs.map((j) => ({ label: j.jobId, job: j }))
  );

  if (selected) {
    const cancelled = await parallelTools.cancelJob(selected.job.jobId);
    vscode.window.showInformationMessage(
      cancelled ? "✅ Job cancelled" : "❌ Could not cancel"
    );
  }
});
```

### Extension Cleanup

```typescript
export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push({
    dispose: () => {
      const count = parallelTools.cancelAllJobs();
      console.log(`Cancelled ${count} running jobs on deactivation`);
    },
  });
}
```

## Performance Impact

- **Check Frequency**: Once per result item
- **Check Cost**: ~0.1ms per file existence check (SSD)
- **Total Overhead**: ~1 second for 10,000 items
- **Early Exit**: Saves processing time on cancellation

## Benefits

1. **Graceful**: Runspaces stopped cleanly, not killed
2. **Partial Results**: Completed items saved
3. **No Orphans**: Extension deactivation cancels all
4. **User Control**: Interactive cancellation
5. **Audit Trail**: Timestamp and reason recorded
6. **Backward Compatible**: CancelSignalPath is optional

## Testing

```typescript
// Test 1: Cancel long job
const jobId = await parfor(10000, "{ Start-Sleep -Milliseconds 100; $i }");
await new Promise((r) => setTimeout(r, 1000));
const cancelled = await cancelJob(jobId);
console.assert(cancelled === true);

// Test 2: Cancel all jobs on deactivation
const job1 = await startParallelJob(op1);
const job2 = await startParallelJob(op2);
const count = cancelAllJobs();
console.assert(count === 2);
```

---

**See also**: `parallel-processing-architecture.md` for full system design
