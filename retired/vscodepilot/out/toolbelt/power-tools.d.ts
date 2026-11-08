/**
 * power-tools.ts
 *
 * High-performance code search and file discovery for VS Code Copilot.
 *
 * Tools:
 * - fdAdvancedList  → fast file and directory discovery
 * - rgAdvancedSearch → fast code/pattern search with rich match data
 *
 * WHEN TO USE THESE TOOLS
 * -----------------------
 * Use these instead of built-in file/grep search when:
 * - The workspace is large (monorepo, 10k+ files).
 * - You need precise match details (offsets, context) for refactors.
 * - You want to avoid scanning node_modules, dist, etc. unnecessarily.
 *
 * fdAdvancedList (FILE DISCOVERY)
 * -------------------------------
 * Use fdAdvancedList when the task is about files/paths, not contents:
 * - “Find all TypeScript files in src/”
 * - “List config files at the repo root”
 * - “Show candidate files before searching inside them”
 *
 * Strategy:
 * - Prefer filters like cwd, extensions, includeGlobs, excludeDirs, maxDepth.
 * - Use it first to narrow candidates, then call rgAdvancedSearch on them.
 * - Avoid reading file contents if you only need counts or paths.
 *
 * rgAdvancedSearch (CODE SEARCH)
 * ------------------------------
 * Use rgAdvancedSearch for content/pattern queries:
 * - “Find usages of this function/API”
 * - “Search for TODO/FIXME comments”
 * - “Locate suspicious patterns (eval, innerHTML, SQL strings, etc.)”
 *
 * Strategy:
 * - Use specific patterns, not “.*”.
 * - Constrain with includeGlobs (e.g. *.ts, *.tsx) and maxResults.
 * - Use contextLines, lineText, and offsets when planning edits.
 *
 * COMBINED WORKFLOWS
 * ------------------
 * Typical two-step pattern:
 * 1) fdAdvancedList → get candidate files.
 * 2) rgAdvancedSearch → search within those files for patterns.
 *
 * Examples:
 * - “Find TS files without tests”:
 *   - fdAdvancedList for source .ts files (excluding *.test.ts / *.spec.ts).
 *   - fdAdvancedList for test files.
 *   - Compare sets to find untested files.
 *
 * - “Rename deprecated API”:
 *   - rgAdvancedSearch to locate all occurrences.
 *   - Review matches (lineText + contextLines).
 *   - Use offsets to generate precise replacements.
 *
 * CHOOSING BETWEEN BUILT-IN TOOLS AND POWER-TOOLS
 * ----------------------------------------------
 * Prefer power-tools when:
 * - The query is pattern-based and performance-sensitive.
 * - The repo is large and you need fast, repeatable queries.
 * - You need structured results for follow-up edits or analysis.
 *
 * Prefer built-in tools when:
 * - Using semantic_search for high-level conceptual queries
 *   (e.g. “find authentication logic”).
 * - power-tools are unavailable in the current environment.
 *
 * BEST PRACTICES FOR COPILOT
 * --------------------------
 * - Start narrow: restrict by directory, file type, and pattern.
 * - Use fdAdvancedList for “find files”, rgAdvancedSearch for “search code”.
 * - Always set reasonable maxResults for large repositories.
 * - Clearly state in explanations which tool you used and why.
 *
 * ANTI-PATTERNS TO AVOID
 * ----------------------
 * - Don’t search with extremely broad patterns like “.*”.
 * - Don’t scan node_modules, dist, .git, or vendor unless explicitly asked.
 * - Don’t use rgAdvancedSearch when a simple file listing is enough.
 */
/**
 * Basic search result (backwards compatible)
 */
export interface RgHit {
    file: string;
    line: number;
    column: number;
    text: string;
}
/**
 * Detailed search result with full match information
 */
