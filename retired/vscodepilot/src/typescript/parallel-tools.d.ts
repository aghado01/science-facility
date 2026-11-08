/**
 * TypeScript Type Definitions for Parallel Processing Tools
 *
 * @module parallel-tools
 * @description
 * Provides type-safe API for async parallel PowerShell jobs with cancellation,
 * signal file detection, and automatic resource management.
 *
 * @see {@link parallel-tools.ts} for implementation
 * @see {@link ../../lib/powershell/USAGE_EXAMPLES.md} for usage examples
 * @see {@link ../../.dev/toolbelt/parallel-processing-guidance.md} for Copilot guidance
 */

// ============================================================
// TYPE DEFINITIONS
// ============================================================

/**
 * Status of a parallel job throughout its lifecycle
 */
export type JobStatus =
  | "pending" // Job created, not yet started
  | "running" // Job executing in PowerShell
  | "completed" // Job finished successfully
  | "failed" // Job encountered an error
  | "cancelled"; // Job was cancelled by user

/**
 * A parallel job tracked by the extension.
 * Contains all metadata and file paths for job management.
 */
export interface ParallelJob {
  /** Unique job identifier (e.g., "job_1737302445123_abc123") */
  jobId: string;

  /** Current job status */
  status: JobStatus;

  /** When the job was created */
  startTime: Date;

  /** When the job finished (undefined if still running) */
  endTime?: Date;

  /** Path to completion signal file ({jobId}.signal) */
  signalPath: string;

  /** Path to results JSONL file ({jobId}.jsonl) */
  resultPath: string;

  /** Path to cancellation signal file ({jobId}_cancel.signal) */
  cancelSignalPath: string;

  /** The PowerShell operation being executed */
  operation: string;

  /** Number of items processed (populated from signal file) */
  itemCount?: number;

  /** Error message if job failed */
  error?: string;
}

/**
 * Options for configuring parallel job execution
 */
export interface ParallelJobOptions {
  /**
   * Maximum number of parallel threads (default: CPU count)
   * @example 4 - Use 4 parallel threads
   * @example 8 - Use 8 parallel threads for I/O-bound work
   */
  throttleLimit?: number;

  /**
   * Timeout in milliseconds (default: 5 minutes)
   * @example 30000 - 30 second timeout
   * @example 300000 - 5 minute timeout
   */
  timeout?: number;

  /**
   * Whether to show progress notification in VS Code
   * @default false
   */
  showProgress?: boolean;

  /**
   * Custom temp directory for job files
   * @default %TEMP%\vscode-copilot-jobs\
   */
  tempDir?: string;
}

/**
 * Progress information for job polling
 */
export interface JobProgress {
  /** Job ID being tracked */
  jobId: string;

  /** Current status */
  status: JobStatus;

  /** Percentage complete (0-100, estimated) */
  percent: number;

  /** Number of items processed so far */
  itemsProcessed?: number;

  /** Total items to process (if known) */
  totalItems?: number;

  /** Elapsed time in milliseconds */
  elapsedMs: number;
}

/**
 * Callback function for progress updates
 */
export type ProgressCallback = (progress: JobProgress) => void;

// ============================================================
// INITIALIZATION
// ============================================================

/**
 * Initialize the parallel tools system.
 * **Must be called during extension activation.**
 *
 * Sets up temp directories and locates PowerShell module.
 *
 * @param extensionPath - The extension's installation path
 *
 * @example
 * ```typescript
 * import * as parallelTools from "./toolbelt/parallel-tools";
 *
 * export function activate(context: vscode.ExtensionContext) {
 *   parallelTools.initialize(context.extensionPath);
 * }
 * ```
 */
export function initialize(extensionPath: string): void;

// ============================================================
// CORE API: JOB MANAGEMENT
// ============================================================

/**
 * Start a parallel PowerShell job asynchronously.
 * Returns immediately with a job ID for tracking.
 *
 * @param operation - PowerShell parallel operation (using parfor/parforeach/etc)
 * @param options - Job configuration options
 * @returns Promise resolving to job ID
 *
 * @example
 * ```typescript
 * const jobId = await startParallelJob(`
 *   $files = Get-ChildItem -Path . -Recurse -File
 *   parforeach $files { param($f) Get-FileHash $f.FullName }
 * `, { throttleLimit: 4, timeout: 60000 });
 * ```
 */
export function startParallelJob(
  operation: string,
  options?: ParallelJobOptions
): Promise<string>;

/**
 * Check the status of a running job.
 * Checks both signal file and file stability.
 *
 * @param jobId - The job to check
 * @returns Promise resolving to current status, or null if job not found
 *
 * @example
 * ```typescript
 * const status = await checkJobStatus(jobId);
 * if (status === 'completed') {
 *   const results = await getJobResults(jobId);
 * }
 * ```
 */
export function checkJobStatus(jobId: string): Promise<JobStatus | null>;

/**
 * Poll a job until completion, with optional progress updates.
 * Blocks until job completes, fails, or times out.
 *
 * @param jobId - The job to wait for
 * @param onProgress - Optional callback for progress updates
 * @param pollIntervalMs - How often to check status (default: 2000ms)
 * @returns Promise resolving to final status
 *
 * @example
 * ```typescript
 * const status = await pollJobUntilComplete(jobId, (progress) => {
 *   console.log(`${progress.percent}% complete`);
 * });
 * ```
 */
export function pollJobUntilComplete(
  jobId: string,
  onProgress?: ProgressCallback,
  pollIntervalMs?: number
): Promise<JobStatus>;

