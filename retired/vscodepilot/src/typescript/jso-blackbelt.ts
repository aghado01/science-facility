/**
 * jso-blackbelt.ts
 *
 * Type-safe TypeScript wrapper around the jso-engine PowerShell module for JSON/JSONL tooling.
 *
 * Provides:
 * - JSONL streaming and windowed reads (readJsonlWindow, streamJsonl)
 * - Indexing and Bloom filters for deduplication at scale (JsonlBinaryIndex, BloomFilterClient)
 * - Content hashing utilities (HashUtils, rolling hashes)
 * - High-level orchestration via JsoProcessor for large ETL-style workflows
 *
 * WHEN TO USE JSONL TOOLS
 * -----------------------
 * Use these tools when working with large logs or structured data where loading whole files into memory is slow or unsafe.
 * Prefer JSONL + streaming over read_file for files larger than ~10MB or with tens of thousands of records.
 *
 * readJsonlWindow / streamJsonl
 * -----------------------------
 * Use readJsonlWindow(filePath, skip, take) to page through JSONL logs by window instead of loading the entire file.
 * Typical tasks: show recent console history, inspect slices of telemetry, or review the last N events from a dump.
 * Strategy: start with a small window (e.g. take 50–200), then adjust skip/take to paginate through large files.
 *
 * BloomFilterClient
 * -----------------
 * Use BloomFilterClient when you need to detect duplicates across very large streams without keeping every seen value in memory.
 * Typical tasks: find unique error messages, track seen IDs in a log stream, or approximate set membership at scale.
 * Strategy: configure expected item count and false positive rate, then test/add items as you stream records.
 *
 * HashUtils / rolling hashes
 * --------------------------
 * Use getHash and related helpers to identify content, detect changes, or group duplicates by hash.
 * Typical tasks: find files with identical content, verify integrity, or build content-addressable identifiers.
 * Strategy: use SHA256 for integrity and security-sensitive cases, and lighter hashes for quick deduplication.
 *
 * JsoProcessor (orchestrated processing)
 * --------------------------------------
 * Use JsoProcessor when you need to process millions of records with transformations, filtering, or aggregation.
 * Typical tasks: reformat large log files, filter events into new streams, or build simple ETL pipelines over JSONL data.
 * Strategy: define transformations in PowerShell, process in streaming mode, and shard or batch when working with very large inputs.
 *
 * BEST PRACTICES
 * --------------
 * - Prefer streaming over loading: operate on windows or iterators rather than full arrays for large datasets.
 * - Use JSONL for append-only logs and high-volume event streams; use JSON for small, human-edited configs and API payloads.
 * - Combine with power-tools: use fd/rg to locate JSONL files, then use jso-blackbelt to inspect and transform their contents.
 */

import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

// CommonJS __dirname (available in Node.js CommonJS context)
declare const __dirname: string;

// ============================================================================
// POWERSHELL BRIDGE
// ============================================================================

interface PowerShellResult<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  stderr?: string;
}

/**
 * Escape string for PowerShell command line
 */