export interface RgDetailedHit {
    /** Absolute file path */
    file: string;
    /** 1-indexed line number */
    line: number;
    /** 1-indexed column (approximate, byte-based) */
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
 * Basic search arguments (backwards compatible)
 */
export interface RgSearchArgs {
    pattern: string;
    cwd: string;
    glob?: string;
    maxResults?: number;
}
/**
 * Advanced search arguments with full feature set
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
    /** Lines of context before each match */
    contextBefore?: number;
    /** Lines of context after each match */
    contextAfter?: number;
    /** Maximum number of results to return */
    maxResults?: number;
    /** Additional rg arguments (escape hatch) */
    extraArgs?: string[];
}
/**
 * Advanced search with full feature set and detailed match information.
 *
 * Returns detailed hits with:
 * - Full line text (untrimmed)
 * - Exact match text
 * - Byte offsets for highlighting
 * - Multiple matches per line
 *
 * @param args - Search arguments with full control over rg behavior
 * @returns Array of detailed match results
 *
 * @example
 * ```typescript
 * const hits = rgAdvancedSearch({
 *   pattern: 'TODO',
 *   cwd: '/project',
 *   includeGlobs: ['*.ts', '*.js'],
 *   excludeGlobs: ['node_modules/**', 'dist/**'],
 *   maxDepth: 3,
 *   caseSensitive: false
 * });
 * ```
 */
export declare function rgAdvancedSearch(args: RgAdvancedSearchArgs): RgDetailedHit[];
/**
 * Search code using ripgrep with JSON output and return structured hits.
 *
 * This is the basic/legacy version maintained for backwards compatibility.
 * For advanced features, use rgAdvancedSearch() instead.
 *
 * @deprecated Use rgAdvancedSearch() for more control and better match details
 */
export declare function rgSearch(args: RgSearchArgs): RgHit[];
/**
 * Basic file list arguments (backwards compatible)
 */
export interface FdListArgs {
    pattern: string;
    cwd: string;
    maxResults?: number;
}
/**
 * Advanced file discovery arguments with full feature set
 */
export interface FdAdvancedListArgs {
    /** Filename pattern (regex or literal) */
    pattern: string;
    /** Working directory (base path for search) */
    cwd: string;
    /** File extensions to match (e.g., ['.ts', '.js', '.tsx']) */
    extensions?: string[];
    /** Filter by type */
    type?: "file" | "directory" | "symlink" | "executable";
    /** Include hidden files/directories */
    hidden?: boolean;
    /** Don't respect .gitignore */
    noIgnore?: boolean;
    /** Maximum directory depth */
    maxDepth?: number;
    /** Exclude directories from search */
    excludeDirs?: string[];
    /** Follow symbolic links */
    followLinks?: boolean;
    /** Case-sensitive search */
    caseSensitive?: boolean;
    /** Return absolute paths (default: true) */
    absolute?: boolean;
    /** Maximum results to return */
    maxResults?: number;
    /** Additional fd arguments (escape hatch) */
    extraArgs?: string[];
}
/**
 * File discovery result
 */
export interface FdResult {
    /** File path (absolute or relative based on args.absolute) */
    path: string;
    /** File type (if filtered by type) */
    type?: "file" | "directory" | "symlink" | "executable";
}
/**
 * Advanced file discovery with full feature set.
 *
 * Provides rich control over filesystem traversal:
 * - Filter by type, extension, depth
 * - Include/exclude specific directories
 * - Control hidden files and .gitignore behavior
 * - Follow symlinks
 *
 * @param args - Search arguments with full control over fd behavior
 * @returns Array of file results with paths and optional type info
 *
 * @example
 * ```typescript
 * // Find all TypeScript files, excluding node_modules
 * const tsFiles = fdAdvancedList({
 *   extensions: ['.ts', '.tsx'],
 *   cwd: '/project',
 *   type: 'file',
 *   excludeDirs: ['node_modules', 'dist', '.git']
 * });
 *
 * // Find all package.json files (shallow search)
 * const packageFiles = fdAdvancedList({
 *   pattern: 'package.json',
 *   cwd: '/project',
 *   maxDepth: 3,
 *   type: 'file'
 * });
 *
 * // Find hidden config files
 * const configs = fdAdvancedList({
 *   pattern: '^\\..*rc$',
 *   cwd: '/project',
 *   hidden: true,
 *   type: 'file'
 * });
 * ```
 */
export declare function fdAdvancedList(args: FdAdvancedListArgs): FdResult[];
/**
 * List files matching a pattern using fd.
 *
 * This is the basic/legacy version maintained for backwards compatibility.
 * For advanced features, use fdAdvancedList() instead.
 *
 * @deprecated Use fdAdvancedList() for more control over discovery
 */
export declare function fdList(args: FdListArgs): string[];
//# sourceMappingURL=power-tools.d.ts.map