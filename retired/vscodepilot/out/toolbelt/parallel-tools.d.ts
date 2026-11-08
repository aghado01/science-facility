/**
 * Parallel Processing Tools for VsCodePilot Extension
 *
 * @module parallel-tools
 *
 * @description
 * Provides user-friendly TypeScript API for async parallel PowerShell jobs
 * with cancellation support, signal file detection, and result management.
 *
 * @architecture
 * ```
 * TypeScript API → PowerShell CLI → ParForPowerShellCP Module → RunspacePool
 * ```
 *
 * @features
 * - **Async Job Management**: Non-blocking parallel execution with job tracking
 * - **Cancellation Support**: Graceful job cancellation via signal files
 * - **Dual Detection**: Signal files + file stability fallback
 * - **Type Safety**: Generic results with full TypeScript typing
 * - **Auto Cleanup**: Temp file management and resource disposal
 * - **Progress Tracking**: Optional callbacks for status updates
 *
 * @signalFiles
 * Each job creates three temp files in `%TEMP%\vscode-copilot-jobs\`:
 * - `{jobId}.signal` - Completion signal (status: completed|failed|cancelled)
 * - `{jobId}.jsonl` - Results file (one JSON object per line)
 * - `{jobId}_cancel.signal` - Cancellation request (created by cancelJob())
 *
 * @workflow
 * 1. **Start Job**: `startParallelJob(operation)` returns jobId immediately
 * 2. **Poll Status**: `checkJobStatus(jobId)` checks signal files
 * 3. **Get Results**: `getJobResults(jobId)` reads JSONL and cleans up
 * 4. **Cancel**: `cancelJob(jobId)` writes cancel signal for graceful stop
 *
 * @example Basic Usage
 * ```typescript
 * // Start parallel job
 * const jobId = await startParallelJob(`
 *   $files = Get-ChildItem -Recurse
 *   parforeach $files { param($f) Get-FileHash $f.FullName }
 * `);
 *
 * // Poll until complete
 * const status = await pollJobUntilComplete(jobId);
 *
 * // Get results
 * if (status === 'completed') {
 *   const results = await getJobResults(jobId);
 *   console.log(`Processed ${results.length} files`);
 * }
 * ```
 *
 * @example Simple API (for Copilot)
 * ```typescript
 * // Parallel foreach
 * const jobId = await parforeach(
 *   'Get-ChildItem -Recurse',
 *   '{ param($f) Get-FileHash $f.FullName }',
 *   { throttleLimit: 4 }
 * );
 * ```
 *
 * @example Cancellation
 * ```typescript
 * const jobId = await startParallelJob(longRunningOperation);
 *
 * // User clicks cancel button
 * await cancelJob(jobId); // PowerShell detects and stops gracefully
 *
 * // Extension deactivation cancels all
 * context.subscriptions.push({
 *   dispose: () => cancelAllJobs()
 * });
 * ```
 *
 * @performance
 * - Scales with CPU count (default throttle = logical processors)
 * - Typical speedup: 3-4x on 4-core systems for I/O-bound work
 * - File existence checks: ~0.1ms per check (minimal overhead)
 *
 * @see {@link ./parallel-tools.ts} for implementation
 * @see {@link ../lib/powershell/ParForPowerShellCP.psm1} for PowerShell module
 * @see {@link ../lib/powershell/USAGE_EXAMPLES.md} for comprehensive examples
 */
/**
 * Status of a parallel job
 */
export type JobStatus = "pending" | "running" | "completed" | "failed" | "cancelled";
/**
 * A parallel job tracked by the extension
 */
export interface ParallelJob {
    /** Unique job identifier */
    jobId: string;
    /** Current job status */
    status: JobStatus;
    /** When the job was created */
    startTime: Date;
    /** When the job finished (if completed/failed/cancelled) */
    endTime?: Date;
    /** Path to completion signal file */
    signalPath: string;
    /** Path to results JSONL file */
    resultPath: string;
    /** Path to cancellation signal file */
    cancelSignalPath: string;
    /** The PowerShell operation being executed */
    operation: string;
    /** Number of items processed (from signal file) */
    itemCount?: number;
    /** Error message (if failed) */
    error?: string;
}
/**
 * Options for starting a parallel job
 */
export interface ParallelJobOptions {
    /** Throttle limit (max parallel threads) */
    throttleLimit?: number;
    /** Timeout in milliseconds (default: 5 minutes) */
    timeout?: number;
    /** Whether to show progress notification */
    showProgress?: boolean;
    /** Custom temp directory for job files */
    tempDir?: string;
    /** Whether to run job in visible terminal (default: false, headless) */
    visible?: boolean;
    /** Custom terminal name (only used when visible: true) */
    terminalName?: string;
}
/**
 * Initialize the parallel tools system.
 * Must be called during extension activation.
 *
 * @param extensionPath - The extension's installation path
 */
