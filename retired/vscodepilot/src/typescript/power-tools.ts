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

import { spawnSync } from "child_process";
import * as path from "path";

// ============================================================================
// JSON/JSONL UTILITIES (Internal Helpers)
// ============================================================================

/**
 * Parse JSONL (JSON Lines) output from CLI tools
 *
 * Handles:
 * - Line splitting (CRLF/LF)
 * - Empty line filtering
 * - Parse error recovery
 * - Optional debug logging
 *
 * @param output - Raw JSONL string from CLI tool
 * @param debugEnvVar - Environment variable name for debug logging (e.g., 'DEBUG_RG')
 * @returns Array of parsed objects
 *
 * @internal Used by rgAdvancedSearch() for parsing rg --json output
 */
function parseJsonLines<T = any>(output: string, debugEnvVar?: string): T[] {
  const results: T[] = [];

  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    try {
      const obj = JSON.parse(trimmed) as T;
      results.push(obj);
    } catch (err) {
      // Optional debug logging via environment variable
      if (debugEnvVar && process.env[debugEnvVar]) {
        console.error(`Failed to parse JSON line: ${trimmed}`, err);
      }
      // Continue parsing remaining lines
    }
  }

  return results;
}

/**
 * Parse NUL-delimited output from CLI tools
 *
 * Use when CLI tool supports -0 or --null flag.
 * Handles filenames with newlines safely.
 *
 * @param output - Raw NUL-delimited string
 * @returns Array of strings (empty strings filtered)
 *
 * @internal Reserved for future use (fd --print0, rg --null)
 */
function parseNulDelimited(output: string): string[] {
  return output.split("\0").filter(Boolean);
}

// ============================================================================
// RIPGREP (RG) - CONTENT SEARCH
// ============================================================================

/**
 * Raw ripgrep JSON match object structure
 * Corresponds to rg --json output format
 */
interface RgJsonLine {
  type: "begin" | "match" | "end" | "context" | "summary";
  data?: any;
}

interface RgJsonMatchData {
  path: { text: string };
  lines: { text: string };
  line_number: number;
  absolute_offset: number;
  submatches: Array<{
    match: { text: string };
    start: number; // byte offset in line
    end: number; // byte offset in line
  }>;
}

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
 * Build ripgrep command-line arguments from search options
 */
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

  // Include globs
  for (const glob of args.includeGlobs ?? []) {
    rgArgs.push("-g", glob);
  }

  // Exclude globs (with negation prefix)
  for (const glob of args.excludeGlobs ?? []) {
    rgArgs.push("--glob", `!${glob}`);
  }

  // Extra args passthrough
  if (args.extraArgs) {
    rgArgs.push(...args.extraArgs);
  }

  // Pattern and path (always last, after --)
  rgArgs.push("--", args.pattern, ".");

  return rgArgs;
}

/**
 * Type guard for ripgrep match lines
 */
