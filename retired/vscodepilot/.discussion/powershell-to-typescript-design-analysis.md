# PowerShell to TypeScript Design Analysis

## Current PowerShell Implementation Analysis

### Strengths ✅

#### 1. **Clean Argument Building**

```powershell
$argsList = @()
if ($Literal) { $argsList += '-F' }
if ($CaseSensitive) { $argsList += '--case-sensitive' }
# ... build args incrementally
```

**Why good**: Declarative, easy to read, order doesn't matter

#### 2. **JSON Line Parsing**

```powershell
$stdout -split "`n" | ForEach-Object {
  $obj = $line | ConvertFrom-Json
  switch ($obj.type) {
    'match' { # handle match }
    default { }
  }
}
```

**Why good**: Handles rg's JSONL format (one JSON object per line), defensive with switch/default

#### 3. **Submatch Iteration**

```powershell
foreach ($sm in $submatches) {
  $matchText = $sm.match.text  # actual matched text
  $start = $sm.start            # byte offset in line
  $end = $sm.end                # end byte offset
  $column = $start + 1          # convert to 1-indexed
}
```

**Why good**: Extracts **each individual match** on a line (rg can find multiple matches per line)

#### 4. **Path Handling**

```powershell
$path = $data.path.text  # rg gives relative path
```

**Why good**: Uses rg's structured `path.text` instead of raw string parsing

#### 5. **Glob Syntax**

```powershell
foreach ($g in $FileGlobs) { $argsList += '-g'; $argsList += $g }
foreach ($g in $ExcludeGlobs) { $argsList += '--glob'; $argsList += "!$g" }
```

**Why good**: Separate include/exclude arrays with negation prefix for excludes

---

### Issues & Improvements Needed ⚠️

#### 1. **Process Execution is Overly Complex**

```powershell
$proc = Start-Process -FilePath $rg -ArgumentList $argsList -NoNewWindow -RedirectStandardOutput -PassThru -Wait
$stdout = $proc.StandardOutput.ReadToEnd()
```

**Problem**: `Start-Process` is heavyweight and awkward for capturing output
**Better**: Use `&` call operator or `Invoke-Expression` (already exists in PS, simpler)
**TypeScript equivalent**: `spawnSync()` (already correct)

#### 2. **Missing `start` and `end` Offsets in Output**

```powershell
$item = [PSCustomObject]@{
  Path       = $path
  LineNumber = $lineNumber
  Column     = $column      # only start column
  LineText   = $lines
  MatchText  = $matchText
}
```

**Problem**: Discards `$start` and `$end` byte offsets after extracting them
**Why problematic**: Can't highlight exact match span in editors
**Fix**: Include `StartOffset` and `EndOffset` properties

#### 3. **No Type Safety**

```powershell
$obj = $line | ConvertFrom-Json  # returns PSCustomObject (any)
```

**Problem**: No compile-time checking of JSON shape
**TypeScript advantage**: Can define interfaces for rg JSON output

#### 4. **Silent JSON Parse Failures**

```powershell
try {
  $obj = $line | ConvertFrom-Json
} catch {
  return  # silently skip
}
```

**Problem**: Parse errors aren't logged (hard to debug)
**Better**: Add `Write-Debug` or `Write-Verbose` on parse failures
**TypeScript**: Already has `catch { /* ignore */ }` but could add debug logging

#### 5. **Inconsistent Newline Handling**

```powershell
$stdout -split "`n"  # only splits on LF, not CRLF
```

**Problem**: Windows uses `\r\n`, Unix uses `\n`
**Fix**: Use `-split "\r?\n"` (already fixed in current TS version!)
**TypeScript**: ✅ Already correct: `stdout.split(/\r?\n/)`

#### 6. **Column vs Offset Confusion**

```powershell
$column = $start + 1  # converts byte offset to 1-indexed column
```

**Problem**: "Column" suggests character position, but rg gives **byte offset** (not same for multibyte UTF-8)
**Better naming**:

- `startOffset` / `endOffset` - raw byte offsets from rg
- `column` - 1-indexed character column for display

**TypeScript current**:

```typescript
column: m.start + 1; // same issue - treats byte offset as column
```

#### 7. **Path Resolution Differs**

```powershell
$path = $data.path.text  # keeps relative path
```

vs

```typescript
file: path.join(cwd, rel); // converts to absolute path
```

**Implication**: PowerShell returns relative, TypeScript returns absolute
**Better**: Be consistent - probably **absolute paths** are more useful

#### 8. **Missing Line Text Trimming Context**

```powershell
LineText   = $lines  # raw line text (may include trailing whitespace)
```

vs

```typescript
text: content.trim(); // trims whitespace
```

**Problem**: Trimming loses column accuracy
**Better**: Keep raw line text, let consumer decide to trim for display

#### 9. **No Context Lines**

Neither implementation supports rg's `-C`/`-B`/`-A` flags for context lines
**Enhancement**: Could add `contextBefore`/`contextAfter` arrays

---

## Recommended TypeScript Design

### Interface Hierarchy

```typescript
/**
 * Raw ripgrep JSON "match" object structure
 * (corresponds to rg --json output format)
 */
