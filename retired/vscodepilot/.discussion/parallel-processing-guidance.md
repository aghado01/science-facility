# Parallel Processing Tools - Copilot Guidance

## When to Use

Use parallel processing tools when you need to:

- Process large collections of items independently (files, API calls, data transformations)
- Perform I/O-bound operations that benefit from concurrency
- Reduce execution time for batch operations with 50+ items
- Cancel long-running operations gracefully

## Available Tools

### TypeScript API (Extension Code)

**Simple API (Recommended for Copilot)**:

```typescript
import { parforeach, parfor, parrange } from "./toolbelt/parallel-tools";

// Process array items in parallel
const results = await parforeach(
  ["file1.txt", "file2.txt", "file3.txt"],
  `param($file) Get-Content $file | Measure-Object -Line`,
  { timeout: 30000 }
);

// Run indexed loop in parallel
const squares = await parfor(100, `param($i) $i * $i`, { timeout: 10000 });

// Process numeric range in parallel
const hashes = await parrange(
  [1, 1000],
  `param($n) Get-FileHash "file_$n.txt"`,
  { timeout: 60000 }
);
```

**Advanced API (Job Management)**:

```typescript
import {
  startParallelJob,
  checkJobStatus,
  pollJobUntilComplete,
  getJobResults,
  cancelJob,
} from "./toolbelt/parallel-tools";

// Start job asynchronously
const jobId = await startParallelJob(`
  $items = 1..1000
  parforeach $items { param($n) Start-Sleep -Milliseconds 10; $n * 2 }
`);

// Poll for completion
const status = await pollJobUntilComplete(jobId, (progress) => {
  console.log(`Progress: ${progress.percent}% complete`);
});

// Get results
if (status === "completed") {
  const results = await getJobResults<number[]>(jobId);
  console.log(`Processed ${results.length} items`);
}

// Cancel if needed
if (status === "running") {
  const cancelled = await cancelJob(jobId);
  console.log(`Cancellation ${cancelled ? "successful" : "failed"}`);
}
```

### PowerShell Commands (In Generated Scripts)

**parforeach** - Process array items:

```powershell
$files = Get-ChildItem -File -Recurse
parforeach $files {
    param($file)
    Get-FileHash $file.FullName
}
```

**parfor** - Indexed loop (0 to N-1):

```powershell
parfor 100 {
    param($i)
    "Processing item $i"
    Start-Sleep -Milliseconds 10
}
```

**parrange** - Numeric range:

```powershell
parrange 1 1000 {
    param($n)
    Invoke-WebRequest "https://api.example.com/item/$n"
}
```

**parwhile** - Conditional loop:

```powershell
$counter = 0
parwhile { $counter -lt 100 } {
    $counter++
    "Item $counter"
}
```

**paruntil** - Inverse conditional:

```powershell
$done = $false
paruntil { $done } {
    $result = Test-Condition
    if ($result) { $done = $true }
}
```

## Cancellation Support

All parallel operations support graceful cancellation:

```typescript
// TypeScript - cancel a specific job
const cancelled = await cancelJob(jobId);

// TypeScript - cancel all jobs (use in extension cleanup)
const count = await cancelAllJobs();
```

**Cancellation Behavior**:

- Stops processing new items immediately
- Waits for in-flight items to complete (graceful)
- Returns partial results collected so far
- Signal file: `{jobId}_cancel.signal` in `%TEMP%\vscode-copilot-jobs\`

## Best Practices

### ✅ Good Use Cases

```typescript
// File processing
parforeach(files, `param($f) Get-Content $f | Measure-Object -Word`);

// API calls
parforeach(urls, `param($url) Invoke-RestMethod $url`);

// Data transformation
parfor(1000, `param($i) @{ Id=$i; Square=[math]::Pow($i,2) }`);

// Independent computations
parrange([1, 100], `param($n) Test-Prime $n`);
```

### ❌ Avoid These Patterns

```typescript
// DON'T: Items with shared state
parforeach(items, `param($i) $global:counter++`); // Race conditions!

// DON'T: Sequential dependencies
parfor(10, `param($i) $results[$i-1] + 1`); // Depends on previous item

// DON'T: Very small collections (overhead > benefit)
parforeach([1, 2, 3], `param($n) $n * 2`); // Just use ForEach-Object