function isMatchLine(
  obj: RgJsonLine
): obj is { type: "match"; data: RgJsonMatchData } {
  return obj.type === "match" && obj.data !== undefined;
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
export function rgAdvancedSearch(args: RgAdvancedSearchArgs): RgDetailedHit[] {
  const { cwd, maxResults = 200 } = args;

  const rgArgs = buildRgArgs(args);

  const { stdout, stderr, status } = spawnSync("rg", rgArgs, {
    cwd,
    encoding: "utf8",
  });

  if (status !== 0 && status !== 1) {
    throw new Error(`rg failed (status ${status}): ${stderr}`);
  }

  const hits: RgDetailedHit[] = [];

  // Parse JSONL output with error recovery
  const lines = parseJsonLines<RgJsonLine>(stdout, "DEBUG_RG");

  for (const obj of lines) {
    if (isMatchLine(obj)) {
      const relativePath = obj.data.path.text;
      const absolutePath = path.resolve(cwd, relativePath);
      const lineText = obj.data.lines.text;
      const lineNumber = obj.data.line_number;

      // Process each submatch (multiple matches per line)
      for (const submatch of obj.data.submatches ?? []) {
        hits.push({
          file: absolutePath,
          line: lineNumber,
          column: submatch.start + 1, // 1-indexed column
          lineText: lineText,
          matchText: submatch.match.text,
          startOffset: submatch.start,
          endOffset: submatch.end,
        });

        if (hits.length >= maxResults) break;
      }
    }

    if (hits.length >= maxResults) break;
  }

  return hits;
}

/**
 * Search code using ripgrep with JSON output and return structured hits.
 *
 * This is the basic/legacy version maintained for backwards compatibility.
 * For advanced features, use rgAdvancedSearch() instead.
 *
 * @deprecated Use rgAdvancedSearch() for more control and better match details
 */
export function rgSearch(args: RgSearchArgs): RgHit[] {
  // Convert to advanced args and call new implementation
  const detailedHits = rgAdvancedSearch({
    pattern: args.pattern,
    cwd: args.cwd,
    includeGlobs: args.glob ? [args.glob] : undefined,
    maxResults: args.maxResults,
  });

  // Convert detailed hits to basic format (with trimmed text for backwards compatibility)
  return detailedHits.map((hit) => ({
    file: hit.file,
    line: hit.line,
    column: hit.column,
    text: hit.lineText.trim(),
  }));
}

// ============================================================================
// FD - FILESYSTEM SEARCH
// ============================================================================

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
 * Build fd command-line arguments from search options
 */
function buildFdArgs(args: FdAdvancedListArgs): string[] {
  const fdArgs: string[] = [];

  // Type filtering
  if (args.type) {
    fdArgs.push("--type", args.type);
  }

  // Boolean flags
  if (args.hidden) {
    fdArgs.push("--hidden");
  }

  if (args.noIgnore) {
    fdArgs.push("--no-ignore");
  }

  if (args.followLinks) {
    fdArgs.push("--follow");
  }

  if (args.caseSensitive) {
    fdArgs.push("--case-sensitive");
  }

  if (args.absolute ?? true) {
    fdArgs.push("--absolute-path");
  }

  // Max depth
  if (args.maxDepth !== undefined) {
    fdArgs.push("--max-depth", args.maxDepth.toString());
  }

  // Exclude directories
  for (const dir of args.excludeDirs ?? []) {
    fdArgs.push("--exclude", dir);
  }

  // Extension filtering
  if (args.extensions && args.extensions.length > 0) {
    for (const ext of args.extensions) {
      // Remove leading dot if present
      const cleanExt = ext.replace(/^\./, "");
      fdArgs.push("--extension", cleanExt);
    }
  }

  // Extra args passthrough
  if (args.extraArgs) {
    fdArgs.push(...args.extraArgs);
  }

  // Pattern and search path
  fdArgs.push(args.pattern, ".");

  return fdArgs;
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
export function fdAdvancedList(args: FdAdvancedListArgs): FdResult[] {
  const fdArgs = buildFdArgs(args);

  const { stdout, stderr, status } = spawnSync("fd", fdArgs, {
    cwd: args.cwd,
    encoding: "utf8",
  });

  if (status !== 0 && status !== 1) {
    throw new Error(`fd failed (status ${status}): ${stderr}`);
  }

  const maxResults = args.maxResults ?? 500;
  const files = stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(0, maxResults)
    .map((p) => ({
      path: p,
      type: args.type, // Known from filter if specified
    }));

  return files;
}

/**
 * List files matching a pattern using fd.
 *
 * This is the basic/legacy version maintained for backwards compatibility.
 * For advanced features, use fdAdvancedList() instead.
 *
 * @deprecated Use fdAdvancedList() for more control over discovery
 */
export function fdList(args: FdListArgs): string[] {
  // Convert to advanced args and call new implementation
  const results = fdAdvancedList({
    pattern: args.pattern,
    cwd: args.cwd,
    maxResults: args.maxResults,
    type: "file", // Default to files only for backwards compatibility
    absolute: false, // Original used relative paths
  });

  // Convert to simple string array and make paths absolute (original behavior)
  return results.map((r) => path.join(args.cwd, r.path));
}