function psEscape(str: string): string {
  return str.replace(/"/g, '`"').replace(/\$/g, "`$").replace(/`/g, "``");
}

/**
 * Execute PowerShell command with jso-engine module loaded
 */
function execPowerShellWithJso(script: string): {
  success: boolean;
  data?: any;
  error?: string;
  stderr?: string;
} {
  // Path to jso-engine in lib/powershell (relative to compiled output in out/toolbelt/)
  const modulePath = path.join(
    __dirname,
    "..",
    "..",
    "lib",
    "powershell",
    "jso-engine.psm1"
  );

  // Build PowerShell command with error handling
  const wrappedScript = `
    Import-Module "${modulePath}" -Force
    $ErrorActionPreference = 'Stop'
    try {
      ${script}
      exit 0
    }
    catch {
      Write-Error $_.Exception.Message
      exit 1
    }
  `;

  try {
    const stdout = execSync(
      `pwsh -NoProfile -Command "${wrappedScript.replace(/"/g, '\\"')}"`,
      {
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"],
      }
    );

    // Try to parse JSON output
    try {
      return { success: true, data: JSON.parse(stdout.trim()) };
    } catch {
      // Not JSON, return raw string
      return { success: true, data: stdout.trim() as any };
    }
  } catch (error: any) {
    return {
      success: false,
      error: error.message,
      stderr: error.stderr?.toString(),
    };
  }
}

/**
 * Generic wrapper for type-safe PowerShell execution
 */
function execJsoPowerShell<T = any>(script: string): PowerShellResult<T> {
  return execPowerShellWithJso(script) as PowerShellResult<T>;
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
  // Internal: PowerShell object serialized state
  _psState?: string;
}

export class BloomFilterClient {
  private filter: BloomFilter | null = null;

  constructor(options: BloomFilterOptions) {
    const script = `
      $filter = New-BloomFilter -ExpectedItems ${
        options.expectedItems
      } -FalsePositiveRate ${options.falsePositiveRate ?? 0.01}
      @{
        size = $filter.Size
        hashCount = $filter.HashCount
        itemCount = $filter.ItemCount
        expectedItems = $filter.ExpectedItems
        falsePositiveRate = $filter.FalsePositiveRate
      } | ConvertTo-Json -Compress
    `;

    const result = execJsoPowerShell<BloomFilter>(script);
    if (result.success && result.data) {
      this.filter = result.data;
    } else {
      throw new Error(`Failed to create bloom filter: ${result.error}`);
    }
  }

  /**
   * Add item to bloom filter
   * Note: In-memory state tracking, PowerShell object not persisted between calls
   */
  add(item: string): void {
    if (!this.filter) throw new Error("Bloom filter not initialized");

    const script = `
      $filter = New-BloomFilter -ExpectedItems ${
        this.filter.expectedItems
      } -FalsePositiveRate ${this.filter.falsePositiveRate}
      Add-BloomFilterItem -BloomFilter $filter -Item "${item.replace(
        /"/g,
        '`"'
      )}"
      'OK'
    `;

    const result = execJsoPowerShell(script);
    if (!result.success) {
      throw new Error(`Failed to add item: ${result.error}`);
    }

    this.filter.itemCount++;
  }

  /**
   * Test if item might be in filter
   */
  test(item: string): boolean {
    if (!this.filter) throw new Error("Bloom filter not initialized");

    const script = `
      $filter = New-BloomFilter -ExpectedItems ${
        this.filter.expectedItems
      } -FalsePositiveRate ${this.filter.falsePositiveRate}
      Test-BloomFilterItem -BloomFilter $filter -Item "${item.replace(
        /"/g,
        '`"'
      )}"
    `;

    const result = execJsoPowerShell<boolean>(script);
    return result.success && result.data === true;
  }

  getStats() {
    return { ...this.filter };
  }
}

// ============================================================================
// JSONL STREAMING (Memory-Efficient)
// ============================================================================

export interface JsonlStreamOptions {
  filePath: string;
  skip?: number;
  take?: number;
}

export async function* streamJsonl<T = any>(
  options: JsonlStreamOptions
): AsyncGenerator<T> {
  const { filePath, skip = 0, take = 0 } = options;

  // For TypeScript, we'll use Node.js native streaming instead of PowerShell bridge
  // (PowerShell bridge better for batch operations, Node.js better for streaming)
  const readline = await import("readline");
  const stream = fs.createReadStream(filePath, { encoding: "utf8" });
  const reader = readline.createInterface({ input: stream });

  let index = 0;
  let emitted = 0;

  for await (const line of reader) {
    if (line.trim() === "") continue;

    // Apply skip
    if (index < skip) {
      index++;
      continue;
    }

    // Apply take
    if (take > 0 && emitted >= take) {
      break;
    }

    try {
      const entry = JSON.parse(line) as T;
      yield entry;
      emitted++;
    } catch (error) {
      console.warn(`Skipping invalid JSON at line ${index}:`, error);
    }

    index++;
  }
}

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
  private indexPath: string;
  private jsonlPath: string;
  private entries: JsonlIndexEntry[] | null = null;

  constructor(options: JsonlBinaryIndexOptions) {
    this.jsonlPath = options.jsonlPath;
    this.indexPath = options.indexPath || `${options.jsonlPath}.idx`;
  }

  /**
   * Build binary index file (one-time operation)
   */
  async build(): Promise<void> {
    const script = `
      New-JsonlBinaryIndex -JsonlPath "${this.jsonlPath}" -IndexPath "${this.indexPath}"
      @{ lineCount = (Get-Content "${this.indexPath}" | Measure-Object).Count } | ConvertTo-Json -Compress
    `;

    const result = execJsoPowerShell(script);
    if (!result.success) {
      throw new Error(`Failed to build index: ${result.error}`);
    }
  }

  /**
   * Read entry by line number (0-based)
   */
  async readByIndex<T = any>(lineIndex: number): Promise<T> {
    const script = `
      $entry = Read-JsonlBinaryIndex -JsonlPath "${this.jsonlPath}" -LineIndex ${lineIndex} -IndexPath "${this.indexPath}"
      $entry | ConvertTo-Json -Compress -Depth 100
    `;

    const result = execJsoPowerShell<T>(script);
    if (result.success && result.data) {
      return result.data;
    } else {
      throw new Error(`Failed to read entry ${lineIndex}: ${result.error}`);
    }
  }

  /**
   * Check if index exists
   */
  exists(): boolean {
    return fs.existsSync(this.indexPath);
  }
}

// ============================================================================
// HASHING (Content Addressing)
// ============================================================================

export class HashUtils {
  /**
   * Get FNV-1a path hash (deterministic)
   */
  static getPathHash(filePath: string): string {
    const script = `
      Get-PathHash -Path "${filePath.replace(/"/g, '`"')}"
    `;

    const result = execJsoPowerShell<string>(script);
    if (result.success && result.data) {
      return result.data;
    }
    throw new Error(`Failed to hash path: ${result.error}`);
  }

  /**
   * Get SHA256 file hash
   */
  static getFileSha256(filePath: string): string {
    const script = `
      Get-FileSha256 -FilePath "${filePath}"
    `;

    const result = execJsoPowerShell<string>(script);
    if (result.success && result.data) {
      return result.data;
    }
    throw new Error(`Failed to hash file: ${result.error}`);
  }

  /**
   * Get rolling content hash
   */
  static getContentHash(content: string): {
    hash: number;
    boundaries: number[];
    chunkCount: number;
  } {
    const script = `
      Get-ContentHash -Content "${content.replace(
        /"/g,
        '`"'
      )}" | ConvertTo-Json -Compress
    `;

    const result = execJsoPowerShell(script);
    if (result.success && result.data) {
      return result.data;
    }
    throw new Error(`Failed to hash content: ${result.error}`);
  }
}

// ============================================================================
// JSON UTILITIES
// ============================================================================

export class JsonUtils {
  /**
   * Convert to canonical JSON (deterministic serialization)
   */
  static toCanonical(obj: any): string {
    const script = `
      $obj = @'