/**
 * Get the results from a completed job.
 * Reads JSONL file and optionally cleans up temp files.
 *
 * @param jobId - The job whose results to retrieve
 * @param keepFiles - Whether to keep temp files after reading (default: false)
 * @returns Promise resolving to array of results, or null if not found
 *
 * @example
 * ```typescript
 * interface FileHash {
 *   Path: string;
 *   Hash: string;
 * }
 *
 * const results = await getJobResults<FileHash>(jobId);
 * results.forEach(r => console.log(`${r.Path}: ${r.Hash}`));
 * ```
 */
export function getJobResults<T = any>(
  jobId: string,
  keepFiles?: boolean
): Promise<T[] | null>;

/**
 * Cancel a running job.
 * Creates cancellation signal file that PowerShell will detect.
 *
 * @param jobId - The job to cancel
 * @returns Promise resolving to true if signal created, false if job not found
 *
 * @example
 * ```typescript
 * const cancelled = await cancelJob(jobId);
 * if (cancelled) {
 *   console.log('Cancellation signal sent');
 * }
 * ```
 */
export function cancelJob(jobId: string): Promise<boolean>;

/**
 * Cancel all running jobs.
 * Used during extension deactivation for cleanup.
 *
 * @returns Promise resolving to number of jobs cancelled
 *
 * @example
 * ```typescript
 * export function deactivate() {
 *   return cancelAllJobs();
 * }
 * ```
 */
export function cancelAllJobs(): Promise<number>;

// ============================================================
// INFORMATION API
// ============================================================

/**
 * Get detailed information about a specific job.
 *
 * @param jobId - The job to query
 * @returns Job object or null if not found
 */
export function getJobInfo(jobId: string): ParallelJob | null;

/**
 * Get all active jobs.
 *
 * @returns Array of all tracked jobs
 */
export function getAllJobs(): ParallelJob[];

/**
 * Get jobs filtered by status.
 *
 * @param status - Filter by this status
 * @returns Array of matching jobs
 *
 * @example
 * ```typescript
 * const running = getJobsByStatus('running');
 * console.log(`${running.length} jobs currently running`);
 * ```
 */
export function getJobsByStatus(status: JobStatus): ParallelJob[];

// ============================================================
// SIMPLE USER-FACING API (for Copilot)
// ============================================================

/**
 * Execute a parallel foreach operation.
 * Simple wrapper that Copilot can easily use.
 *
 * @param items - Array of items to process in parallel
 * @param scriptBlock - PowerShell scriptblock to execute per item
 * @param options - Optional job configuration
 * @returns Promise resolving to job ID
 *
 * @example
 * ```typescript
 * // Process array of files
 * const files = ['file1.txt', 'file2.txt', 'file3.txt'];
 * const jobId = await parforeach(
 *   files,
 *   '{ param($f) Get-Content $f }',
 *   { throttleLimit: 4 }
 * );
 *
 * // Process array of objects
 * const items = [{id: 1}, {id: 2}, {id: 3}];
 * const jobId2 = await parforeach(
 *   items,
 *   '{ param($item) "Processing: $($item.id)" }'
 * );
 * ```
 */
export function parforeach(
  items: any[],
  scriptBlock: string,
  options?: ParallelJobOptions
): Promise<string>;

/**
 * Execute a parallel for loop (0 to count-1).
 *
 * @param count - Number of iterations
 * @param scriptBlock - PowerShell scriptblock to execute per iteration
 * @param options - Optional job configuration
 * @returns Promise resolving to job ID
 *
 * @example
 * ```typescript
 * const jobId = await parfor(100, '{ param($i) "Iteration $i" }');
 * ```
 */
export function parfor(
  count: number,
  scriptBlock: string,
  options?: ParallelJobOptions
): Promise<string>;

/**
 * Execute a parallel operation over a numeric range.
 *
 * @param range - Numeric range as [start, end] tuple or array of numbers
 * @param scriptBlock - PowerShell scriptblock to execute per number
 * @param options - Optional job configuration
 * @returns Promise resolving to job ID
 *
 * @example
 * ```typescript
 * // Range as tuple (start, end)
 * const jobId = await parrange([1, 1000], '{ param($n) $n * $n }');
 *
 * // Range as explicit array
 * const jobId2 = await parrange([1, 5, 10, 15, 20], '{ param($n) $n * 2 }');
 * ```
 */
export function parrange(
  range: number[] | [number, number],
  scriptBlock: string,
  options?: ParallelJobOptions
): Promise<string>;

/**
 * Execute a parallel while loop.
 * Continues until condition evaluates to false.
 *
 * @param condition - PowerShell condition scriptblock
 * @param scriptBlock - PowerShell scriptblock to execute per iteration
 * @param options - Optional job configuration
 * @returns Promise resolving to job ID
 *
 * @example
 * ```typescript
 * const jobId = await parwhile(
 *   '{ $script:count -lt 100 }',
 *   '{ $script:count++; "Item $count" }'
 * );
 * ```
 */
export function parwhile(
  condition: string,
  scriptBlock: string,
  options?: ParallelJobOptions
): Promise<string>;

/**
 * Execute a parallel until loop.
 * Continues until condition evaluates to true.
 *
 * @param condition - PowerShell condition scriptblock
 * @param scriptBlock - PowerShell scriptblock to execute per iteration
 * @param options - Optional job configuration
 * @returns Promise resolving to job ID
 *
 * @example
 * ```typescript
 * const jobId = await paruntil(
 *   '{ $script:done }',
 *   '{ Test-Condition; if ($result) { $script:done = $true } }'
 * );
 * ```
 */
export function paruntil(
  condition: string,
  scriptBlock: string,
  options?: ParallelJobOptions
): Promise<string>;
