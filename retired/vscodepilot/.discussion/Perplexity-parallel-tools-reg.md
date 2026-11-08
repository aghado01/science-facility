## Unified Guidance: Fix TypeScript Wrappers + Complete Tool Registration

### Phase 1: Fix TypeScript Wrapper Alignment with PowerShell Source

**File:** `src/toolbelt/parallel-tools.ts`

#### Issue 1: `parfor` Function is Missing

**Add this function:**

```typescript
/**
 * Parallel for loop (0 to count-1)
 * @param count Number of iterations
 * @param scriptBlock PowerShell script to execute for each iteration
 * @param options Parallel execution options
 * @example
 * await parfor(10, '{ param($i) Write-Host "Item $i" }')
 */
export async function parfor(
  count: number,
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    parfor ${count} { ${scriptBlock} } -ThrottleLimit ${
    options.throttleLimit || "default"
  }
  `;

  return executeParallelJob(script, options);
}
```

#### Issue 2: Fix `parforeach` Parameter Type

**Change from:**

```typescript
export async function parforeach(
  items: string, // ❌ WRONG
  scriptBlock: string,
  options: ParallelJobOptions = {}
);
```

**To:**

```typescript
export async function parforeach(
  items: string[] | object[], // ✅ CORRECT - matches PowerShell [object[]]
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  // Serialize items for PowerShell
  const itemsJson = JSON.stringify(items);
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    $items = '${itemsJson}' | ConvertFrom-Json
    parforeach $items { ${scriptBlock} } -ThrottleLimit ${
    options.throttleLimit || "default"
  }
  `;

  return executeParallelJob(script, options);
}
```

#### Issue 3: Fix `parrange` Parameter Type

**Change from:**

```typescript
export async function parrange(
  range: string, // ❌ WRONG
  scriptBlock: string,
  options: ParallelJobOptions = {}
);
```

**To:**

```typescript
export async function parrange(
  range: number[] | [number, number], // ✅ CORRECT - matches PowerShell [object[]]
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  // Convert to PowerShell range
  let rangeExpr: string;
  if (Array.isArray(range) && range.length === 2) {
    rangeExpr = `(${range[0]}..${range[1]})`; // Tuple: [1, 100] → (1..100)
  } else {
    rangeExpr = `@(${(range as number[]).join(",")})`; // Array: [1,2,3] → @(1,2,3)
  }

  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    parrange ${rangeExpr} { ${scriptBlock} } -ThrottleLimit ${
    options.throttleLimit || "default"
  }
  `;

  return executeParallelJob(script, options);
}
```

---

### Phase 2: Complete Tool Registration in package.json

**File:** `package.json`

Add this under `contributes`:

```json
{
  "contributes": {
    "languageModelTools": [
      {
        "name": "parfor",
        "displayName": "Parallel For Loop",
        "description": "Execute parallel for loop (0 to N-1)",
        "modelDescription": "Runs a PowerShell script block N times in parallel (0 to count-1). Use for simple iteration counts.",
        "tags": ["parallel", "loop", "foreach"]
      },
      {
        "name": "parforeach",
        "displayName": "Parallel ForEach",
        "description": "Execute script for each item in collection in parallel",
        "modelDescription": "Iterates over an array of items in parallel, executing the script block for each. Use when you have a collection to process.",
        "tags": ["parallel", "loop", "collection"]
      },
      {
        "name": "parrange",
        "displayName": "Parallel Range",
        "description": "Execute script for numeric range in parallel",
        "modelDescription": "Iterates over a numeric range in parallel. Pass [start, end] tuple or array. Use for bounded numeric iteration.",
        "tags": ["parallel", "loop", "range"]
      },
      {
        "name": "startParallelJob",
        "displayName": "Start Parallel Job",
        "description": "Launch a background parallel PowerShell job",
        "modelDescription": "Starts a long-running parallel job in the background. Returns jobId for tracking. Use for heavy workloads.",
        "tags": ["parallel", "job", "background"]
      },
      {
        "name": "checkJobStatus",
        "displayName": "Check Job Status",
        "description": "Check status of a running parallel job",
        "modelDescription": "Query the status of a job by ID. Returns running/completed/failed status.",
        "tags": ["parallel", "job", "status"]
      },
      {
        "name": "getJobResults",
        "displayName": "Get Job Results",
        "description": "Retrieve results from completed job",
        "modelDescription": "Fetch the output/results from a completed job by ID.",
        "tags": ["parallel", "job", "results"]
      },
      {
        "name": "cancelJob",
        "displayName": "Cancel Job",
        "description": "Cancel a running parallel job",
        "modelDescription": "Stop a running job by ID. Job will terminate gracefully.",
        "tags": ["parallel", "job", "cancel"]
      },
      {
        "name": "getAllJobs",
        "displayName": "Get All Jobs",
        "description": "List all active parallel jobs",
        "modelDescription": "Returns list of all jobs with status. Use to see what's currently running.",
        "tags": ["parallel", "job", "list"]
      }
    ]
  }
}
```

---

### Phase 3: Register Tools in extension.ts

**File:** `src/extension.ts`

Add after existing tool registrations (around line 277):

```typescript
// ============================================================
// PARALLEL PROCESSING TOOLS
// ============================================================

