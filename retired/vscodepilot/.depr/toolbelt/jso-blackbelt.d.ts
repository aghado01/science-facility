/**
 * jso-blackbelt.d.ts
 *
 * Type definitions for JSO Blackbelt - TypeScript wrapper for jso-engine.
 * Provides type-safe access to JSONL primitives, bloom filters, hashing, and orchestration.
 */

// ============================================================================
// POWERSHELL BRIDGE
// ============================================================================

export interface PowerShellResult<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  stderr?: string;
}

// ============================================================================
// BLOOM FILTER (Deduplication)
// ============================================================================

export interface BloomFilterOptions {
  expectedItems: number;
  falsePositiveRate?: number;
}

export interface BloomFilter {
  size: number;
  hashCount: number;
  itemCount: number;
  expectedItems: number;
  falsePositiveRate: number;
  _psState?: string;
}

export class BloomFilterClient {
  constructor(options: BloomFilterOptions);

  /**
   * Add item to bloom filter
   */
  add(item: string): void;

  /**
   * Test if item might be in filter (no false negatives)
   */
  test(item: string): boolean;

  /**
   * Get filter statistics
   */
  getStats(): {
    size: number;
    hashCount: number;
    itemCount: number;
    expectedItems: number;
    falsePositiveRate: number;
  };
}

// ============================================================================
// JSONL STREAMING (Memory-Efficient)
// ============================================================================

export interface JsonlStreamOptions {
  filePath: string;
  skip?: number;
  take?: number;
}

/**
 * Stream JSONL file with constant memory usage
 *
 * @param options - Streaming options
 * @returns AsyncGenerator yielding parsed JSON entries
 */
export function streamJsonl<T = any>(
  options: JsonlStreamOptions
): AsyncGenerator<T, void, unknown>;

// ============================================================================
// BINARY INDEXING (Fast Random Access)
// ============================================================================

export interface JsonlIndexEntry {
  lineNumber: number;
  byteOffset: number;
}

export interface JsonlBinaryIndexOptions {
  jsonlPath: string;
  indexPath?: string;
}

export class JsonlBinaryIndex {
  constructor(options: JsonlBinaryIndexOptions);

  /**
   * Build binary index file (one-time operation)
   */
  build(): Promise<void>;

  /**
   * Read entry by line number (0-based)
   */
  readByIndex<T = any>(lineIndex: number): Promise<T>;

  /**
   * Check if index exists
   */
  exists(): boolean;
}

// ============================================================================
// HASHING (Content Addressing)
// ============================================================================

export class HashUtils {
  /**
   * Get FNV-1a path hash (deterministic)
   */
  static getPathHash(filePath: string): string;

  /**
   * Get SHA256 file hash
   */
  static getFileSha256(filePath: string): string;

  /**
   * Get rolling content hash with boundaries
   */
  static getContentHash(content: string): {
    hash: number;
    boundaries: number[];
    chunkCount: number;
  };
}

// ============================================================================
// JSON UTILITIES
// ============================================================================

export class JsonUtils {
  /**
   * Convert to canonical JSON (deterministic serialization)
   */
  static toCanonical(obj: any): string;

  /**
   * Merge JSON objects (shallow merge, right precedence)
   */
  static merge<T = any>(...objects: any[]): T;

  /**
   * Get JSON nesting depth
   */
  static getDepth(obj: any): number;
}

// ============================================================================
// JSO-SCRIPTS ORCHESTRATOR (High-Level Operations)
// ============================================================================

export type EncoderType =
  | "Identity"
  | "Minifier"
  | "Canonical"
  | "WhitespaceCompact"
  | "Preprocess"
  | "JsonPath"
  | "Tabular"
  | "Custom";

export interface EncoderOptions {
  mode?: "minimal" | "standard" | "aggressive";
  profile?: "lossless" | "conservative" | "compact";
  zoneAware?: boolean;
  groupNewlines?: boolean;
  groupTabs?: boolean;
  mapSingleSpaces?: boolean;
  compactFields?: string[];
  jsonPath?: string;
  tableColumns?: string[];
  autoDiscoverColumns?: boolean;
}

export interface JsoProcessorConfig {
  jsonDepth?: number;
  strictClean?: boolean;
  postMinify?: boolean;
  sortOutput?: boolean;
  useParallelism?: boolean;
  parallelThrottle?: number;
  bufferSize?: number;
  showProgress?: boolean;
  enableDeduplication?: boolean;
  deduplicationKeyPath?: string;
  falsePositiveRate?: number;
}

export interface ShardingOptions {
  recordsPerFile: number;
  namingPattern?: string;
}

export interface ProcessResult<T = any> {
  processed: T[];
  failed: any[];
  stats: {
    totalFiles: number;
    successful: number;
    failed: number;
    processingTime: number;
  };
}

/**
 * JsoProcessor - High-level JSONL orchestration with fluent API
 */
export class JsoProcessor {
  /**
   * Configure content encoder
   */
  withEncoder(type: EncoderType, options?: EncoderOptions): this;

  /**
   * Set output format
   */
  withFormat(format: string): this;

  /**
   * Enable file sharding
   */
  withSharding(options: ShardingOptions): this;

  /**
   * Configure processor options
   */
  withConfig(config: JsoProcessorConfig): this;

  /**
   * Enable parallel processing
   */
  enableParallelism(throttleLimit?: number): this;

  /**
   * Enable deduplication with bloom filter
   */
  enableDeduplication(
    expectedItems?: number,
    falsePositiveRate?: number,
    keyPath?: string
  ): this;

  /**
   * Process JSONL file with configured settings
   */
  processJsonlFile<T = any>(
    filePath: string,
    processor?: (entry: any, config: JsoProcessorConfig) => any
  ): Promise<T[]>;

  /**
   * Split JSONL file into shards
   */
  splitJsonl(inputPath: string, outputDirectory: string): Promise<string[]>;
}

// ============================================================================
// CONVENIENCE FUNCTIONS
// ============================================================================

/**
 * Deduplicate JSONL file using bloom filter
 */
export function deduplicateJsonl(
  inputPath: string,
  outputPath: string,
  keyPath?: string,
  falsePositiveRate?: number
): Promise<{
  originalRecords: number;
  deduplicatedRecords: number;
  duplicatesRemoved: number;
}>;

/**
 * Split JSONL file with optional processing
 */
export function splitJsonlWithProcessor(
  inputPath: string,
  outputDirectory: string,
  recordsPerFile: number,
  encoderType?: EncoderType,
  encoderOptions?: EncoderOptions
): Promise<any[]>;

/**
 * Get hash of content using specified algorithm
 */
export function getHash(
  content: string,
  algorithm?: "FNV1a" | "SHA256"
): string;

/**
 * Get rolling hashes for content with specified window size
 */
export function getRollingHashes(
  content: string,
  windowSize: number
): Array<{
  index: number;
  hash: number;
}>;

/**
 * Get hash of content using specified algorithm
 */
export function getHash(
  content: string,
  algorithm?: "FNV1a" | "SHA256"
): string;

/**
 * Get rolling hashes with window size
 */
export function getRollingHashes(
  content: string,
  windowSize: number
): Array<{ index: number; hash: number }>;