export declare function initialize(extensionPath: string): Promise<void>;
/**
 * Start a parallel PowerShell job asynchronously.
 * Returns immediately with a job ID for tracking.
 *
 * @param operation - PowerShell parallel operation (using parfor/parforeach/etc)
 * @param options - Job configuration options
 * @returns Job ID for tracking and cancellation
 *
 * @example
 * ```typescript
 * const jobId = await startParallelJob(`
 *   $files = Get-ChildItem -Path . -Recurse -File
 *   parforeach $files { param($f) Get-FileHash $f.FullName }
 * `);
 * ```
 */
export declare function startParallelJob(operation: string, options?: ParallelJobOptions): Promise<string>;
/**
 * Check the status of a running job.
 * Uses dual detection: signal file + result file stability.
 *
 * @param jobId - The job to check
 * @returns Current job status or null if not found
 *
 * @example
 * ```typescript
 * const status = await checkJobStatus(jobId);
 * if (status === 'completed') {
 *   const results = await getJobResults(jobId);
 * }
 * ```
 */
export declare function checkJobStatus(jobId: string): Promise<JobStatus | null>;
/**
 * Poll a job until completion with progress updates.
 *
 * @param jobId - The job to poll
 * @param onProgress - Optional callback for progress updates
 * @returns Final job status
 *
 * @example
 * ```typescript
 * const status = await pollJobUntilComplete(jobId, (status) => {
 *   console.log(`Job status: ${status}`);
 * });
 * ```
 */
export declare function pollJobUntilComplete(jobId: string, onProgress?: (status: JobStatus) => void): Promise<JobStatus>;
/**
 * Get results from a completed job.
 * Reads JSONL file and cleans up temporary files.
 *
 * @param jobId - The job to retrieve results from
 * @param keepFiles - Whether to keep temp files (default: false)
 * @returns Array of result objects or null if not ready
 *
 * @example
 * ```typescript
 * const results = await getJobResults(jobId);
 * results.forEach(item => console.log(item));
 * ```
 */
export declare function getJobResults<T = any>(jobId: string, keepFiles?: boolean): Promise<T[] | null>;
/**
 * Cancel a running job.
 * Creates cancellation signal file that PowerShell will detect.
 *
 * @param jobId - The job to cancel
 * @returns true if cancellation signal sent, false otherwise
 *
 * @example
 * ```typescript
 * const cancelled = await cancelJob(jobId);
 * if (cancelled) {
 *   console.log('Job cancellation requested');
 * }
 * ```
 */
export declare function cancelJob(jobId: string): Promise<boolean>;
/**
 * Cancel all running jobs.
 * Useful for cleanup during extension deactivation.
 *
 * @returns Number of jobs cancelled
 */
export declare function cancelAllJobs(): number;
/**
 * Get information about a job.
 *
 * @param jobId - The job to query
 * @returns Job object or null if not found
 */
export declare function getJobInfo(jobId: string): ParallelJob | null;
/**
 * Get all active jobs.
 *
 * @returns Array of all tracked jobs
 */
export declare function getAllJobs(): ParallelJob[];
/**
 * Get jobs by status.
 *
 * @param status - Filter by this status
 * @returns Array of matching jobs
 */
export declare function getJobsByStatus(status: JobStatus): ParallelJob[];
/**
 * Execute a parallel foreach operation.
 * Simple wrapper that Copilot can easily use.
 *
 * @param items - Array of items to process (as PowerShell expression)
 * @param scriptBlock - PowerShell scriptblock to execute per item
 * @param options - Optional job configuration
 * @returns Job ID
 *
 * @example
 * ```typescript
 * const jobId = await parforeach(
 *   'Get-ChildItem -Recurse',
 *   '{ param($f) Get-FileHash $f.FullName }'
 * );
 * ```
 */
export declare function parforeach(items: string, scriptBlock: string, options?: ParallelJobOptions): Promise<string>;
/**
 * Execute a parallel for loop.
 *
 * @param count - Number of iterations
 * @param scriptBlock - PowerShell scriptblock to execute per iteration
 * @param options - Optional job configuration
 * @returns Job ID
 *
 * @example
 * ```typescript
 * const jobId = await parfor(100, '{ param($i) "Iteration $i" }');
 * ```
 */
export declare function parfor(count: number, scriptBlock: string, options?: ParallelJobOptions): Promise<string>;
/**
 * Execute a parallel range operation.
 *
 * @param range - PowerShell range expression (e.g., '1..100')
 * @param scriptBlock - PowerShell scriptblock to execute per item
 * @param options - Optional job configuration
 * @returns Job ID
 *
 * @example
 * ```typescript
 * const jobId = await parrange('1..1000', '{ param($n) $n * $n }');
 * ```
 */
export declare function parrange(range: string, scriptBlock: string, options?: ParallelJobOptions): Promise<string>;
/**
 * Shutdown parallel tools system.
 * Should be called during extension deactivation.
 */
export declare function shutdown(): Promise<void>;
//# sourceMappingURL=parallel-tools.d.ts.map