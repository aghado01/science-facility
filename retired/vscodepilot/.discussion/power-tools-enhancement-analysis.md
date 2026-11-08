# Power-Tools Enhancement Analysis

## Current State

`power-tools.ts` provides:

- **`rgSearch()`** - Basic ripgrep search with JSON output, returns `RgHit[]`
- **`fdList()`** - Basic fd file listing, returns `string[]`

Both are **pure TypeScript** wrappers around CLI tools (no PowerShell dependencies).

## Proposed Additions

### 1. `Invoke-RgFzf.ps1` - Interactive Search with Preview

**What it does**:

```powershell
# Runs ripgrep → pipes to fzf with bat preview
rg --column --line-number --no-heading --color=always --glob '$FileGlob' '$Pattern' $Path |
  fzf --ansi --preview 'bat --style=numbers --color=always --line-range=:500 {1}'
```

**Use case**: Interactive file exploration and navigation

**Analysis**:

- ❌ **Not suitable for extension** - requires interactive terminal (fzf)
- ❌ **User-specific tool** - fzf and bat are not typically bundled
- ❌ **VS Code has native fuzzy search** - Ctrl+P, Ctrl+Shift+F already exist
- ✅ **Keep as separate utility** for command-line workflows

**Verdict**: **DO NOT vendor** - This is a great personal productivity script but:

1. VS Code extensions can't spawn interactive terminal UIs
2. Copilot Chat doesn't need interactive selection (it processes results programmatically)
3. Adds external dependencies (fzf, bat)

---

### 2. `find-replace-rg.psm1` - Advanced Search and Replace

**What it does**:

```powershell
# Search with detailed match info
Invoke-RgFindReplace -Pattern 'old_module' -Parent 'C:\proj' -FileGlobs '.js','.ts'

# Replace with dry-run
Invoke-RgFindReplace -Pattern 'old_module' -Replacement 'new_module' -ExecuteReplace -WhatIf

# Literal replacement
Invoke-RgFindReplace -Pattern 'foo-bar' -Literal -Replacement 'foo_bar' -ExecuteReplace
```

**Features**:

- Uses `rg --json` for precise match parsing
- Per-instance match reporting (file, line, column, match text)
- File globbing and exclusions
- Literal vs regex patterns
- Dry-run support (`-WhatIf`)
- Bulk replacement across matched files
- Supports hidden files, case sensitivity, max depth

**Analysis**:

**Pros** ✅:

1. **Powerful replacement logic** - More sophisticated than current `rgSearch()`
2. **Dry-run capability** - Safe to preview before replacing
3. **Better match detail** - Returns line text, match text, column info
4. **File filtering** - Include/exclude globs
5. **ShouldProcess support** - PowerShell best practices

**Cons** ❌:

1. **PowerShell dependency** - Would require PowerShell bridge (adds complexity)
2. **Replacement is destructive** - File writes are risky in automated contexts
3. **Current TypeScript version works** - `rgSearch()` already provides structured output
4. **Copilot shouldn't auto-replace** - Replacements should go through user approval via edit tools

**Alternative Approach** 🤔:
Instead of vendoring the PowerShell module, **enhance the TypeScript `rgSearch()` function** with features inspired by this:

```typescript
export interface RgSearchArgs {
  pattern: string;
  cwd: string;
  glob?: string;
  excludeGlob?: string[]; // NEW
  maxResults?: number;
  literal?: boolean; // NEW: -F flag
  caseSensitive?: boolean; // NEW
  hidden?: boolean; // NEW
  noIgnore?: boolean; // NEW (search .gitignore'd files)
  maxDepth?: number; // NEW
}

export interface RgHit {
  file: string;
  line: number;
  column: number;
  text: string; // full line text
  matchText: string; // NEW: just the matched portion
}
```

This would:

- ✅ Keep pure TypeScript (no PowerShell bridge)
- ✅ Add the useful search features
- ❌ Skip the dangerous replacement logic (use VS Code's `replace_string_in_file` tool instead)

---

## Recommendations

### 1. `Invoke-RgFzf.ps1`

**Decision**: ❌ **Do NOT vendor**

**Reasoning**:

- Interactive tools don't fit extension/chat tool model
- VS Code has native equivalents
- External dependencies (fzf, bat)

**Action**: Keep as standalone utility in `shared/utils/` for personal use

---

### 2. `find-replace-rg.psm1`

**Decision**: 🤔 **Partially inspire TypeScript enhancements, don't vendor directly**

**Reasoning**:

- PowerShell bridge adds complexity
- Replacement logic too dangerous for automated chat tools
- Search features are valuable but better implemented in TypeScript

**Action**: Enhance `power-tools.ts` with inspired features:

#### Add to `power-tools.ts`:

```typescript
export interface RgAdvancedSearchArgs extends RgSearchArgs {
  excludeGlobs?: string[];
  literal?: boolean;
  caseSensitive?: boolean;
  hidden?: boolean;
  noIgnore?: boolean;
  maxDepth?: number;
  context?: number; // lines of context around match
}

export interface RgDetailedHit extends RgHit {
  matchText: string; // extracted match portion
  lineText: string; // full line (rename from 'text')
  startOffset: number; // start position in line
  endOffset: number; // end position in line
}

export function rgAdvancedSearch(args: RgAdvancedSearchArgs): RgDetailedHit[] {
  // Implementation using --json output
  // Parse submatches to extract match text
  // Support all the advanced flags
}
```

#### Benefits:

- ✅ Pure TypeScript (no PowerShell bridge)
- ✅ No destructive file operations
- ✅ Better match detail
- ✅ More flexible filtering
- ✅ Consistent with existing architecture

---

## Implementation Plan

### Phase 1: Enhance `rgSearch()` ⏳

1. Add optional parameters inspired by `find-replace-rg.psm1`:
   - `literal`, `caseSensitive`, `hidden`, `noIgnore`, `maxDepth`
   - `excludeGlobs` array
2. Parse `submatches` array from `rg --json` to extract:
   - Exact match text
   - Start/end offsets
3. Return enhanced `RgDetailedHit` objects

### Phase 2: Add Find-Replace Tool (Future) ⏳

If replacement is needed:

1. Create `rgFindReplaceTool()` as a **separate VS Code chat tool**
2. Uses `rgAdvancedSearch()` to find matches
3. Returns replacement plan as markdown for user review
4. User must explicitly approve via Copilot UI
5. Executes replacements using VS Code's `replace_string_in_file` tool (safer)

### Phase 3: Documentation 📝

1. Update `power-tools.ts` JSDoc
2. Add examples to `README.md`
3. Register new tool in `extension.ts` if created

---

## Conclusion

### Vendor These?

- **`Invoke-RgFzf.ps1`**: ❌ No - Keep as personal utility
- **`find-replace-rg.psm1`**: ❌ No - Use as inspiration, implement in TypeScript

### Why Not Vendor?

1. **Architecture principle**: "Direct invocation = Vendored" (see `ARCHITECTURE.md`)
   - These aren't invoked by extension (yet)
   - If we implement TS versions, no PowerShell bridge needed
2. **Copilot safety**: Automated replacements are dangerous
3. **User experience**: VS Code already has replace tools
4. **Simplicity**: Pure TypeScript is easier to maintain

### What To Do Instead?

1. ✅ **Enhance existing `rgSearch()`** with advanced flags
2. ✅ **Parse match details** from `rg --json` output
3. ✅ **Keep replacement logic separate** and user-approved
4. ✅ **Maintain pure TypeScript** implementation

---

**Next Action**: Would you like me to implement the enhanced `rgAdvancedSearch()` function in `power-tools.ts`?
