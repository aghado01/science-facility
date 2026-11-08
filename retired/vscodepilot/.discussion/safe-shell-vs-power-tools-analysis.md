# safe-shell vs power-tools: JSON/JSONL Handling Analysis

## TL;DR: No Conflicts, Complementary Concerns ✅

**safe-shell.ts** and **power-tools.ts** handle different types of JSON/JSONL data with **different purposes**:

| Module          | Data Source        | Data Type                                 | Purpose                                | JSON Handling             |
| --------------- | ------------------ | ----------------------------------------- | -------------------------------------- | ------------------------- |
| **safe-shell**  | Console dump files | **Terminal activity** (commands + output) | Read terminal history, replay commands | Delegates to PowerShell   |
| **power-tools** | CLI tool output    | **Search results** (file matches)         | Execute searches, parse results        | Native TypeScript parsing |

**Verdict**: ✅ **No duplication** - they serve different use cases with different data schemas.

---

## Module Comparison

### 1. safe-shell.ts - Terminal History Access

**What it does**:

- Reads JSONL dumps from **CyberneticConsole-Lite.psm1** (external PowerShell module)
- Provides access to **terminal command history** and **output**
- **Gargoyle-resistant**: Doesn't execute commands directly, sends them fire-and-forget

**Data schema** (`ConsoleRecord`):

```typescript
// Command record
{
  "type": "cmd",
  "timestamp": "2025-11-17T10:30:00.000Z",
  "session": "a1b2c3d4",
  "seq": 1,
  "cmd_hash": "abc123",
  "cwd": "C:\\Path",
  "command": "Get-Date",           // ← THE COMMAND
  "exit_code": 0,
  "duration_ms": 45
}

// Output record
{
  "type": "out",
  "timestamp": "2025-11-17T10:30:00.045Z",
  "session": "a1b2c3d4",
  "seq": 2,
  "out_hash": "def456",
  "output": "Sunday, November 17..."  // ← THE OUTPUT
}
```

**How it handles JSONL**:

- ❌ **Does NOT use native TypeScript JSON parsing**
- ✅ **Delegates to PowerShell** via `execSync()`
- Why? Because it already depends on `jso-engine.psm1` for other operations
- PowerShell script in `readConsoleDump()`:
  ```powershell
  $records = Get-Content "dump.jsonl" | ForEach-Object {
    $_ | ConvertFrom-Json
  }
  # Apply filters...
  $records | ConvertTo-Json -Depth 5 -AsArray
  ```

**Public API functions**:

```typescript
sendToInteractiveShell(args); // Send command to terminal (fire & forget)
readConsoleDump(args); // Read terminal history from JSONL
getRecentConsoleRecords(count); // Last N terminal records
getLastCommand(); // Last cmd + output pair
getDumpInfo(); // Dump file metadata
getTodaysDumpPath(); // Path to today's dump file
```

---

### 2. power-tools.ts - Search Results Processing

**What it does**:

- Executes **ripgrep** (`rg --json`) to search code
- Executes **fd** to discover files
- Parses **search result JSON/JSONL** in real-time

**Data schema** (`RgJsonLine`, `RgJsonMatchData`):

```typescript
// Match record from rg --json
{
  "type": "match",
  "data": {
    "path": { "text": "src/index.ts" },
    "lines": { "text": "function foo() {" },
    "line_number": 42,
    "submatches": [
      {
        "match": { "text": "foo" },      // ← THE MATCH
        "start": 9,                       // ← BYTE OFFSET
        "end": 12
      }
    ]
  }
}
```

**How it handles JSONL**:

- ✅ **Native TypeScript JSON parsing** with `parseJsonLines<T>()`
- Why? Because it's synchronous, in-process, and doesn't need PowerShell features
- Internal helper (added today):
  ```typescript
  function parseJsonLines<T>(output: string, debugEnvVar?: string): T[] {
    const results: T[] = [];
    for (const line of output.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        results.push(JSON.parse(line) as T);
      } catch (err) {
        // Error recovery...
      }
    }
    return results;
  }
  ```

**Public API functions**:

```typescript
rgAdvancedSearch(args); // Rich search with match details (NEW)
rgSearch(args); // Basic search (backwards compatible)
fdAdvancedList(args); // Rich file discovery (NEW)
fdList(args); // Basic file listing (backwards compatible)
```

---

## Why Different JSON Parsing Approaches?

| Factor               | safe-shell (PowerShell)        | power-tools (TypeScript)      |
| -------------------- | ------------------------------ | ----------------------------- |
| **Data source**      | Persistent dump files          | Transient CLI output          |
| **Parsing location** | External (PowerShell)          | In-process (Node.js)          |
| **Existing deps**    | Already uses `jso-engine.psm1` | No PowerShell dependency      |
| **Filtering**        | PowerShell `Where-Object`      | TypeScript type guards        |
| **Performance**      | Spawn process (slower)         | Native parsing (faster)       |
| **Complexity**       | Simpler (delegate to PS)       | More control (error recovery) |

**Verdict**: Both approaches are correct for their use case.

---

## Are They Aligned? ✅

### Schema Compatibility

**Q**: Does `safe-shell` use the same JSONL format as `power-tools`?
**A**: **No, and that's correct** - they serve different purposes.

- **safe-shell**: Reads `ConsoleRecord` schema (terminal activity)
- **power-tools**: Parses `RgJsonLine` schema (search results)

