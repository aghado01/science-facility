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
export declare class BloomFilterClient {
    private filter;
    constructor(options: BloomFilterOptions);
    /**
     * Add item to bloom filter
     * Note: In-memory state tracking, PowerShell object not persisted between calls
     */
    add(item: string): void;
    /**
     * Test if item might be in filter
     */
    test(item: string): boolean;
    getStats(): {
        size?: number | undefined;
        hashCount?: number | undefined;
        itemCount?: number | undefined;
        expectedItems?: number | undefined;
        falsePositiveRate?: number | undefined;
        _psState?: string;
    };
}
export interface JsonlStreamOptions {
    filePath: string;
    skip?: number;
    take?: number;
}
export declare function streamJsonl<T = any>(options: JsonlStreamOptions): AsyncGenerator<T>;
export interface JsonlIndexEntry {
    lineNumber: number;
    byteOffset: number;
}
export interface JsonlBinaryIndexOptions {
    jsonlPath: string;
    indexPath?: string;
}
export declare class JsonlBinaryIndex {
    private indexPath;
    private jsonlPath;
    private entries;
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
export declare class HashUtils {
    /**
     * Get FNV-1a path hash (deterministic)
     */
    static getPathHash(filePath: string): string;
    /**
     * Get SHA256 file hash
     */
    static getFileSha256(filePath: string): string;
    /**
     * Get rolling content hash
     */
    static getContentHash(content: string): {
        hash: number;
        boundaries: number[];
        chunkCount: number;
    };
}
export declare class JsonUtils {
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
/**
 * Encoder types from jso-scripts.psm1
 */
export type EncoderType = "Identity" | "Minifier" | "Canonical" | "WhitespaceCompact" | "Preprocess" | "JsonPath" | "Tabular" | "Custom";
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
export declare class JsoProcessor {
    private config;
    private encoderType;
    private encoderOptions;
    private shardingOptions;
    private outputFormat;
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
    enableDeduplication(expectedItems?: number, falsePositiveRate?: number, keyPath?: string): this;
    /**
     * Process JSONL file with configured settings
     */
    processJsonlFile<T = any>(filePath: string, processor?: (entry: any, config: JsoProcessorConfig) => any): Promise<T[]>;
    /**
     * Split JSONL file into shards
     */
    splitJsonlFile(inputPath: string, outputBasePath: string): Promise<any[]>;
    /**
     * Process multiple JSONL files in batch
     */
    processJsonFiles(filePaths: string[], processor?: (content: any, config: JsoProcessorConfig) => any): Promise<ProcessResult>;
    private _buildEncoderScript;
}
/**
 * Deduplicate JSONL file using bloom filter
 */
export declare function deduplicateJsonl(inputPath: string, outputPath: string, keyPath?: string, falsePositiveRate?: number): Promise<{
    originalRecords: number;
    deduplicatedRecords: number;
    duplicatesRemoved: number;
}>;
/**
 * Split JSONL file with optional processing
 */
export declare function splitJsonlWithProcessor(inputPath: string, outputDirectory: string, recordsPerFile: number, encoderType?: EncoderType, encoderOptions?: EncoderOptions): Promise<any[]>;
/**
 * Get hash of content using specified algorithm
 */
export declare function getHash(content: string, algorithm?: "FNV1a" | "SHA256"): string;
/**
 * Get rolling hashes for content with specified window size
 */
export declare function getRollingHashes(content: string, windowSize: number): Array<{
    index: number;
    hash: number;
}>;
//# sourceMappingURL=jso-blackbelt.d.ts.map