// parfor - simple count-based parallel loop
const parforTool = vscode.lm.registerTool("parfor", {
  description: "Execute parallel for loop (0 to N-1)",
  inputSchema: {
    type: "object",
    properties: {
      count: {
        type: "number",
        description: "Number of iterations (0 to count-1)",
      },
      scriptBlock: {
        type: "string",
        description: "PowerShell script block to execute",
      },
      options: {
        type: "object",
        properties: {
          throttleLimit: { type: "number" },
        },
      },
    },
    required: ["count", "scriptBlock"],
  },
  async invoke(options) {
    try {
      const { count, scriptBlock, options: jobOptions } = options.input;
      const result = await parfor(count, scriptBlock, jobOptions);
      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(
          JSON.stringify({ success: true, result })
        ),
      ]);
    } catch (error) {
      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(
          JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : String(error),
          })
        ),
      ]);
    }
  },
});
context.subscriptions.push(parforTool);

// parforeach - iterate over collection in parallel
const parforeachTool = vscode.lm.registerTool("parforeach", {
  description: "Execute script for each item in collection in parallel",
  inputSchema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        description: "Array of items to process",
      },
      scriptBlock: {
        type: "string",
        description: "PowerShell script block to execute for each item",
      },
      options: {
        type: "object",
        properties: {
          throttleLimit: { type: "number" },
        },
      },
    },
    required: ["items", "scriptBlock"],
  },
  async invoke(options) {
    try {
      const { items, scriptBlock, options: jobOptions } = options.input;
      const result = await parforeach(items, scriptBlock, jobOptions);
      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(
          JSON.stringify({ success: true, result })
        ),
      ]);
    } catch (error) {
      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(
          JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : String(error),
          })
        ),
      ]);
    }
  },
});
context.subscriptions.push(parforeachTool);

// parrange - iterate over numeric range in parallel
const parrangeTool = vscode.lm.registerTool("parrange", {
  description: "Execute script for numeric range in parallel",
  inputSchema: {
    type: "object",
    properties: {
      range: {
        type: "array",
        items: { type: "number" },
        description: "Range as [start, end] or array of numbers",
      },
      scriptBlock: {
        type: "string",
        description: "PowerShell script block to execute for each value",
      },
      options: {
        type: "object",
        properties: {
          throttleLimit: { type: "number" },
        },
      },
    },
    required: ["range", "scriptBlock"],
  },
  async invoke(options) {
    try {
      const { range, scriptBlock, options: jobOptions } = options.input;
      const result = await parrange(range, scriptBlock, jobOptions);
      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(
          JSON.stringify({ success: true, result })
        ),
      ]);
    } catch (error) {
      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(
          JSON.stringify({
            success: false,
            error: error instanceof Error ? error.message : String(error),
          })
        ),
      ]);
    }
  },
});
context.subscriptions.push(parrangeTool);

// Add remaining job management tools (startParallelJob, checkJobStatus, etc.)
// Following the same pattern...
```

---

### Phase 4: Update Type Definitions

**File:** `src/toolbelt/parallel-tools.d.ts`

```typescript
export interface ParallelJobOptions {
  throttleLimit?: number;
  visible?: boolean;
  cancelSignalPath?: string;
}

// Fix function signatures
export function parfor(
  count: number,
  scriptBlock: string,
  options?: ParallelJobOptions
): Promise<string>;

export function parforeach(
  items: string[] | object[], // ✅ Fixed
  scriptBlock: string,
  options?: ParallelJobOptions
): Promise<string>;

export function parrange(
  range: number[] | [number, number], // ✅ Fixed
  scriptBlock: string,
  options?: ParallelJobOptions
): Promise<string>;
```

---

### Summary of Changes

| Component             | Action                   | Status            |
| --------------------- | ------------------------ | ----------------- |
| `parallel-tools.ts`   | Add `parfor` function    | ❌ Missing        |
| `parallel-tools.ts`   | Fix `parforeach` params  | ❌ Wrong type     |
| `parallel-tools.ts`   | Fix `parrange` params    | ❌ Wrong type     |
| `package.json`        | Add `languageModelTools` | ❌ Missing        |
| `extension.ts`        | Register parallel tools  | ❌ Not registered |
| `parallel-tools.d.ts` | Fix type definitions     | ❌ Wrong types    |

### Order of Execution

1. **Fix `parallel-tools.ts`** - Add/fix the three functions
2. **Update `parallel-tools.d.ts`** - Fix type signatures
3. **Add to `package.json`** - Declare tools for VS Code
4. **Register in `extension.ts`** - Wire up the tools
5. **Reload window** - Ctrl+Shift+P → "Reload Window"
6. **Verify** - Check Settings → Chat → Tools

This gives you a complete, aligned implementation from PowerShell source → TypeScript wrappers → tool registration → Copilot access.
