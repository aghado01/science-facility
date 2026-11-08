# PowerShell Replace Parameter Design Analysis

## The Two-Parameter Pattern

```powershell
[Parameter(ParameterSetName='Replace', Mandatory=$true)]
[string]$Replacement,

[Parameter(ParameterSetName='Replace')]
[switch]$ExecuteReplace
```

## Why Two Parameters?

This uses PowerShell's **Parameter Sets** feature for a **three-mode operation**:

### Mode 1: Search Only (Default)

```powershell
Invoke-RgFindReplace -Pattern 'foo'
```

- ✅ Searches for matches
- ✅ Displays table of results
- ❌ No replacement string provided
- ❌ No replacement performed

### Mode 2: Dry-Run Replace (Preview)

```powershell
Invoke-RgFindReplace -Pattern 'foo' -Replacement 'bar'
```

- ✅ Searches for matches
- ✅ Displays table showing what would be replaced
- ✅ Replacement string is known
- ❌ **Still doesn't write files** (safe preview!)

### Mode 3: Execute Replace (Destructive)

```powershell
Invoke-RgFindReplace -Pattern 'foo' -Replacement 'bar' -ExecuteReplace
```

- ✅ Searches for matches
- ✅ Shows what will be replaced
- ✅ **Actually writes files** (destructive operation)
- ✅ Requires explicit opt-in via `-ExecuteReplace`

Plus supports PowerShell's built-in safety:

```powershell
# Show what WOULD happen
Invoke-RgFindReplace -Pattern 'foo' -Replacement 'bar' -ExecuteReplace -WhatIf

# Ask for confirmation per file
Invoke-RgFindReplace -Pattern 'foo' -Replacement 'bar' -ExecuteReplace -Confirm
```

## Design Intent: Safety by Default

The two-parameter design creates **layered safety**:

1. **First layer**: Must provide `-Replacement` to even think about replacing
2. **Second layer**: Must also provide `-ExecuteReplace` to actually write files
3. **Third layer**: Can add `-WhatIf` or `-Confirm` for extra safety

### Why Not Just One Switch?

**Bad design (what you might expect)**:

```powershell
[switch]$Replace  # if present, does replacement
```

**Problems**:

- ❌ Can't preview what would be replaced without risk
- ❌ No intermediate "show me what changes" mode
- ❌ Accidental `-Replace` flag could destroy files
- ❌ Less discoverable (how do you specify replacement text?)

**Good design (current)**:

```powershell
[string]$Replacement    # What to replace with
[switch]$ExecuteReplace # Actually do it
```

**Benefits**:

- ✅ Providing `-Replacement` shows preview (safe)
- ✅ Must explicitly add `-ExecuteReplace` to write (intentional)
- ✅ Can explore replacement safely before committing
- ✅ Clear separation: **WHAT** to replace vs **WHETHER** to execute

## Code Logic

```powershell
# Always search and show results
$matches = Search-WithRipgrep
$matches | Format-Table  # Always shows matches

# Only enter replacement block if BOTH conditions met
if ($PSBoundParameters.ContainsKey('ExecuteReplace')) {
  # This only runs if:
  # 1. -Replacement was provided (ParameterSet requirement)
  # 2. -ExecuteReplace was explicitly added
  PerformReplacement
}
```

## Real-World Usage Flow

### Typical workflow:

```powershell
# Step 1: Find matches
PS> Invoke-RgFindReplace -Pattern 'old_api' -Parent 'C:\project'
# Shows: 45 matches across 12 files

# Step 2: Preview replacement
PS> Invoke-RgFindReplace -Pattern 'old_api' -Parent 'C:\project' -Replacement 'new_api'
# Shows: same 45 matches, but now you know what 'new_api' looks like in context
# NO FILES WRITTEN YET!

# Step 3: Dry run
PS> Invoke-RgFindReplace -Pattern 'old_api' -Parent 'C:\project' -Replacement 'new_api' -ExecuteReplace -WhatIf
# Shows: "What if: Performing the operation 'Replace 4 instance(s)' on target 'file.ts'"
# STILL NO FILES WRITTEN!

# Step 4: Execute with confirmation
PS> Invoke-RgFindReplace -Pattern 'old_api' -Parent 'C:\project' -Replacement 'new_api' -ExecuteReplace -Confirm
# Asks: "Are you sure you want to perform this action?" for each file
# User types 'Y' or 'N' for each

# Step 5: Full execute (danger zone!)
PS> Invoke-RgFindReplace -Pattern 'old_api' -Parent 'C:\project' -Replacement 'new_api' -ExecuteReplace
# Actually writes files
```

---

## Should TypeScript Mirror This?

### Option A: Keep Two-Parameter Pattern ✅

