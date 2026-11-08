/**
 * copilot-toolbelt.ts
 *
 * Main export point for all Copilot toolbelt utilities.
 * Consolidates: jso-blackbelt, power-tools, safe-shell
 */

// # Copilot-Toolbelt Modules Overview

// * JSO Blackbelt Tools:
//  * - streamJsonl: Memory-efficient JSONL streaming
//  * - JsonlBinaryIndex: Fast random access with binary indexing
//  * - BloomFilterClient: Probabilistic deduplication
//  * - HashUtils: FNV-1a, SHA256, rolling hashes
//  * - JsonUtils: Canonical JSON, merge, depth calculation
//  * - JsoProcessor: High-level JSONL orchestration
//  *
//  * Power Tools:
//  * - rgSearch: ripgrep pattern search with JSON output
//  * - fdList: fd file listing
//  *
//  * Safe Shell Tools:
//  * - sendToInteractiveShell: Fire-and-forget terminal commands
//  * - readConsoleDump: Read from JSONL console dumps
//  * - getLastCommand: Get most recent command result
//  * - getErrorCommands: Find failed commands
//  *
//  * Tool-Ready Wrappers:
//  * - readJsonlWindow: Paginated JSONL reading
//  * - canonicalJson: Deterministic JSON serialization
//  * - mergeJson: Shallow object merge
//  * - findEventsByHash: Event search by hash
//  * - getRecentSupervision: Recent supervision events
//  */

// ============================================================================
// JSO BLACKBELT - JSONL/JSON Utilities
// ============================================================================

export {
  // Bloom Filters
  BloomFilterClient,
  deduplicateJsonl,
  getHash,
  getRollingHashes,
  // Hashing
  HashUtils,
  JsonlBinaryIndex,
  JsonUtils,

  // High-level Processing
  JsoProcessor,
  splitJsonlWithProcessor,
  // Streaming & Indexing
  streamJsonl,
  type BloomFilter,
  // Types
  type BloomFilterOptions,
  type EncoderOptions,
  type EncoderType,
  type JsonlBinaryIndexOptions,
  type JsonlIndexEntry,
  type JsonlStreamOptions,
  type JsoProcessorConfig,
  type ProcessResult,
  type ShardingOptions,
} from "./jso-blackbelt";

// ============================================================================
// POWER TOOLS - Search & Discovery
// ============================================================================

export {
  fdAdvancedList,
  // Fd file discovery functions
  fdList,
  rgAdvancedSearch,
  // Ripgrep search functions
  rgSearch,
  type FdAdvancedListArgs,
  // Types - Fd
  type FdListArgs,
  type FdResult,
  type RgAdvancedSearchArgs,
  type RgDetailedHit,
  // Types - Ripgrep
  type RgHit,
  type RgSearchArgs,
} from "./power-tools";

// ============================================================================
// PS-LINTER - PowerShell Static Analysis
// ============================================================================

export {
  formatLintResults,
  lintPowerShell,
  type PSLintArgs,
  type PSLintResult,
} from "./linter-ps";

// ============================================================================
// SAFE SHELL - Terminal Commands
// ============================================================================

export {
  getDumpInfo,
  getErrorCommands,
  getLastCommand,
  getRecentConsoleRecords,
  getTodaysDumpPath,
  readConsoleDump,
  sendToInteractiveShell,
  type ConsoleDumpInfo,
  type ConsoleReadArgs,
  type ConsoleRecord,
  type ShellCommandArgs,
  type ShellCommandResult,
} from "./safe-shell";

// ============================================================================
// TOOL-READY WRAPPERS - Tool Registration
// ============================================================================

import { JsonUtils, streamJsonl } from "./jso-blackbelt";

/**
 * Read a window of JSONL records (tool-friendly wrapper)
 *
 * @param filePath - Path to JSONL file
 * @param skip - Number of records to skip (default: 0)
 * @param take - Number of records to take (default: 100)
 * @returns Array of parsed JSON records
 */
export async function readJsonlWindow<T = any>(
  filePath: string,
  skip = 0,
  take = 100
): Promise<T[]> {
  const results: T[] = [];
  for await (const entry of streamJsonl<T>({ filePath, skip, take })) {
    results.push(entry);
  }
  return results;
}

/**
 * Get canonical JSON representation (tool-friendly wrapper)
 *
 * @param obj - Object to canonicalize
 * @returns Deterministic JSON string
 */
export function canonicalJson(obj: any): string {
  return JsonUtils.toCanonical(obj);
}

/**
 * Merge two JSON objects (tool-friendly wrapper)
 *
 * @param a - First object
 * @param b - Second object (takes precedence)
 * @returns Merged object
 */
export function mergeJson(a: any, b: any): any {
  return JsonUtils.merge(a, b);
}

/**
 * Find events by hash in JSONL file
 *
 * @param filePath - Path to JSONL file
 * @param hash - Hash value to search for
 * @returns Array of matching events
 */
export async function findEventsByHash(
  filePath: string,
  hash: string
): Promise<any[]> {
  const allEvents = await readJsonlWindow(filePath, 0, 0); // 0 = no limit
  return allEvents.filter((e) => e.hash === hash);
}

/**
 * Get recent supervision events from session log
 *
 * @param sessionLogPath - Path to session log JSONL file
 * @param maxResults - Maximum number of results (default: 10)
 * @returns Array of recent supervision events
 */
export async function getRecentSupervision(
  sessionLogPath: string,
  maxResults: number = 10
): Promise<any[]> {
  const events = await readJsonlWindow(sessionLogPath, 0, 100);
  return events.filter((e) => e.kind === "supervision").slice(-maxResults);
}

// ============================================================================
// STRUCTURAL LINTER - TypeScript Syntax Validation
// ============================================================================

export {
  detectUnbalancedBraces,
  formatLintResults as formatStructuralLintResults,
  lintTypeScript,
  type LintTypeScriptOptions,
  type StructuralLintResult,
} from "./linter-ts";
