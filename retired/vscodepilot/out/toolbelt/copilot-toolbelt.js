"use strict";
/**
 * copilot-toolbelt.ts
 *
 * Main export point for all Copilot toolbelt utilities.
 * Consolidates: jso-blackbelt, power-tools, safe-shell
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.lintTypeScript = exports.formatStructuralLintResults = exports.detectUnbalancedBraces = exports.sendToInteractiveShell = exports.readConsoleDump = exports.getTodaysDumpPath = exports.getRecentConsoleRecords = exports.getLastCommand = exports.getErrorCommands = exports.getDumpInfo = exports.lintPowerShell = exports.formatLintResults = exports.rgSearch = exports.rgAdvancedSearch = exports.fdList = exports.fdAdvancedList = exports.streamJsonl = exports.splitJsonlWithProcessor = exports.JsoProcessor = exports.JsonUtils = exports.JsonlBinaryIndex = exports.HashUtils = exports.getRollingHashes = exports.getHash = exports.deduplicateJsonl = exports.BloomFilterClient = void 0;
exports.readJsonlWindow = readJsonlWindow;
exports.canonicalJson = canonicalJson;
exports.mergeJson = mergeJson;
exports.findEventsByHash = findEventsByHash;
exports.getRecentSupervision = getRecentSupervision;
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
var jso_blackbelt_1 = require("./jso-blackbelt");
// Bloom Filters
Object.defineProperty(exports, "BloomFilterClient", { enumerable: true, get: function () { return jso_blackbelt_1.BloomFilterClient; } });
Object.defineProperty(exports, "deduplicateJsonl", { enumerable: true, get: function () { return jso_blackbelt_1.deduplicateJsonl; } });
Object.defineProperty(exports, "getHash", { enumerable: true, get: function () { return jso_blackbelt_1.getHash; } });
Object.defineProperty(exports, "getRollingHashes", { enumerable: true, get: function () { return jso_blackbelt_1.getRollingHashes; } });
// Hashing
Object.defineProperty(exports, "HashUtils", { enumerable: true, get: function () { return jso_blackbelt_1.HashUtils; } });
Object.defineProperty(exports, "JsonlBinaryIndex", { enumerable: true, get: function () { return jso_blackbelt_1.JsonlBinaryIndex; } });
Object.defineProperty(exports, "JsonUtils", { enumerable: true, get: function () { return jso_blackbelt_1.JsonUtils; } });
// High-level Processing
Object.defineProperty(exports, "JsoProcessor", { enumerable: true, get: function () { return jso_blackbelt_1.JsoProcessor; } });
Object.defineProperty(exports, "splitJsonlWithProcessor", { enumerable: true, get: function () { return jso_blackbelt_1.splitJsonlWithProcessor; } });
// Streaming & Indexing
Object.defineProperty(exports, "streamJsonl", { enumerable: true, get: function () { return jso_blackbelt_1.streamJsonl; } });
// ============================================================================
// POWER TOOLS - Search & Discovery
// ============================================================================
var power_tools_1 = require("./power-tools");
Object.defineProperty(exports, "fdAdvancedList", { enumerable: true, get: function () { return power_tools_1.fdAdvancedList; } });
// Fd file discovery functions
Object.defineProperty(exports, "fdList", { enumerable: true, get: function () { return power_tools_1.fdList; } });
Object.defineProperty(exports, "rgAdvancedSearch", { enumerable: true, get: function () { return power_tools_1.rgAdvancedSearch; } });
// Ripgrep search functions
Object.defineProperty(exports, "rgSearch", { enumerable: true, get: function () { return power_tools_1.rgSearch; } });
// ============================================================================
// PS-LINTER - PowerShell Static Analysis
// ============================================================================
var ps_linter_1 = require("./ps-linter");
Object.defineProperty(exports, "formatLintResults", { enumerable: true, get: function () { return ps_linter_1.formatLintResults; } });
Object.defineProperty(exports, "lintPowerShell", { enumerable: true, get: function () { return ps_linter_1.lintPowerShell; } });
// ============================================================================
// SAFE SHELL - Terminal Commands
// ============================================================================
var safe_shell_1 = require("./safe-shell");
Object.defineProperty(exports, "getDumpInfo", { enumerable: true, get: function () { return safe_shell_1.getDumpInfo; } });
Object.defineProperty(exports, "getErrorCommands", { enumerable: true, get: function () { return safe_shell_1.getErrorCommands; } });
Object.defineProperty(exports, "getLastCommand", { enumerable: true, get: function () { return safe_shell_1.getLastCommand; } });
Object.defineProperty(exports, "getRecentConsoleRecords", { enumerable: true, get: function () { return safe_shell_1.getRecentConsoleRecords; } });
Object.defineProperty(exports, "getTodaysDumpPath", { enumerable: true, get: function () { return safe_shell_1.getTodaysDumpPath; } });
Object.defineProperty(exports, "readConsoleDump", { enumerable: true, get: function () { return safe_shell_1.readConsoleDump; } });
Object.defineProperty(exports, "sendToInteractiveShell", { enumerable: true, get: function () { return safe_shell_1.sendToInteractiveShell; } });
// ============================================================================
// TOOL-READY WRAPPERS - Tool Registration
// ============================================================================
const jso_blackbelt_2 = require("./jso-blackbelt");
/**
 * Read a window of JSONL records (tool-friendly wrapper)
 *
 * @param filePath - Path to JSONL file
 * @param skip - Number of records to skip (default: 0)
 * @param take - Number of records to take (default: 100)
 * @returns Array of parsed JSON records
 */
async function readJsonlWindow(filePath, skip = 0, take = 100) {
    const results = [];
    for await (const entry of (0, jso_blackbelt_2.streamJsonl)({ filePath, skip, take })) {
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
function canonicalJson(obj) {
    return jso_blackbelt_2.JsonUtils.toCanonical(obj);
}
/**
 * Merge two JSON objects (tool-friendly wrapper)
 *
 * @param a - First object
 * @param b - Second object (takes precedence)
 * @returns Merged object
 */
function mergeJson(a, b) {
    return jso_blackbelt_2.JsonUtils.merge(a, b);
}
/**
 * Find events by hash in JSONL file
 *
 * @param filePath - Path to JSONL file
 * @param hash - Hash value to search for
 * @returns Array of matching events
 */
async function findEventsByHash(filePath, hash) {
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
async function getRecentSupervision(sessionLogPath, maxResults = 10) {
    const events = await readJsonlWindow(sessionLogPath, 0, 100);
    return events.filter((e) => e.kind === "supervision").slice(-maxResults);
}
// ============================================================================
// STRUCTURAL LINTER - TypeScript Syntax Validation
// ============================================================================
var structural_linter_1 = require("./structural-linter");
Object.defineProperty(exports, "detectUnbalancedBraces", { enumerable: true, get: function () { return structural_linter_1.detectUnbalancedBraces; } });
Object.defineProperty(exports, "formatStructuralLintResults", { enumerable: true, get: function () { return structural_linter_1.formatLintResults; } });
Object.defineProperty(exports, "lintTypeScript", { enumerable: true, get: function () { return structural_linter_1.lintTypeScript; } });
//# sourceMappingURL=copilot-toolbelt.js.map