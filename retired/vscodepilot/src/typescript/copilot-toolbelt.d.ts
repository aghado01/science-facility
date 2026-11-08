/**
 * copilot-toolbelt.d.ts
 *
 * Type definitions for the Copilot Toolbelt main export.
 * Consolidates all tool types from jso-blackbelt, power-tools, and safe-shell.
 */

// ============================================================================
// RE-EXPORTS FROM JSO-BLACKBELT
// ============================================================================

// Streaming & Indexing
export { JsonlBinaryIndex, streamJsonl } from './jso-blackbelt';

// Bloom Filters
export { BloomFilterClient } from './jso-blackbelt';

// Hashing
export { HashUtils, JsonUtils } from './jso-blackbelt';

// High-level Processing
export { deduplicateJsonl, getHash, getRollingHashes, JsoProcessor, splitJsonlWithProcessor } from './jso-blackbelt';

// Types
export type {
  BloomFilter, BloomFilterOptions, EncoderOptions, EncoderType, JsonlBinaryIndexOptions,
  JsonlIndexEntry, JsonlStreamOptions, JsoProcessorConfig, ProcessResult, ShardingOptions
} from './jso-blackbelt';

// ============================================================================
// RE-EXPORTS FROM POWER-TOOLS
// ============================================================================

export { fdList, rgSearch } from './power-tools';

export type {
  FdListArgs, RgHit,
  RgSearchArgs
} from './power-tools';

// ============================================================================
// RE-EXPORTS FROM SAFE-SHELL
// ============================================================================

export {
  getDumpInfo, getErrorCommands, getLastCommand,
  getRecentConsoleRecords, getTodaysDumpPath, readConsoleDump, sendToInteractiveShell
} from './safe-shell';

export type {
  ConsoleDumpInfo, ConsoleReadArgs,
  ConsoleRecord, ShellCommandArgs,
  ShellCommandResult
} from './safe-shell';

// ============================================================================
// TOOL-READY WRAPPERS (defined in this module)
// ============================================================================

/**
 * Read a window of JSONL records (tool-friendly wrapper)
 *
 * @param filePath - Path to JSONL file
 * @param skip - Number of records to skip (default: 0)
 * @param take - Number of records to take (default: 100)
 * @returns Promise resolving to array of parsed JSON records
 */
export function readJsonlWindow<T = any>(
  filePath: string,
  skip?: number,
  take?: number
): Promise<T[]>;

/**
 * Get canonical JSON representation (tool-friendly wrapper)
 *
 * @param obj - Object to canonicalize
 * @returns Deterministic JSON string
 */
export function canonicalJson(obj: any): string;

/**
 * Merge two JSON objects (tool-friendly wrapper)
 *
 * @param a - First object
 * @param b - Second object (takes precedence)
 * @returns Merged object
 */
export function mergeJson(a: any, b: any): any;

/**
 * Find events by hash in JSONL file
 *
 * @param filePath - Path to JSONL file
 * @param hash - Hash value to search for
 * @returns Promise resolving to array of matching events
 */
export function findEventsByHash(
  filePath: string,
  hash: string
): Promise<any[]>;

/**
 * Get recent supervision events from session log
 *
 * @param sessionLogPath - Path to session log JSONL file
 * @param maxResults - Maximum number of results (default: 10)
 * @returns Promise resolving to array of recent supervision events
 */
export function getRecentSupervision(
  sessionLogPath: string,
  maxResults?: number
): Promise<any[]>;
