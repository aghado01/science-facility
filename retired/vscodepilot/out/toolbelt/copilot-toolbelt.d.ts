/**
 * copilot-toolbelt.ts
 *
 * Main export point for all Copilot toolbelt utilities.
 * Consolidates: jso-blackbelt, power-tools, safe-shell
 */
export { BloomFilterClient, deduplicateJsonl, getHash, getRollingHashes, HashUtils, JsonlBinaryIndex, JsonUtils, JsoProcessor, splitJsonlWithProcessor, streamJsonl, type BloomFilter, type BloomFilterOptions, type EncoderOptions, type EncoderType, type JsonlBinaryIndexOptions, type JsonlIndexEntry, type JsonlStreamOptions, type JsoProcessorConfig, type ProcessResult, type ShardingOptions, } from "./jso-blackbelt";
export { fdAdvancedList, fdList, rgAdvancedSearch, rgSearch, type FdAdvancedListArgs, type FdListArgs, type FdResult, type RgAdvancedSearchArgs, type RgDetailedHit, type RgHit, type RgSearchArgs, } from "./power-tools";
export { formatLintResults, lintPowerShell, type PSLintArgs, type PSLintResult, } from "./ps-linter";
export { getDumpInfo, getErrorCommands, getLastCommand, getRecentConsoleRecords, getTodaysDumpPath, readConsoleDump, sendToInteractiveShell, type ConsoleDumpInfo, type ConsoleReadArgs, type ConsoleRecord, type ShellCommandArgs, type ShellCommandResult, } from "./safe-shell";
/**
 * Read a window of JSONL records (tool-friendly wrapper)
 *
 * @param filePath - Path to JSONL file
 * @param skip - Number of records to skip (default: 0)
 * @param take - Number of records to take (default: 100)
 * @returns Array of parsed JSON records
 */
export declare function readJsonlWindow<T = any>(filePath: string, skip?: number, take?: number): Promise<T[]>;
/**
 * Get canonical JSON representation (tool-friendly wrapper)
 *
 * @param obj - Object to canonicalize
 * @returns Deterministic JSON string
 */
export declare function canonicalJson(obj: any): string;
/**
 * Merge two JSON objects (tool-friendly wrapper)
 *
 * @param a - First object
 * @param b - Second object (takes precedence)
 * @returns Merged object
 */
export declare function mergeJson(a: any, b: any): any;
/**
 * Find events by hash in JSONL file
 *
 * @param filePath - Path to JSONL file
 * @param hash - Hash value to search for
 * @returns Array of matching events
 */
export declare function findEventsByHash(filePath: string, hash: string): Promise<any[]>;
/**
 * Get recent supervision events from session log
 *
 * @param sessionLogPath - Path to session log JSONL file
 * @param maxResults - Maximum number of results (default: 10)
 * @returns Array of recent supervision events
 */
export declare function getRecentSupervision(sessionLogPath: string, maxResults?: number): Promise<any[]>;
export { detectUnbalancedBraces, formatLintResults as formatStructuralLintResults, lintTypeScript, type LintTypeScriptOptions, type StructuralLintResult, } from "./structural-linter";
//# sourceMappingURL=copilot-toolbelt.d.ts.map