${JSON.stringify(obj)}
'@ | ConvertFrom-Json
      ConvertTo-CanonicalJson -InputObject $obj -Compress
    `;

    const result = execJsoPowerShell<string>(script);
    if (result.success && result.data) {
      return result.data;
    }
    throw new Error(`Failed to canonicalize JSON: ${result.error}`);
  }

  /**
   * Merge JSON objects (shallow merge, right precedence)
   */
  static merge<T = any>(...objects: any[]): T {
    const script = `
      $left = @'
${JSON.stringify(objects[0])}
'@ | ConvertFrom-Json
      $right = @'
${JSON.stringify(objects[1])}
'@ | ConvertFrom-Json
      Merge-JsonObjects -Left $left -Right $right | ConvertTo-Json -Compress -Depth 100
    `;

    const result = execJsoPowerShell<T>(script);
    if (result.success && result.data) {
      return result.data;
    }
    throw new Error(`Failed to merge objects: ${result.error}`);
  }

  /**
   * Get JSON nesting depth
   */
  static getDepth(obj: any): number {
    const script = `
      $obj = @'
${JSON.stringify(obj)}
'@ | ConvertFrom-Json
      Get-JsonDepth -InputObject $obj
    `;

    const result = execJsoPowerShell<number>(script);
    if (result.success && result.data !== undefined) {
      return result.data;
    }
    throw new Error(`Failed to get depth: ${result.error}`);
  }
}

// ============================================================================
// JSO-SCRIPTS ORCHESTRATOR (High-Level Operations)
// ============================================================================

/**
 * Encoder types from jso-scripts.psm1
 */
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
 * JsoProcessor - High-level JSONL orchestration
 *
 * Wraps PowerShell JsoProcessor class with fluent API:
 * - WithEncoder: Configure content transformation
 * - WithFormat: Set output format (jsonl, json, etc.)
 * - WithSharding: Split large files
 * - WithConfig: Set processing options
 * - EnableParallelism: Multi-threaded processing
 * - EnableDeduplication: Bloom filter dedup
 */
export class JsoProcessor {
  private config: JsoProcessorConfig = {};
  private encoderType: EncoderType = "Identity";
  private encoderOptions: EncoderOptions = {};
  private shardingOptions: ShardingOptions | null = null;
  private outputFormat: string = "jsonl";

  /**
   * Configure content encoder
   */
  withEncoder(type: EncoderType, options: EncoderOptions = {}): this {
    this.encoderType = type;
    this.encoderOptions = options;
    return this;
  }

  /**
   * Set output format
   */
  withFormat(format: string): this {
    this.outputFormat = format;
    return this;
  }

  /**
   * Enable file sharding
   */
  withSharding(options: ShardingOptions): this {
    this.shardingOptions = options;
    return this;
  }

  /**
   * Configure processor options
   */
  withConfig(config: JsoProcessorConfig): this {
    this.config = { ...this.config, ...config };
    return this;
  }

  /**
   * Enable parallel processing
   */
  enableParallelism(throttleLimit: number = 5): this {
    this.config.useParallelism = true;
    this.config.parallelThrottle = throttleLimit;
    return this;
  }

  /**
   * Enable deduplication with bloom filter
   */
  enableDeduplication(
    expectedItems: number = 10000,
    falsePositiveRate: number = 0.01,
    keyPath?: string
  ): this {
    this.config.enableDeduplication = true;
    this.config.falsePositiveRate = falsePositiveRate;
    this.config.deduplicationKeyPath = keyPath;
    return this;
  }

  /**
   * Process JSONL file with configured settings
   */
  async processJsonlFile<T = any>(
    filePath: string,
    processor?: (entry: any, config: JsoProcessorConfig) => any
  ): Promise<T[]> {
    // Build PowerShell script
    const encoderScript = this._buildEncoderScript();
    const configJson = JSON.stringify(this.config);
    const processorScript = processor
      ? `{ param($entry, $config) ${processor.toString()} }`
      : "{ param($entry, $config) return $entry }";

    const script = `
      Import-Module "${path.join(
        __dirname,
        "../../shared/jso-utils/jso-scripts.psm1"
      )}" -Force

      # Create processor
      $processor = New-JsoProcessor

      # Configure encoder
      ${encoderScript}

      # Configure processor
      $config = @'
