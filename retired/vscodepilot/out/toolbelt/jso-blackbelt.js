"use strict";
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
exports.JsoProcessor = exports.JsonUtils = exports.HashUtils = exports.JsonlBinaryIndex = exports.BloomFilterClient = void 0;
exports.streamJsonl = streamJsonl;
exports.deduplicateJsonl = deduplicateJsonl;
exports.splitJsonlWithProcessor = splitJsonlWithProcessor;
exports.getHash = getHash;
exports.getRollingHashes = getRollingHashes;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
/**
 * Escape string for PowerShell command line
 */
function psEscape(str) {
    return str.replace(/"/g, '`"').replace(/\$/g, "`$").replace(/`/g, "``");
}
/**
 * Execute PowerShell command with jso-engine module loaded
 */
function execPowerShellWithJso(script) {
    // Path to jso-engine in lib/powershell (relative to compiled output in out/toolbelt/)
    const modulePath = path.join(__dirname, "..", "..", "lib", "powershell", "jso-engine.psm1");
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
        const stdout = (0, child_process_1.execSync)(`pwsh -NoProfile -Command "${wrappedScript.replace(/"/g, '\\"')}"`, {
            encoding: "utf8",
            stdio: ["pipe", "pipe", "pipe"],
        });
        // Try to parse JSON output
        try {
            return { success: true, data: JSON.parse(stdout.trim()) };
        }
        catch {
            // Not JSON, return raw string
            return { success: true, data: stdout.trim() };
        }
    }
    catch (error) {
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
function execJsoPowerShell(script) {
    return execPowerShellWithJso(script);
}
class BloomFilterClient {
    filter = null;
    constructor(options) {
        const script = `
      $filter = New-BloomFilter -ExpectedItems ${options.expectedItems} -FalsePositiveRate ${options.falsePositiveRate ?? 0.01}
      @{
        size = $filter.Size
        hashCount = $filter.HashCount
        itemCount = $filter.ItemCount
        expectedItems = $filter.ExpectedItems
        falsePositiveRate = $filter.FalsePositiveRate
      } | ConvertTo-Json -Compress
    `;
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            this.filter = result.data;
        }
        else {
            throw new Error(`Failed to create bloom filter: ${result.error}`);
        }
    }
    /**
     * Add item to bloom filter
     * Note: In-memory state tracking, PowerShell object not persisted between calls
     */
    add(item) {
        if (!this.filter)
            throw new Error("Bloom filter not initialized");
        const script = `
      $filter = New-BloomFilter -ExpectedItems ${this.filter.expectedItems} -FalsePositiveRate ${this.filter.falsePositiveRate}
      Add-BloomFilterItem -BloomFilter $filter -Item "${item.replace(/"/g, '`"')}"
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
    test(item) {
        if (!this.filter)
            throw new Error("Bloom filter not initialized");
        const script = `
      $filter = New-BloomFilter -ExpectedItems ${this.filter.expectedItems} -FalsePositiveRate ${this.filter.falsePositiveRate}
      Test-BloomFilterItem -BloomFilter $filter -Item "${item.replace(/"/g, '`"')}"
    `;
        const result = execJsoPowerShell(script);
        return result.success && result.data === true;
    }
    getStats() {
        return { ...this.filter };
    }
}
exports.BloomFilterClient = BloomFilterClient;
async function* streamJsonl(options) {
    const { filePath, skip = 0, take = 0 } = options;
    // For TypeScript, we'll use Node.js native streaming instead of PowerShell bridge
    // (PowerShell bridge better for batch operations, Node.js better for streaming)
    const readline = await Promise.resolve().then(() => __importStar(require("readline")));
    const stream = fs.createReadStream(filePath, { encoding: "utf8" });
    const reader = readline.createInterface({ input: stream });
    let index = 0;
    let emitted = 0;
    for await (const line of reader) {
        if (line.trim() === "")
            continue;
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
            const entry = JSON.parse(line);
            yield entry;
            emitted++;
        }
        catch (error) {
            console.warn(`Skipping invalid JSON at line ${index}:`, error);
        }
        index++;
    }
}
class JsonlBinaryIndex {
    indexPath;
    jsonlPath;
    entries = null;
    constructor(options) {
        this.jsonlPath = options.jsonlPath;
        this.indexPath = options.indexPath || `${options.jsonlPath}.idx`;
    }
    /**
     * Build binary index file (one-time operation)
     */
    async build() {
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
    async readByIndex(lineIndex) {
        const script = `
      $entry = Read-JsonlBinaryIndex -JsonlPath "${this.jsonlPath}" -LineIndex ${lineIndex} -IndexPath "${this.indexPath}"
      $entry | ConvertTo-Json -Compress -Depth 100
    `;
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            return result.data;
        }
        else {
            throw new Error(`Failed to read entry ${lineIndex}: ${result.error}`);
        }
    }
    /**
     * Check if index exists
     */
    exists() {
        return fs.existsSync(this.indexPath);
    }
}
exports.JsonlBinaryIndex = JsonlBinaryIndex;
// ============================================================================
// HASHING (Content Addressing)
// ============================================================================
class HashUtils {
    /**
     * Get FNV-1a path hash (deterministic)
     */
    static getPathHash(filePath) {
        const script = `
      Get-PathHash -Path "${filePath.replace(/"/g, '`"')}"
    `;
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            return result.data;
        }
        throw new Error(`Failed to hash path: ${result.error}`);
    }
    /**
     * Get SHA256 file hash
     */
    static getFileSha256(filePath) {
        const script = `
      Get-FileSha256 -FilePath "${filePath}"
    `;
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            return result.data;
        }
        throw new Error(`Failed to hash file: ${result.error}`);
    }
    /**
     * Get rolling content hash
     */
    static getContentHash(content) {
        const script = `
      Get-ContentHash -Content "${content.replace(/"/g, '`"')}" | ConvertTo-Json -Compress
    `;
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            return result.data;
        }
        throw new Error(`Failed to hash content: ${result.error}`);
    }
}
exports.HashUtils = HashUtils;
// ============================================================================
// JSON UTILITIES
// ============================================================================
class JsonUtils {
    /**
     * Convert to canonical JSON (deterministic serialization)
     */
    static toCanonical(obj) {
        const script = `
      $obj = @'
