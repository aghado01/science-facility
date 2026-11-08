"use strict";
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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.rgAdvancedSearch = rgAdvancedSearch;
exports.rgSearch = rgSearch;
exports.fdAdvancedList = fdAdvancedList;
exports.fdList = fdList;
const child_process_1 = require("child_process");
const path = __importStar(require("path"));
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
function parseJsonLines(output, debugEnvVar) {
    const results = [];
    for (const line of output.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed)
            continue;
        try {
            const obj = JSON.parse(trimmed);
            results.push(obj);
        }
        catch (err) {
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
function parseNulDelimited(output) {
    return output.split("\0").filter(Boolean);
}
/**
 * Build ripgrep command-line arguments from search options
 */
function buildRgArgs(args) {
    const rgArgs = ["--json"];
    // Boolean flags map
    const flags = {
        "-F": args.literal,
        "--case-sensitive": args.caseSensitive,
        "--hidden": args.hidden,
        "--no-ignore": args.noIgnore,
    };
    for (const [flag, enabled] of Object.entries(flags)) {
        if (enabled)
            rgArgs.push(flag);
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
function isMatchLine(obj) {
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
function rgAdvancedSearch(args) {
    const { cwd, maxResults = 200 } = args;
    const rgArgs = buildRgArgs(args);
    const { stdout, stderr, status } = (0, child_process_1.spawnSync)("rg", rgArgs, {
        cwd,
        encoding: "utf8",
    });
    if (status !== 0 && status !== 1) {
        throw new Error(`rg failed (status ${status}): ${stderr}`);
    }
    const hits = [];
    // Parse JSONL output with error recovery
    const lines = parseJsonLines(stdout, "DEBUG_RG");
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
                if (hits.length >= maxResults)
                    break;
            }
        }
        if (hits.length >= maxResults)
            break;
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
function rgSearch(args) {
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
/**
 * Build fd command-line arguments from search options
 */
function buildFdArgs(args) {
    const fdArgs = [];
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
function fdAdvancedList(args) {
    const fdArgs = buildFdArgs(args);
    const { stdout, stderr, status } = (0, child_process_1.spawnSync)("fd", fdArgs, {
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
function fdList(args) {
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
//# sourceMappingURL=power-tools.js.map