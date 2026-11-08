# Filesystem Search Analysis

## Current Tools

### 1. `fdList()` - Filename Pattern Search (Already Exists!)

```typescript
export function fdList(args: FdListArgs): string[] {
  const { pattern, cwd, maxResults = 500 } = args;
  // Uses 'fd' CLI tool for fast file discovery
}
```

**What it does**:

- Searches for files by **filename pattern**
- Uses `fd` (modern replacement for `find`)
- Returns list of matching file paths

**Example**:

```typescript
// Find all TypeScript files
fdList({ pattern: ".ts$", cwd: "/project" });
// Returns: ['/project/src/foo.ts', '/project/test/bar.ts', ...]

// Find all package.json files
fdList({ pattern: "package.json", cwd: "/project" });
// Returns: ['/project/package.json', '/project/subdir/package.json', ...]
```

### 2. `rgSearch()` / `rgAdvancedSearch()` - Content Search

```typescript
export function rgSearch(args: RgSearchArgs): RgHit[] {
  // Searches for text INSIDE files
  // Returns matches with line numbers, content
}
```

**What it does**:

- Searches for **content patterns** inside files
- Returns matches with line/column info

---

## Can ripgrep Search Filenames?

**Short answer**: Yes, but it's awkward and not its primary purpose.

### Ripgrep Filename Flags

```bash
# Search filenames only (not content)
rg --files | rg 'pattern'

# List all files matching glob
rg --files -g '*.ts'

# Combine: files with both name and content criteria
rg --files -g '*test*' | xargs rg 'describe'
```

**Problems with using rg for filename search**:

- ❌ Two-step process (`--files` + pipe)
- ❌ Less ergonomic than `fd`
- ❌ Slower for pure filename search
- ❌ Not its intended use case

---

## Tool Comparison

| Tool     | Purpose              | Speed       | Output        | Best For                        |
| -------- | -------------------- | ----------- | ------------- | ------------------------------- |
| **fd**   | Filename search      | ⚡⚡⚡ Fast | File paths    | Finding files by name/extension |
| **rg**   | Content search       | ⚡⚡ Fast   | Match details | Finding text inside files       |
| **find** | Filesystem traversal | ⚡ Slow     | File paths    | Complex filesystem queries      |

---

## Current Capabilities vs Needs

### Already Supported ✅

#### 1. Find Files by Name Pattern

```typescript
fdList({
  pattern: "package.json", // literal filename
  cwd: "/project",
});
```

#### 2. Find Files by Extension

```typescript
fdList({
  pattern: "\\.ts$", // regex: ends with .ts
  cwd: "/project",
});
```

#### 3. Find Files with Name Pattern

```typescript
fdList({
  pattern: "test.*\\.ts$", // test files
  cwd: "/project",
});
```

### Missing Enhancements ⚠️

#### 1. Type/Directory Filtering

```typescript
// Current: limited control
fdList({ pattern: ".ts$", cwd: "/project" });

// Wanted: filter by type
fdList({
  pattern: ".ts$",
  cwd: "/project",
  type: "file", // NEW: only files, not directories
  excludeDirs: ["node_modules", ".git"], // NEW
});
```

#### 2. Extension Filtering

```typescript
// Current: regex patterns
fdList({ pattern: "\\.ts$", cwd: "/project" });

// Wanted: simpler extension array
fdList({
  extensions: [".ts", ".tsx"], // NEW: simpler than regex
  cwd: "/project",
});
```

#### 3. Hidden Files

```typescript
// Current: fd respects .gitignore by default
fdList({ pattern: ".env", cwd: "/project" }); // might not find hidden

// Wanted: explicit control
fdList({
  pattern: ".env",
  cwd: "/project",
  hidden: true, // NEW: include hidden files
  noIgnore: true, // NEW: ignore .gitignore
});
```

#### 4. Max Depth

```typescript
// Current: searches entire tree
fdList({ pattern: "package.json", cwd: "/project" });

// Wanted: limit depth
fdList({
  pattern: "package.json",
  cwd: "/project",
  maxDepth: 2, // NEW: only search 2 levels deep
});
```

---

## Recommendation: Enhance `fdList()`

Instead of creating a separate helper, **enhance the existing `fdList()` function**:

### Enhanced Interface

```typescript
export interface FdAdvancedListArgs {
  /** Filename pattern (regex or literal) */
  pattern: string;

  /** Working directory (base path for search) */
  cwd: string;

  /** File extensions to match (simpler than regex) */
  extensions?: string[]; // ['.ts', '.js']

  /** Filter by type */
  type?: "file" | "directory" | "symlink";

  /** Include hidden files/directories */
  hidden?: boolean;

  /** Don't respect .gitignore */
  noIgnore?: boolean;

  /** Maximum directory depth */
  maxDepth?: number;

  /** Exclude directories from search */
  excludeDirs?: string[]; // ['node_modules', 'dist', '.git']

  /** Follow symbolic links */
  followLinks?: boolean;

  /** Case-sensitive search */
  caseSensitive?: boolean;

  /** Maximum results to return */
  maxResults?: number;

  /** Return absolute paths (default: true) */
  absolute?: boolean;

  /** Additional fd arguments (escape hatch) */
  extraArgs?: string[];
}

export interface FdResult {
  /** File path (absolute or relative based on args.absolute) */
  path: string;

  /** File type (if available from fd --type output) */
  type?: "file" | "directory" | "symlink";
}
```

### Enhanced Function