```typescript
interface RgReplaceArgs {
  pattern: string;
  replacement: string; // What to replace with
  executeReplace: boolean; // Actually do it
  // ... other args
}

function rgFindReplace(args: RgReplaceArgs): RgReplaceResult {
  const matches = findMatches(args);

  if (args.executeReplace) {
    performReplacements(matches, args.replacement);
  }

  return { matches, replaced: args.executeReplace };
}
```

**Pros**:

- ✅ Mirrors PowerShell API (familiar)
- ✅ Preserves safety pattern
- ✅ Clear intent (preview vs execute)

**Cons**:

- ⚠️ In VS Code context, **Copilot chat tools shouldn't auto-replace files**
- ⚠️ Replacement should go through VS Code's edit APIs (with user approval)
- ⚠️ File writes bypass VS Code's undo stack

### Option B: Separate Functions (Better for TypeScript) ✅✅

```typescript
// Search only
function rgAdvancedSearch(args: RgAdvancedSearchArgs): RgDetailedHit[];

// Generate replacement plan (no file writes)
function rgBuildReplacementPlan(
  hits: RgDetailedHit[],
  replacement: string
): RgReplacementPlan;

interface RgReplacementPlan {
  changes: Array<{
    file: string;
    original: string;
    modified: string;
    affectedLines: number[];
  }>;
  totalMatches: number;
  totalFiles: number;
}
```

**Benefits**:

- ✅ **Separation of concerns**: Search vs. replace planning vs. execution
- ✅ **VS Code integration**: Can feed `RgReplacementPlan` to `replace_string_in_file` tool
- ✅ **User approval**: Copilot can show plan, user approves, then VS Code applies edits
- ✅ **Undo support**: VS Code tracks edits in undo stack
- ✅ **Safe by default**: No function actually writes files directly

### Option C: Hybrid Approach (Best?) 🎯

```typescript
// Core search (always safe)
export function rgAdvancedSearch(args: RgAdvancedSearchArgs): RgDetailedHit[];

// Replacement planning (still safe, no file I/O)
export function rgPlanReplacements(
  hits: RgDetailedHit[],
  replacement: string,
  literal: boolean = false
): RgReplacementPlan;

// VS Code tool integration (for Copilot)
export function rgFindReplaceForCopilot(args: {
  pattern: string;
  cwd: string;
  replacement: string;
  // ... search options
}): {
  matches: RgDetailedHit[];
  plan: RgReplacementPlan;
  // Returns data, Copilot decides whether to execute
};
```

---

## Recommendation for TypeScript Implementation

### Phase 1: Search Only (Current Focus) ✅

```typescript
export function rgAdvancedSearch(args: RgAdvancedSearchArgs): RgDetailedHit[];
```

- **Purpose**: Find matches with rich detail
- **Safety**: Read-only, no file modifications
- **Use case**: Copilot explores codebase

### Phase 2: Replacement Planning (Future) 🔮

```typescript
export function rgPlanReplacements(
  hits: RgDetailedHit[],
  replacement: string,
  options?: { literal?: boolean }
): RgReplacementPlan;
```

- **Purpose**: Generate replacement preview
- **Safety**: Still read-only, computes diffs
- **Use case**: Copilot shows "I would change X to Y in these N files"

### Phase 3: VS Code Integration (Future) 🔮

```typescript
// NOT in toolbelt - in extension.ts as a registered tool
vscode.lm.registerTool("rgFindReplace", {
  invoke: async (options, token) => {
    const hits = rgAdvancedSearch(/* ... */);
    const plan = rgPlanReplacements(hits, replacement);

    // Return plan to Copilot as markdown
    return new vscode.LanguageModelToolResult([
      new vscode.LanguageModelTextPart(formatPlanAsMarkdown(plan)),
    ]);

    // Copilot can then use separate 'replace_string_in_file' tool
    // with user approval for each edit
  },
});
```

---

## Summary: Why Two Parameters in PowerShell?

**Short answer**: To enable **safe preview mode** where you can see what would be replaced without risk.

**Three modes**:

1. No `-Replacement` → Search only
2. `-Replacement 'foo'` → Preview mode (shows what would change)
3. `-Replacement 'foo' -ExecuteReplace` → Destructive mode (actually writes)

**For TypeScript**: We should **separate search from replacement** entirely:

- `rgAdvancedSearch()` - Find matches (Phase 1, implement now)
- `rgPlanReplacements()` - Generate preview (Phase 2, future)
- VS Code tool integration - Let Copilot present plan, user approves (Phase 3, future)

This is **safer** and **more idiomatic** for TypeScript/VS Code extensions than mimicking PowerShell's parameter sets.

---

**Decision**: Implement `rgAdvancedSearch()` now (search only), defer replacement logic to future when we can integrate properly with VS Code's edit APIs.

Sound good?