${JSON.stringify(obj)}
'@ | ConvertFrom-Json
      ConvertTo-CanonicalJson -InputObject $obj -Compress
    `;
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            return result.data;
        }
        throw new Error(`Failed to canonicalize JSON: ${result.error}`);
    }
    /**
     * Merge JSON objects (shallow merge, right precedence)
     */
    static merge(...objects) {
        const script = `
      $left = @'
${JSON.stringify(objects[0])}
'@ | ConvertFrom-Json
      $right = @'
${JSON.stringify(objects[1])}
'@ | ConvertFrom-Json
      Merge-JsonObjects -Left $left -Right $right | ConvertTo-Json -Compress -Depth 100
    `;
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            return result.data;
        }
        throw new Error(`Failed to merge objects: ${result.error}`);
    }
    /**
     * Get JSON nesting depth
     */
    static getDepth(obj) {
        const script = `
      $obj = @'
${JSON.stringify(obj)}
'@ | ConvertFrom-Json
      Get-JsonDepth -InputObject $obj
    `;
        const result = execJsoPowerShell(script);
        if (result.success && result.data !== undefined) {
            return result.data;
        }
        throw new Error(`Failed to get depth: ${result.error}`);
    }
}
exports.JsonUtils = JsonUtils;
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
class JsoProcessor {
    config = {};
    encoderType = "Identity";
    encoderOptions = {};
    shardingOptions = null;
    outputFormat = "jsonl";
    /**
     * Configure content encoder
     */
    withEncoder(type, options = {}) {
        this.encoderType = type;
        this.encoderOptions = options;
        return this;
    }
    /**
     * Set output format
     */
    withFormat(format) {
        this.outputFormat = format;
        return this;
    }
    /**
     * Enable file sharding
     */
    withSharding(options) {
        this.shardingOptions = options;
        return this;
    }
    /**
     * Configure processor options
     */
    withConfig(config) {
        this.config = { ...this.config, ...config };
        return this;
    }
    /**
     * Enable parallel processing
     */
    enableParallelism(throttleLimit = 5) {
        this.config.useParallelism = true;
        this.config.parallelThrottle = throttleLimit;
        return this;
    }
    /**
     * Enable deduplication with bloom filter
     */
    enableDeduplication(expectedItems = 10000, falsePositiveRate = 0.01, keyPath) {
        this.config.enableDeduplication = true;
        this.config.falsePositiveRate = falsePositiveRate;
        this.config.deduplicationKeyPath = keyPath;
        return this;
    }
    /**
     * Process JSONL file with configured settings
     */
    async processJsonlFile(filePath, processor) {
        // Build PowerShell script
        const encoderScript = this._buildEncoderScript();
        const configJson = JSON.stringify(this.config);
        const processorScript = processor
            ? `{ param($entry, $config) ${processor.toString()} }`
            : "{ param($entry, $config) return $entry }";
        const script = `
      Import-Module "${path.join(__dirname, "../../shared/jso-utils/jso-scripts.psm1")}" -Force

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
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            return result.data;
        }
        throw new Error(`Failed to process file: ${result.error}`);
    }
    /**
     * Split JSONL file into shards
     */
    async splitJsonlFile(inputPath, outputBasePath) {
        if (!this.shardingOptions) {
            throw new Error("Sharding not configured. Call withSharding() first.");
        }
        const script = `
      Import-Module "${path.join(__dirname, "../../shared/jso-utils/jso-scripts.psm1")}" -Force

      $processor = New-JsoProcessor
      $processor = $processor.WithSharding(${this.shardingOptions.recordsPerFile}, "${this.shardingOptions.namingPattern || "{0}_{1:D3}{2}"}")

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
    async processJsonFiles(filePaths, processor) {
        const encoderScript = this._buildEncoderScript();
        const configJson = JSON.stringify(this.config);
        const filePathsJson = JSON.stringify(filePaths);
        const processorScript = processor
            ? `{ param($content, $config) ${processor.toString()} }`
            : "{ param($content, $config) return $content }";
        const script = `
      Import-Module "${path.join(__dirname, "../../shared/jso-utils/jso-scripts.psm1")}" -Force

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
        const result = execJsoPowerShell(script);
        if (result.success && result.data) {
            return result.data;
        }
        throw new Error(`Failed to process files: ${result.error}`);
    }
    _buildEncoderScript() {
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
                encoderCreation = `$encoder = [JsoEncoder]::CreateTabular(${cols}, ${this.encoderOptions.autoDiscoverColumns ? "$true" : "$false"})`;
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
exports.JsoProcessor = JsoProcessor;
// ============================================================================
// CONVENIENCE FUNCTIONS
// ============================================================================
/**
 * Deduplicate JSONL file using bloom filter
 */
async function deduplicateJsonl(inputPath, outputPath, keyPath, falsePositiveRate = 0.01) {
    const script = `
    Import-Module "${path.join(__dirname, "../../shared/jso-utils/jso-scripts.psm1")}" -Force

    Invoke-JsonlDeduplication -InputPath "${inputPath}" -OutputPath "${outputPath}" ${keyPath ? `-KeyPath "${keyPath}"` : ""} -FalsePositiveRate ${falsePositiveRate} | ConvertTo-Json -Compress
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
async function splitJsonlWithProcessor(inputPath, outputDirectory, recordsPerFile, encoderType, encoderOptions) {
    const processor = new JsoProcessor().withSharding({ recordsPerFile });
    if (encoderType) {
        processor.withEncoder(encoderType, encoderOptions);
    }
    return processor.splitJsonlFile(inputPath, path.join(outputDirectory, "split"));
}
/**
 * Get hash of content using specified algorithm
 */
function getHash(content, algorithm = "FNV1a") {
    const script = `Get-Hash -Content "${psEscape(content)}" -Algorithm ${algorithm}`;
    const result = execJsoPowerShell(script);
    if (!result.success || !result.data) {
        throw new Error(`getHash failed: ${result.error}`);
    }
    return result.data;
}
/**
 * Get rolling hashes for content with specified window size
 */
function getRollingHashes(content, windowSize) {
    const script = `Get-RollingHashes -Content "${psEscape(content)}" -WindowSize ${windowSize} | ConvertTo-Json -Compress`;
    const result = execJsoPowerShell(script);
    if (!result.success || !result.data) {
        throw new Error(`getRollingHashes failed: ${result.error}`);
    }
    return result.data;
}
//# sourceMappingURL=jso-blackbelt.js.map