// DON'T: Operations requiring order
parforeach(logs, `param($l) Add-Content output.txt $l`); // Order not guaranteed
```

## Performance Guidelines

| Collection Size | Recommendation                                 |
| --------------- | ---------------------------------------------- |
| < 50 items      | Use regular `ForEach-Object` (no parallelism)  |
| 50-500 items    | Parallel processing beneficial (5-10x speedup) |
| 500+ items      | Significant gains (10-50x for I/O-bound tasks) |

**Throttle Defaults**:

- CPU-bound: `$env:NUMBER_OF_PROCESSORS` (all cores)
- I/O-bound: `$env:NUMBER_OF_PROCESSORS * 2` (better concurrency)

**Timeout Defaults**:

- Simple API: 30 seconds per job
- Advanced API: 300 seconds (5 minutes) per job
- Override with `options.timeout` parameter

## Error Handling

```typescript
try {
  const results = await parforeach(items, scriptBlock, { timeout: 60000 });
  // Process results
} catch (error) {
  if (error.message.includes("timeout")) {
    console.error("Job exceeded 60 second timeout");
  } else if (error.message.includes("cancelled")) {
    console.warn("Job was cancelled by user");
  } else {
    console.error("Job failed:", error);
  }
}
```

## Signal File Protocol

Parallel jobs communicate via signal files in `%TEMP%\vscode-copilot-jobs\`:

**Completion Signal** (`{jobId}.signal`):

```json
{
  "status": "completed",
  "itemCount": 1000,
  "successCount": 998,
  "errorCount": 2,
  "completedAt": "2025-01-19T15:30:45Z"
}
```

**Cancellation Request** (`{jobId}_cancel.signal`):

```json
{
  "jobId": "job_1737302445123_abc123",
  "cancelledAt": "2025-01-19T15:31:00Z",
  "reason": "user_requested"
}
```

**Results** (`{jobId}.jsonl`):

```jsonl
{"Index":0,"Value":{"Path":"file1.txt","Lines":42},"Success":true}
{"Index":1,"Value":{"Path":"file2.txt","Lines":18},"Success":true}
{"Index":2,"Error":"Access denied","Success":false}
```

## Recipe Store Integration (Future)

The parallel processing system will integrate with a recipe store for common patterns:

```typescript
// Future: Load and execute recipes
const recipe = await loadRecipe("hash-all-files");
const results = await executeRecipe(recipe, { path: "./src" });

// Future: Contribute new patterns
await contributeRecipe({
  name: "hash-all-files",
  description: "Calculate SHA256 hashes for all files in a directory",
  inputs: [{ name: "path", type: "string", required: true }],
  scriptBlock: `param($path)
    $files = Get-ChildItem $path -Recurse -File
    parforeach $files { param($f) Get-FileHash $f.FullName }
  `,
});
```

## Integration Checklist

When adding parallel processing to extension features:

- [ ] Call `initialize(extensionPath)` in `activate()`
- [ ] Register `cancelAllJobs()` in disposal
- [ ] Register Language Model tools (optional, for Copilot composition)
- [ ] Update `.dev/toolbelt/copilot-tools-instructions.md` with examples
- [ ] Add telemetry for job lifecycle events
- [ ] Implement progress UI (optional, via `onProgress` callback)

## Example: VS Code Command

```typescript
vscode.commands.registerCommand("extension.hashWorkspace", async () => {
  const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

  if (!workspacePath) {
    vscode.window.showErrorMessage("No workspace open");
    return;
  }

  // Show progress notification
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: "Hashing files...",
      cancellable: true,
    },
    async (progress, token) => {
      // Start parallel job
      const jobId = await startParallelJob(`
        $files = Get-ChildItem "${workspacePath}" -Recurse -File
        parforeach $files {
          param($file)
          @{
            Path = $file.FullName
            Hash = (Get-FileHash $file.FullName).Hash
          }
        }
      `);

      // Handle cancellation
      token.onCancellationRequested(() => {
        cancelJob(jobId);
      });

      // Poll with progress updates
      const status = await pollJobUntilComplete(jobId, (prog) => {
        progress.report({ increment: prog.percent });
      });

      // Get results
      if (status === "completed") {
        const results = await getJobResults<
          Array<{ Path: string; Hash: string }>
        >(jobId);
        vscode.window.showInformationMessage(`Hashed ${results.length} files`);
      } else if (status === "cancelled") {
        vscode.window.showWarningMessage("Operation cancelled");
      }
    }
  );
});
```

## Summary for Copilot

When generating code that needs to process collections in parallel:

1. **Use simple API** (`parforeach`, `parfor`, `parrange`) for straightforward cases
2. **Use advanced API** when you need job management, cancellation, or progress tracking
3. **Check collection size** - only parallelize if 50+ items
4. **Ensure independence** - items must be processable in any order without shared state
5. **Set timeouts** - always specify reasonable timeout values
6. **Handle errors** - wrap in try/catch and check for timeout/cancellation
7. **Clean up** - results are cleaned up automatically after retrieval

**Quick Reference**:

- `parforeach(array, scriptBlock, options)` → Process array items
- `parfor(count, scriptBlock, options)` → Run indexed loop
- `parrange([start, end], scriptBlock, options)` → Process numeric range
- `cancelJob(jobId)` → Stop a running job gracefully
