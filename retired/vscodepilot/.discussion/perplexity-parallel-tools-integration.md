Perfect! Now I have the complete picture. **TypeScript is missing 2 out of 5 parallel functions.**

## Complete PowerShell Parallel Functions

| Function     | Parameters                                                    | Status in TypeScript            |
| ------------ | ------------------------------------------------------------- | ------------------------------- |
| `parfor`     | `(count, scriptBlock, throttleLimit?, cancelSignalPath?)`     | ❌ **MISSING**                  |
| `parforeach` | `(data[], scriptBlock, throttleLimit?, cancelSignalPath?)`    | ⚠️ Wrong type (string vs array) |
| `parrange`   | `(range[], scriptBlock, throttleLimit?, cancelSignalPath?)`   | ⚠️ Wrong type (string vs array) |
| `parwhile`   | `(condition, scriptBlock, throttleLimit?, cancelSignalPath?)` | ❌ **MISSING**                  |
| `paruntil`   | `(condition, scriptBlock, throttleLimit?, cancelSignalPath?)` | ❌ **MISSING**                  |

---

## Updated Complete Guidance

### Add to `parallel-tools.ts`:

```typescript
/**
 * Parallel for loop (0 to count-1)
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

/**
 * Parallel foreach over collection
 */
export async function parforeach(
  items: string[] | object[], // ✅ Fixed
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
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

/**
 * Parallel range iteration
 */
export async function parrange(
  range: number[] | [number, number], // ✅ Fixed
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  let rangeExpr: string;
  if (Array.isArray(range) && range.length === 2) {
    rangeExpr = `(${range[0]}..${range[1]})`;
  } else {
    rangeExpr = `@(${(range as number[]).join(",")})`;
  }

  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    parrange ${rangeExpr} { ${scriptBlock} } -ThrottleLimit ${
    options.throttleLimit || "default"
  }
  `;
  return executeParallelJob(script, options);
}

/**
 * Parallel while loop (runs while condition is true)
 */
export async function parwhile(
  condition: string, // PowerShell scriptblock as string
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    parwhile { ${condition} } { ${scriptBlock} } -ThrottleLimit ${
    options.throttleLimit || "default"
  }
  `;
  return executeParallelJob(script, options);
}

/**
 * Parallel until loop (runs until condition is true)
 */
export async function paruntil(
  condition: string, // PowerShell scriptblock as string
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    paruntil { ${condition} } { ${scriptBlock} } -ThrottleLimit ${
    options.throttleLimit || "default"
  }
  `;
  return executeParallelJob(script, options);
}
```

---

### Add to `package.json` languageModelTools:

```json
{
  "name": "parwhile",
  "displayName": "Parallel While Loop",
  "description": "Execute parallel loop while condition is true",
  "modelDescription": "Runs script block in parallel while a condition evaluates to true. Use for conditional iteration.",
  "tags": ["parallel", "loop", "while", "conditional"]
},
{
  "name": "paruntil",
  "displayName": "Parallel Until Loop",
  "description": "Execute parallel loop until condition is true",
  "modelDescription": "Runs script block in parallel until a condition becomes true. Use for conditional iteration.",
  "tags": ["parallel", "loop", "until", "conditional"]
}
```

---

### Add to `extension.ts` tool registration:

```typescript
// parwhile - parallel while loop
const parwhileTool = vscode.lm.registerTool("parwhile", {
  description: "Execute parallel loop while condition is true",
  inputSchema: {
    type: "object",
    properties: {
      condition: {
        type: "string",
        description:
          'PowerShell condition to evaluate (e.g., "$counter -lt 10")',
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
    required: ["condition", "scriptBlock"],
  },
  async invoke(options) {
    try {
      const { condition, scriptBlock, options: jobOptions } = options.input;
      const result = await parwhile(condition, scriptBlock, jobOptions);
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
context.subscriptions.push(parwhileTool);

// paruntil - parallel until loop
const paruntilTool = vscode.lm.registerTool("paruntil", {
  description: "Execute parallel loop until condition is true",
  inputSchema: {
    type: "object",
    properties: {
      condition: {
        type: "string",
        description:
          'PowerShell condition to evaluate (e.g., "$counter -ge 10")',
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
    required: ["condition", "scriptBlock"],
  },
  async invoke(options) {
    try {
      const { condition, scriptBlock, options: jobOptions } = options.input;
      const result = await paruntil(condition, scriptBlock, jobOptions);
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
context.subscriptions.push(paruntilTool);
```

---

## Final Summary: All 5 Parallel Functions

| Function     | Signature                                             | Purpose              |
| ------------ | ----------------------------------------------------- | -------------------- |
| `parfor`     | `(count: number, scriptBlock: string, options?)`      | Simple 0..N loop     |
| `parforeach` | `(items: array, scriptBlock: string, options?)`       | Iterate collection   |
| `parrange`   | `(range: [start,end], scriptBlock: string, options?)` | Numeric range        |
| `parwhile`   | `(condition: string, scriptBlock: string, options?)`  | While condition true |
| `paruntil`   | `(condition: string, scriptBlock: string, options?)`  | Until condition true |

**All 5 must be added to TypeScript, registered in package.json, and wired up in extension.ts.**