interface RgJsonMatch {
  type: "match";
  data: {
    path: { text: string };
    lines: { text: string };
    line_number: number;
    absolute_offset: number;
    submatches: Array<{
      match: { text: string };
      start: number; // byte offset in line
      end: number; // byte offset in line
    }>;
  };
}

/**
 * Processed match result returned to caller
 */
export interface RgDetailedHit {
  /** Absolute file path */
  file: string;

  /** 1-indexed line number */
  line: number;

  /** 1-indexed column (start position, best effort for multibyte chars) */
  column: number;

  /** Full line text (untrimmed) */
  lineText: string;

  /** Exact matched text portion */
  matchText: string;

  /** Byte offset of match start within line (0-indexed) */
  startOffset: number;

  /** Byte offset of match end within line (0-indexed) */
  endOffset: number;
}

/**
 * Advanced search arguments
 */
export interface RgAdvancedSearchArgs {
  /** Pattern to search (regex or literal) */
  pattern: string;

  /** Working directory (base path for search) */
  cwd: string;

  /** Include globs (e.g., ['*.ts', '*.js']) */
  includeGlobs?: string[];

  /** Exclude globs (e.g., ['node_modules/**', '*.min.js']) */
  excludeGlobs?: string[];

  /** Maximum directory depth to search */
  maxDepth?: number;

  /** Treat pattern as literal string (not regex) */
  literal?: boolean;

  /** Case-sensitive search (default: smart case) */
  caseSensitive?: boolean;

  /** Search hidden files/directories */
  hidden?: boolean;

  /** Don't respect .gitignore files */
  noIgnore?: boolean;

  /** Maximum number of results to return */
  maxResults?: number;

  /** Lines of context before each match */
  contextBefore?: number;

  /** Lines of context after each match */
  contextAfter?: number;

  /** Additional rg arguments (escape hatch) */
  extraArgs?: string[];
}
```

### Argument Building Pattern

**Current (simple but verbose)**:

```typescript
const rgArgs = ["--json", "--line-number", "--column", "--no-heading"];
if (glob) rgArgs.push("--glob", glob);
```

**Improved (declarative map)**:

```typescript
function buildRgArgs(args: RgAdvancedSearchArgs): string[] {
  const rgArgs: string[] = ["--json"];

  // Boolean flags map
  const flags: Record<string, boolean | undefined> = {
    "-F": args.literal,
    "--case-sensitive": args.caseSensitive,
    "--hidden": args.hidden,
    "--no-ignore": args.noIgnore,
  };

  for (const [flag, enabled] of Object.entries(flags)) {
    if (enabled) rgArgs.push(flag);
  }

  // Value flags
  if (args.maxDepth !== undefined) {
    rgArgs.push("--max-depth", args.maxDepth.toString());
  }

  if (args.contextBefore !== undefined) {
    rgArgs.push("-B", args.contextBefore.toString());
  }

  if (args.contextAfter !== undefined) {
    rgArgs.push("-A", args.contextAfter.toString());
  }

  // Globs
  for (const glob of args.includeGlobs ?? []) {
    rgArgs.push("-g", glob);
  }

  for (const glob of args.excludeGlobs ?? []) {
    rgArgs.push("--glob", `!${glob}`);
  }

  // Extra args passthrough
  if (args.extraArgs) {
    rgArgs.push(...args.extraArgs);
  }

  // Pattern and path (always last)
  rgArgs.push("--", args.pattern, ".");

  return rgArgs;
}
```

**Benefits**:

- ✅ Declarative flag mapping
- ✅ Single source of truth for flag conditions
- ✅ Easy to add new flags
- ✅ Separate function for testability

### JSON Parsing Pattern

**Current (loose typing)**:

```typescript
const obj = JSON.parse(line);
if (obj.type === "match") {
  const rel = obj.data?.path?.text;
  // ...
}
```

**Improved (with type guard)**:

```typescript
interface RgJsonLine {
  type: "begin" | "match" | "end" | "context" | "summary";
  data?: any;
}

function isMatchLine(
  obj: RgJsonLine
): obj is { type: "match"; data: RgJsonMatch["data"] } {
  return obj.type === "match" && obj.data !== undefined;
}