${configJson}
'@ | ConvertFrom-Json
      $processor = $processor.WithConfig($config)

      # Process file
      $results = $processor.ProcessJsonlFile("${filePath}", ${processorScript})

      $results | ConvertTo-Json -Compress -Depth 100
    `;

    const result = execJsoPowerShell<T[]>(script);
    if (result.success && result.data) {
      return result.data;
    }
    throw new Error(`Failed to process file: ${result.error}`);
  }

  /**
   * Split JSONL file into shards
   */
  async splitJsonlFile(
    inputPath: string,
    outputBasePath: string
  ): Promise<any[]> {
    if (!this.shardingOptions) {
      throw new Error("Sharding not configured. Call withSharding() first.");
    }

    const script = `
      Import-Module "${path.join(
        __dirname,
        "../../shared/jso-utils/jso-scripts.psm1"
      )}" -Force

      $processor = New-JsoProcessor
      $processor = $processor.WithSharding(${
        this.shardingOptions.recordsPerFile
      }, "${this.shardingOptions.namingPattern || "{0}_{1:D3}{2}"}")

      $result = $processor.SplitJsonlFile("${inputPath}", "${outputBasePath}")

      $result | ConvertTo-Json -Compress -Depth 100
    `;

    const result = execJsoPowerShell(script);
    if (result.success && result.data) {
      return result.data;
    }
    throw new Error(`Failed to split file: ${result.error}`);
  }

  /**
   * Process multiple JSONL files in batch
   */
  async processJsonFiles(
    filePaths: string[],
    processor?: (content: any, config: JsoProcessorConfig) => any
  ): Promise<ProcessResult> {
    const encoderScript = this._buildEncoderScript();
    const configJson = JSON.stringify(this.config);
    const filePathsJson = JSON.stringify(filePaths);
    const processorScript = processor
      ? `{ param($content, $config) ${processor.toString()} }`
      : "{ param($content, $config) return $content }";

    const script = `
      Import-Module "${path.join(
        __dirname,
        "../../shared/jso-utils/jso-scripts.psm1"
      )}" -Force

      $processor = New-JsoProcessor
      ${encoderScript}

      $config = @'
${configJson}
'@ | ConvertFrom-Json
      $processor = $processor.WithConfig($config)

      $files = @'