```typescript
export function fdAdvancedList(args: FdAdvancedListArgs): FdResult[] {
  const fdArgs: string[] = [];

  // Type filtering
  if (args.type) {
    fdArgs.push("--type", args.type);
  }

  // Hidden files
  if (args.hidden) {
    fdArgs.push("--hidden");
  }

  // Ignore .gitignore
  if (args.noIgnore) {
    fdArgs.push("--no-ignore");
  }

  // Max depth
  if (args.maxDepth !== undefined) {
    fdArgs.push("--max-depth", args.maxDepth.toString());
  }

  // Exclude directories
  for (const dir of args.excludeDirs ?? []) {
    fdArgs.push("--exclude", dir);
  }

  // Follow symlinks
  if (args.followLinks) {
    fdArgs.push("--follow");
  }

  // Case sensitivity
  if (args.caseSensitive) {
    fdArgs.push("--case-sensitive");
  }

  // Absolute paths
  if (args.absolute ?? true) {
    fdArgs.push("--absolute-path");
  }

  // Extension filtering (convert to pattern)
  if (args.extensions && args.extensions.length > 0) {
    // fd can use --extension flag
    for (const ext of args.extensions) {
      fdArgs.push("--extension", ext.replace(/^\./, "")); // remove leading dot
    }
  }

  // Extra args
  if (args.extraArgs) {
    fdArgs.push(...args.extraArgs);
  }

  // Pattern and search path
  fdArgs.push(args.pattern, ".");

  // Execute fd
  const { stdout, stderr, status } = spawnSync("fd", fdArgs, {
    cwd: args.cwd,
    encoding: "utf8",
  });

  if (status !== 0 && status !== 1) {
    throw new Error(`fd failed (status ${status}): ${stderr}`);
  }

  // Parse results
  const files = stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(0, args.maxResults ?? 500)
    .map((p) => ({
      path: p,
      type: args.type, // known from filter
    }));

  return files;
}
```

### Backwards Compatibility

Keep the simple version as a wrapper:

```typescript
export function fdList(args: FdListArgs): string[] {
  const results = fdAdvancedList({
    pattern: args.pattern,
    cwd: args.cwd,
    maxResults: args.maxResults,
    type: "file", // default to files only
  });

  return results.map((r) => r.path);
}
```

---

## Usage Examples

### 1. Find All TypeScript Files

```typescript
fdAdvancedList({
  extensions: [".ts", ".tsx"],
  cwd: "/project",
  type: "file",
  excludeDirs: ["node_modules", "dist"],
});
```

### 2. Find All package.json Files (Shallow)

```typescript
fdAdvancedList({
  pattern: "package.json",
  cwd: "/project",
  maxDepth: 3,
  type: "file",
});
```

### 3. Find Hidden Config Files

```typescript
fdAdvancedList({
  pattern: "^\\..*rc$", // .eslintrc, .prettierrc, etc.
  cwd: "/project",
  hidden: true,
  type: "file",
});
```

### 4. Find Test Directories

```typescript
fdAdvancedList({
  pattern: "test|spec",
  cwd: "/project",
  type: "directory",
  maxDepth: 2,
});
```

### 5. Find All Source Files (Multiple Extensions)

```typescript
fdAdvancedList({
  extensions: [".ts", ".tsx", ".js", ".jsx"],
  cwd: "/project",
  excludeDirs: ["node_modules", ".git", "dist", "coverage"],
});
```

---

## Alternative: Separate Simple Helper?

If you want a **dead-simple** filename-only searcher:

```typescript
export function findFilesByName(
  filename: string,
  cwd: string,
  options?: {
    maxDepth?: number;
    includeHidden?: boolean;
  }
): string[] {
  return fdAdvancedList({
    pattern: filename,
    cwd,
    maxDepth: options?.maxDepth,
    hidden: options?.includeHidden,
    type: "file",
    excludeDirs: ["node_modules", ".git"],
  }).map((r) => r.path);
}

// Usage
findFilesByName("package.json", "/project");
findFilesByName(".env", "/project", { includeHidden: true });
```

**Benefits**:

- ✅ Simpler API for common case
- ✅ Sensible defaults (exclude node_modules, etc.)
- ✅ Clear intent from function name

---

## Recommendation

### Phase 1: Enhance `fdList()` ✅

- Add `fdAdvancedList()` with all the flags
- Keep `fdList()` as simple wrapper for backwards compatibility
- Covers 95% of filesystem search needs

### Phase 2: Add Convenience Helpers (Optional) 🤔

```typescript
export function findFilesByName(filename: string, cwd: string): string[];
export function findFilesByExtension(
  extensions: string[],
  cwd: string
): string[];
export function findDirectoriesByName(dirname: string, cwd: string): string[];
```

### Phase 3: Integration with rgAdvancedSearch() 🎯

```typescript
// Combined workflow: find files, then search content
const tsFiles = fdAdvancedList({
  extensions: [".ts"],
  cwd: "/project",
});

const matches = rgAdvancedSearch({
  pattern: "TODO",
  cwd: "/project",
  includeGlobs: tsFiles.map((f) => path.basename(f)),
});
```

---

## Answer to Your Question

**Can rgSearch do filename search?**

- Technically yes (`rg --files -g pattern`)
- But it's awkward and not its strength

**Should we use a separate helper?**

- **No need!** `fdList()` already exists
- **Better approach**: Enhance `fdList()` → `fdAdvancedList()`
- **Optional**: Add simple wrappers like `findFilesByName()` for convenience

**Decision**: Enhance existing `fdList()` with advanced options rather than creating a separate tool.

Want me to implement `fdAdvancedList()` alongside `rgAdvancedSearch()`?