These schemas are **intentionally different** because they represent different data.

### Function Overlap

**Q**: Do they duplicate functionality?
**A**: **No** - completely separate concerns:

| Use Case                   | Module      | Function                   |
| -------------------------- | ----------- | -------------------------- |
| "Send command to terminal" | safe-shell  | `sendToInteractiveShell()` |
| "Read terminal history"    | safe-shell  | `readConsoleDump()`        |
| "Search code with rg"      | power-tools | `rgAdvancedSearch()`       |
| "Find files with fd"       | power-tools | `fdAdvancedList()`         |

**No overlap** - each module has distinct responsibilities.

### Internal Implementation

**Q**: Should they share the `parseJsonLines()` helper?
**A**: **No, because**:

1. ❌ **safe-shell doesn't use it** - delegates to PowerShell
2. ✅ **power-tools needs it** - for in-process parsing
3. ✅ **YAGNI** - no need to abstract until more tools need it

**Current state is optimal** - each module uses the right tool for the job.

---

## Potential Future Conflicts?

### Scenario 1: Other Tools Output JSONL

**What if**: We add more tools that output JSONL (e.g., `bat --json`, `delta --json`)?

**Then**:

1. Add similar `parseJsonLines()` calls in those functions
2. If 3+ tools need it, **extract to shared utility**
3. Until then, keep internal to power-tools

### Scenario 2: safe-shell Needs Native Parsing

**What if**: We want to parse console dumps in TypeScript instead of PowerShell?

**Then**:

1. Change `readConsoleDump()` to use `parseJsonLines<ConsoleRecord>()`
2. Remove PowerShell bridge for JSONL parsing
3. Keep PowerShell bridge for `jso-engine` advanced features (bloom filters, indexing)

**Current decision**: PowerShell bridge is fine - it already depends on `jso-engine.psm1`.

### Scenario 3: Unified JSONL Abstraction

**What if**: We want a general-purpose JSONL library for all modules?

**Then**:

1. Create `src/toolbelt/jsonl-utils.ts`
2. Export `parseJsonLines()`, `parseNulDelimited()`, `readJsonlFile()`
3. Both modules import from shared utility
4. Export from `copilot-toolbelt.ts` for external use

**Current decision**: ⏸️ **Defer** - YAGNI until we have 3+ use cases.

---

## Recommendations

### ✅ Keep Current Architecture

1. **safe-shell**: Continue delegating JSONL parsing to PowerShell

   - Already uses `jso-engine.psm1` for other features
   - Filtering in PowerShell is simpler for console records
   - External dependency contract is well-documented

2. **power-tools**: Keep internal `parseJsonLines()` helper

   - Fast in-process parsing
   - No PowerShell overhead
   - Error recovery built-in

3. **No shared utility yet**: Wait for 3rd use case before abstracting

### 🔮 Future Considerations

**When to extract JSONL utilities**:

- When **3+ modules** need JSONL parsing (not just 1-2)
- When we need **advanced features** (streaming, compression, indexing)
- When **external consumers** want to parse JSONL (export from `copilot-toolbelt.ts`)

**How to extract** (if needed):

```typescript
// src/toolbelt/jsonl-utils.ts
export function parseJsonLines<T>(output: string, options?: {...}): T[]
export function parseNulDelimited(output: string): string[]
export function readJsonlFile<T>(path: string, options?: {...}): Promise<T[]>
export function writeJsonlFile<T>(path: string, records: T[]): Promise<void>
```

**Migration path**:

1. Create `jsonl-utils.ts` with functions
2. Update `power-tools.ts` to import from shared module
3. **Optional**: Update `safe-shell.ts` to use native parsing (if beneficial)
4. Export from `copilot-toolbelt.ts`

---

## Alignment Checklist

| Aspect             | safe-shell           | power-tools          | Aligned?                    |
| ------------------ | -------------------- | -------------------- | --------------------------- |
| **Purpose**        | Terminal history     | Search results       | ✅ Different by design      |
| **Data schema**    | `ConsoleRecord`      | `RgJsonLine`         | ✅ Different by design      |
| **JSON parsing**   | PowerShell bridge    | Native TypeScript    | ✅ Appropriate for use case |
| **Public API**     | Terminal ops         | Search ops           | ✅ No overlap               |
| **Dependencies**   | `jso-engine.psm1`    | None (child_process) | ✅ Minimal coupling         |
| **Error handling** | PowerShell try/catch | TypeScript try/catch | ✅ Consistent pattern       |
| **Documentation**  | External contract    | Internal helpers     | ✅ Clear boundaries         |

**Overall Alignment**: ✅ **Excellent** - modules have clear separation of concerns.

---

## Summary

**Q**: Are safe-shell and power-tools aligned with JSON dumps?
**A**: ✅ **Yes** - they handle different types of JSON data for different purposes.

**Q**: Do they duplicate functionality?
**A**: ❌ **No** - safe-shell reads terminal history, power-tools parses search results.

**Q**: Should they share JSON parsing code?
**A**: ⏸️ **Not yet** - YAGNI principle. Extract when 3+ modules need it.

**Q**: Any conflicts or issues?
**A**: ✅ **None** - current architecture is clean and well-separated.

**Action items**:

- ✅ Keep current architecture (no changes needed)
- 📝 Document the distinction in `ARCHITECTURE.md` (optional)
- 🔮 Re-evaluate if/when more JSONL use cases emerge