// Usage
try {
  const obj = JSON.parse(line) as RgJsonLine;
  if (isMatchLine(obj)) {
    // TypeScript knows obj.data exists here
    const path = obj.data.path.text;
  }
} catch (err) {
  // Optional: debug logging
  if (process.env.DEBUG_RG) {
    console.error("Failed to parse rg JSON:", line, err);
  }
}
```

### Path Resolution Pattern

**Decision**: Return **absolute paths** (more useful, matches current TS behavior)

```typescript
const relativePath = obj.data.path.text;
const absolutePath = path.resolve(args.cwd, relativePath);
```

**Why absolute**:

- ✅ Can be used directly with `fs.readFile()`, editor APIs
- ✅ No ambiguity about working directory
- ✅ Consistent with VS Code workspace APIs

### Submatch Extraction Pattern

**Current (loses offset info)**:

```typescript
for (const m of obj.data?.submatches ?? []) {
  hits.push({
    file: path.join(cwd, rel),
    line: lineNum,
    column: m.start + 1,
    text: content.trim(), // loses info!
  });
}
```

**Improved (preserves all data)**:

```typescript
const lineText = obj.data.lines.text;

for (const submatch of obj.data.submatches ?? []) {
  hits.push({
    file: path.resolve(args.cwd, obj.data.path.text),
    line: obj.data.line_number,
    column: submatch.start + 1, // approximate column (byte-based)
    lineText: lineText, // preserve original
    matchText: submatch.match.text,
    startOffset: submatch.start,
    endOffset: submatch.end,
  });
}
```

**Benefits**:

- ✅ Preserves exact match boundaries
- ✅ Enables accurate highlighting in editors
- ✅ Retains full line text for context
- ✅ Can compute match length: `endOffset - startOffset`

---

## Comparison Matrix

| Feature               | PowerShell Version   | Current TS    | Improved TS        |
| --------------------- | -------------------- | ------------- | ------------------ |
| **Argument Building** | Incremental array    | Inline pushes | Declarative map ✅ |
| **Process Execution** | Start-Process ⚠️     | spawnSync ✅  | spawnSync ✅       |
| **JSON Parsing**      | No types             | Loose any     | Type guards ✅     |
| **Error Handling**    | Silent catch         | Silent catch  | Optional debug ✅  |
| **Newline Handling**  | `\n` only ⚠️         | `/\r?\n/` ✅  | `/\r?\n/` ✅       |
| **Path Format**       | Relative             | Absolute ✅   | Absolute ✅        |
| **Line Text**         | Raw                  | Trimmed ⚠️    | Raw ✅             |
| **Match Offsets**     | Computed but lost ⚠️ | Lost ⚠️       | Preserved ✅       |
| **Match Text**        | Extracted ✅         | Lost ⚠️       | Extracted ✅       |
| **Include Globs**     | Array ✅             | Single ⚠️     | Array ✅           |
| **Exclude Globs**     | Array ✅             | None ❌       | Array ✅           |
| **Context Lines**     | None ❌              | None ❌       | Supported ✅       |

---

## Key Improvements for TypeScript Version

### 1. **Better Data Retention**

- ✅ Keep `startOffset` and `endOffset`
- ✅ Keep `matchText` separate from `lineText`
- ✅ Don't trim line text (preserve accurate offsets)

### 2. **Enhanced Glob Support**

- ✅ `includeGlobs` array (not just single `glob`)
- ✅ `excludeGlobs` array with `!` prefix

### 3. **Type Safety**

- ✅ Interface for rg JSON output structure
- ✅ Type guard for match lines
- ✅ Explicit return types

### 4. **Declarative Flags**

- ✅ Map flags to boolean conditions
- ✅ Separate `buildRgArgs()` helper

### 5. **Debug Support**

- ✅ Optional debug logging for parse failures
- ✅ Environment variable to enable (`DEBUG_RG=1`)

### 6. **Context Lines**

- ✅ Support `-B` and `-A` flags
- ✅ Return context in results (future enhancement)

---

## Implementation Strategy

### Phase 1: Core Function ✅

1. Define `RgDetailedHit` and `RgAdvancedSearchArgs` interfaces
2. Implement `buildRgArgs()` helper
3. Implement `rgAdvancedSearch()` with full submatch parsing
4. Add type guards for JSON parsing

### Phase 2: Backwards Compatibility ✅

1. Keep existing `rgSearch()` function as-is
2. Make it call `rgAdvancedSearch()` internally with defaults
3. No breaking changes for existing users

### Phase 3: Testing 🧪

1. Unit tests for `buildRgArgs()` (various flag combinations)
2. Integration tests with real rg output
3. Edge cases: multibyte chars, multiple matches per line

### Phase 4: Documentation 📝

1. JSDoc for all interfaces and functions
2. Examples in README
3. Migration guide from `rgSearch()` to `rgAdvancedSearch()`

---

## Next Steps

Would you like me to:

1. ✅ **Implement `rgAdvancedSearch()`** with all improvements?
2. ✅ **Keep `rgSearch()` as wrapper** for backwards compatibility?
3. ✅ **Add unit tests** for argument building?
4. ✅ **Update documentation** with examples?

All of the above? 🚀