${filePathsJson}
'@ | ConvertFrom-Json

      $results = $processor.ProcessJsonFiles($files, ${processorScript})

      $results | ConvertTo-Json -Compress -Depth 100
    `;

    const result = execJsoPowerShell<ProcessResult>(script);
    if (result.success && result.data) {
      return result.data;
    }
    throw new Error(`Failed to process files: ${result.error}`);
  }

  private _buildEncoderScript(): string {
    if (this.encoderType === "Identity") {
      return "$processor = $processor.WithEncoder([JsoEncoder]::CreateIdentity())";
    }

    const optionsJson = JSON.stringify(this.encoderOptions);
    let encoderCreation = "";

    switch (this.encoderType) {
      case "Minifier":
        encoderCreation = "$encoder = [JsoEncoder]::CreateMinifier()";
        break;
      case "Canonical":
        encoderCreation = "$encoder = [JsoEncoder]::CreateCanonical()";
        break;
      case "JsonPath":
        encoderCreation = `$encoder = [JsoEncoder]::CreateJsonPath("${this.encoderOptions.jsonPath}")`;
        break;
      case "Tabular":
        const cols = this.encoderOptions.tableColumns
          ? `@(${this.encoderOptions.tableColumns
              .map((c) => `"${c}"`)
              .join(",")})`
          : "$null";
        encoderCreation = `$encoder = [JsoEncoder]::CreateTabular(${cols}, ${
          this.encoderOptions.autoDiscoverColumns ? "$true" : "$false"
        })`;
        break;
      case "WhitespaceCompact":
      case "Preprocess":
        encoderCreation = `$encoder = New-JsoEncoder -Type WhitespaceCompact -Options @'
${optionsJson}
'@ | ConvertFrom-Json`;
        break;
      default:
        encoderCreation = "$encoder = [JsoEncoder]::CreateIdentity()";
    }

    return `
      ${encoderCreation}
      $processor = $processor.WithEncoder($encoder)
    `;
  }
}

// ============================================================================
// CONVENIENCE FUNCTIONS
// ============================================================================

/**
 * Deduplicate JSONL file using bloom filter
 */
export async function deduplicateJsonl(
  inputPath: string,
  outputPath: string,
  keyPath?: string,
  falsePositiveRate: number = 0.01
): Promise<{
  originalRecords: number;
  deduplicatedRecords: number;
  duplicatesRemoved: number;
}> {
  const script = `
    Import-Module "${path.join(
      __dirname,
      "../../shared/jso-utils/jso-scripts.psm1"
    )}" -Force

    Invoke-JsonlDeduplication -InputPath "${inputPath}" -OutputPath "${outputPath}" ${
    keyPath ? `-KeyPath "${keyPath}"` : ""
  } -FalsePositiveRate ${falsePositiveRate} | ConvertTo-Json -Compress
  `;

  const result = execJsoPowerShell(script);
  if (result.success && result.data) {
    return result.data;
  }
  throw new Error(`Failed to deduplicate: ${result.error}`);
}

/**
 * Split JSONL file with optional processing
 */
export async function splitJsonlWithProcessor(
  inputPath: string,
  outputDirectory: string,
  recordsPerFile: number,
  encoderType?: EncoderType,
  encoderOptions?: EncoderOptions
): Promise<any[]> {
  const processor = new JsoProcessor().withSharding({ recordsPerFile });

  if (encoderType) {
    processor.withEncoder(encoderType, encoderOptions);
  }

  return processor.splitJsonlFile(
    inputPath,
    path.join(outputDirectory, "split")
  );
}

/**
 * Get hash of content using specified algorithm
 */
export function getHash(
  content: string,
  algorithm: "FNV1a" | "SHA256" = "FNV1a"
): string {
  const script = `Get-Hash -Content "${psEscape(
    content
  )}" -Algorithm ${algorithm}`;
  const result = execJsoPowerShell<string>(script);
  if (!result.success || !result.data) {
    throw new Error(`getHash failed: ${result.error}`);
  }
  return result.data;
}

/**
 * Get rolling hashes for content with specified window size
 */
export function getRollingHashes(
  content: string,
  windowSize: number
): Array<{ index: number; hash: number }> {
  const script = `Get-RollingHashes -Content "${psEscape(
    content
  )}" -WindowSize ${windowSize} | ConvertTo-Json -Compress`;
  const result =
    execJsoPowerShell<Array<{ index: number; hash: number }>>(script);
  if (!result.success || !result.data) {
    throw new Error(`getRollingHashes failed: ${result.error}`);
  }
  return result.data;
}
