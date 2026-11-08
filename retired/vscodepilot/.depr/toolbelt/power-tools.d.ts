/**
 * power-tools.d.ts
 *
 * Type definitions for Power Tools - ripgrep and fd wrappers for code search.
 */

// ============================================================================
// RIPGREP SEARCH
// ============================================================================

/**
 * A single ripgrep search hit
 */
export interface RgHit {
  /** Full path to the file containing the match */
  file: string;

  /** Line number (1-based) */
  line: number;

  /** Column number (1-based) */
  column: number;

  /** The matched line text (trimmed) */
  text: string;
}

/**
 * Arguments for ripgrep search
 */
export interface RgSearchArgs {
  /** Pattern to search for (regex or literal) */
  pattern: string;

  /** Working directory to search in */
  cwd: string;

  /** Optional glob pattern to filter files (e.g., "*.ts") */
  glob?: string;

  /** Maximum number of results to return (default: 200) */
  maxResults?: number;
}

/**
 * Search code using ripgrep with JSON output
 *
 * @param args - Search parameters
 * @returns Array of search hits
 * @throws Error if ripgrep fails with non-zero/non-1 exit code
 */
export function rgSearch(args: RgSearchArgs): RgHit[];

// ============================================================================
// FD FILE LISTING
// ============================================================================

/**
 * Arguments for fd file listing
 */
export interface FdListArgs {
  /** Pattern to match file names against (regex or glob) */
  pattern: string;

  /** Working directory to search in */
  cwd: string;

  /** Maximum number of files to return (default: 500) */
  maxResults?: number;
}

/**
 * List files matching a pattern using fd
 *
 * @param args - File listing parameters
 * @returns Array of file paths (absolute)
 * @throws Error if fd fails with non-zero/non-1 exit code
 */
export function fdList(args: FdListArgs): string[];
