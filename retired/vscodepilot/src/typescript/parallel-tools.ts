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

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { invokeCybernetics } from "./cybernetics-bridge";
import { supervisorBridge } from "./supervisor-bridge";

// ============================================================
// TYPE DEFINITIONS
// ============================================================

/**
 * Status of a parallel job
 */
export type JobStatus =
  | "pending"
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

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
 * Signal file content written by PowerShell
 */
interface JobSignal {
  jobId: string;
  status: "completed" | "failed" | "cancelled";
  timestamp: string;
  resultPath?: string;
  itemCount?: number;
  message?: string;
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

interface CyberneticJobPaths {
  jobId: string;
  jobRoot: string;
  signalPath: string;
  resultPath: string;
  cancelSignalPath: string;
  storePath?: string;
}

interface CyberneticJobStatusInfo {
  jobId: string;
  status: JobStatus;
  timestamp?: string;
  resultPath?: string;
  itemCount?: number;
  error?: string;
}

// ============================================================
// MODULE STATE
// ============================================================

/** Active jobs tracked by the extension */
const activeJobs = new Map<string, ParallelJob>();

/** Default temp directory for job files */
const DEFAULT_TEMP_DIR = path.join(os.tmpdir(), "vscode-copilot-jobs");

/** Polling interval in milliseconds */
const POLL_INTERVAL_MS = 2000;

/** Default timeout in milliseconds (5 minutes) */
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

/** Path to PowerShell module */
let powerShellModulePath: string;

function isJobStatus(value: unknown): value is JobStatus {
  return (
    value === "pending" ||
    value === "running" ||
    value === "completed" ||
    value === "failed" ||
    value === "cancelled"
  );
}

// ============================================================
// INITIALIZATION
// ============================================================

/**
 * Initialize the parallel tools system.
 * Must be called during extension activation.
 *
 * @param extensionPath - The extension's installation path
 */
export async function initialize(extensionPath: string): Promise<void> {
  powerShellModulePath = path.join(
    extensionPath,
    "lib",
    "powershell",
    "ParForPowerShellCP.psm1"
  );

  // Ensure temp directory exists
  if (!fs.existsSync(DEFAULT_TEMP_DIR)) {
    fs.mkdirSync(DEFAULT_TEMP_DIR, { recursive: true });
  }

  // Initialize supervisor
  const workspacePath =
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "";

  try {
    await supervisorBridge.initialize(extensionPath, workspacePath);
    console.log(
      `[ParallelTools] Initialized with supervisor and module: ${powerShellModulePath}`
    );
  } catch (error) {
    console.error("[ParallelTools] Failed to initialize supervisor:", error);
    throw error;
  }
}

/**
 * Get the temp directory path for job files.
 * Creates it if it doesn't exist.
 */
function getTempDir(customPath?: string): string {
  const dir = customPath || DEFAULT_TEMP_DIR;

  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return dir;
}

/**
 * Generate a unique job ID
 */
function generateJobId(): string {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 11);
  return `job_${timestamp}_${random}`;
}

// ============================================================
// CORE API: JOB MANAGEMENT
// ============================================================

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
export async function startParallelJob(
  operation: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  const jobId = generateJobId();
  const tempDir = getTempDir(options.tempDir);
  const jobPaths = resolveCyberneticJobPaths(jobId, tempDir);

  // Create job tracking object
  const job: ParallelJob = {
    jobId,
    status: "pending",
    startTime: new Date(),
    signalPath: jobPaths.signalPath,
    resultPath: jobPaths.resultPath,
    cancelSignalPath: jobPaths.cancelSignalPath,
    operation,
  };

  activeJobs.set(jobId, job);

  // Build PowerShell script for the job
  const throttleLimit = options.throttleLimit || "default";
  const psScript = buildPowerShellCommand(
    jobId,
    operation,
    job.signalPath,
    job.resultPath,
    job.cancelSignalPath,
    throttleLimit
  );

  // Execute via supervisor (non-blocking)
  await executeShellAsync(jobId, psScript, options);

  job.status = "running";

  // Show progress if requested
  if (options.showProgress) {
    vscode.window.showInformationMessage(`⚡ Parallel job ${jobId} started`);
  }

  console.log(`[ParallelTools] Started job ${jobId}`);

  return jobId;
}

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
export async function checkJobStatus(jobId: string): Promise<JobStatus | null> {
  const job = activeJobs.get(jobId);

  if (!job) {
    return null;
  }

  // If already in terminal state, return cached status
  if (["completed", "failed", "cancelled"].includes(job.status)) {
    return job.status;
  }

  const cyberneticStatus = getCyberneticJobStatus(job);
  if (cyberneticStatus) {
    job.status = cyberneticStatus.status;
    job.itemCount = cyberneticStatus.itemCount;
    job.error = cyberneticStatus.error;

    if (cyberneticStatus.resultPath) {
      job.resultPath = cyberneticStatus.resultPath;
    }

    if (
      ["completed", "failed", "cancelled"].includes(cyberneticStatus.status)
    ) {
      job.endTime = cyberneticStatus.timestamp
        ? new Date(cyberneticStatus.timestamp)
        : new Date();
    }

    return cyberneticStatus.status;
  }

  // Check for user-requested cancellation
  if (fs.existsSync(job.cancelSignalPath)) {
    job.status = "cancelled";
    job.endTime = new Date();
    return "cancelled";
  }

  // Check for completion signal file
  if (fs.existsSync(job.signalPath)) {
    try {
      const signalContent = fs.readFileSync(job.signalPath, "utf-8");
      const signal: JobSignal = JSON.parse(signalContent);

      // Update job with signal data
      job.status = signal.status as JobStatus;
      job.endTime = new Date();
      job.itemCount = signal.itemCount;
      job.error = signal.error;

      console.log(
        `[ParallelTools] Job ${jobId} ${signal.status} (${
          signal.itemCount || 0
        } items)`
      );

      return job.status;
    } catch (error) {
      // Signal file exists but is incomplete/corrupted, continue polling
      console.warn(
        `[ParallelTools] Could not parse signal for ${jobId}:`,
        error
      );
    }
  }

  // Fallback: Check result file stability
  if (fs.existsSync(job.resultPath)) {
    const stats = fs.statSync(job.resultPath);
    const ageMs = Date.now() - stats.mtimeMs;

    // If file hasn't been modified in 3 seconds, consider job done
    if (ageMs > 5000) {
      job.status = "completed";
      job.endTime = new Date();
      console.log(
        `[ParallelTools] Job ${jobId} completed (detected via file stability)`
      );
      return "completed";
    }
  }

  // Check for timeout (use default timeout for now)
  const elapsedMs = Date.now() - job.startTime.getTime();

  if (elapsedMs > DEFAULT_TIMEOUT_MS) {
    job.status = "failed";
    job.endTime = new Date();
    job.error = `Job timed out after ${DEFAULT_TIMEOUT_MS}ms`;
    console.warn(`[ParallelTools] Job ${jobId} timed out`);
    return "failed";
  }

  return "running";
}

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
export async function pollJobUntilComplete(
  jobId: string,
  onProgress?: (status: JobStatus) => void
): Promise<JobStatus> {
  let status = await checkJobStatus(jobId);

  while (status && ["pending", "running"].includes(status)) {
    if (onProgress) {
      onProgress(status);
    }

    // Wait before next poll
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

    status = await checkJobStatus(jobId);
  }

  return status || "failed";
}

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
export async function getJobResults<T = any>(
  jobId: string,
  keepFiles: boolean = false
): Promise<T[] | null> {
  const job = activeJobs.get(jobId);

  if (!job) {
    console.warn(`[ParallelTools] Job ${jobId} not found`);
    return null;
  }

  if (!fs.existsSync(job.resultPath)) {
    console.warn(`[ParallelTools] Result file not found for ${jobId}`);
    return null;
  }

  try {
    const cyberneticResults = readCyberneticJobResults<T>(job.resultPath);
    if (cyberneticResults) {
      console.log(
        `[ParallelTools] Retrieved ${cyberneticResults.length} results for ${jobId}`
      );

      if (!keepFiles) {
        cleanupJobFiles(job);
        activeJobs.delete(jobId);
      }

      return cyberneticResults;
    }

    // Read JSONL file (one JSON object per line)
    const content = fs.readFileSync(job.resultPath, "utf-8");
    const results = content
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as T);

    console.log(
      `[ParallelTools] Retrieved ${results.length} results for ${jobId}`
    );

    // Cleanup files unless requested to keep
    if (!keepFiles) {
      cleanupJobFiles(job);
      activeJobs.delete(jobId);
    }

    return results;
  } catch (error) {
    console.error(
      `[ParallelTools] Failed to read results for ${jobId}:`,
      error
    );
    job.status = "failed";
    job.error = `Failed to parse results: ${error}`;
    return null;
  }
}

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
export async function cancelJob(jobId: string): Promise<boolean> {
  const job = activeJobs.get(jobId);

  if (!job) {
    console.warn(`[ParallelTools] Cannot cancel ${jobId}: job not found`);
    return false;
  }

  if (job.status !== "running" && job.status !== "pending") {
    console.warn(
      `[ParallelTools] Cannot cancel ${jobId}: job is ${job.status}`
    );
    return false;
  }

  try {
    if (requestCyberneticJobCancellation(job)) {
      job.status = "cancelled";
      console.log(`[ParallelTools] Cancellation signal sent for ${jobId}`);
      return true;
    }

    // Create cancellation signal file
    const cancelSignal = {
      jobId: jobId,
      cancelledAt: new Date().toISOString(),
      reason: "user_requested",
    };

    fs.writeFileSync(
      job.cancelSignalPath,
      JSON.stringify(cancelSignal, null, 2),
      "utf-8"
    );

    job.status = "cancelled";
    console.log(`[ParallelTools] Cancellation signal sent for ${jobId}`);

    return true;
  } catch (error) {
    console.error(`[ParallelTools] Failed to cancel ${jobId}:`, error);
    return false;
  }
}

/**
 * Cancel all running jobs.
 * Useful for cleanup during extension deactivation.
 *
 * @returns Number of jobs cancelled
 */
export function cancelAllJobs(): number {
  const runningJobs = Array.from(activeJobs.values()).filter(
    (j) => j.status === "running" || j.status === "pending"
  );

  console.log(`[ParallelTools] Cancelling ${runningJobs.length} running jobs`);

  let cancelled = 0;
  for (const job of runningJobs) {
    cancelJob(job.jobId).then((success) => {
      if (success) cancelled++;
    });
  }

  return cancelled;
}

/**
 * Get information about a job.
 *
 * @param jobId - The job to query
 * @returns Job object or null if not found
 */
export function getJobInfo(jobId: string): ParallelJob | null {
  return activeJobs.get(jobId) || null;
}

/**
 * Get all active jobs.
 *
 * @returns Array of all tracked jobs
 */
export function getAllJobs(): ParallelJob[] {
  return Array.from(activeJobs.values());
}

/**
 * Get jobs by status.
 *
 * @param status - Filter by this status
 * @returns Array of matching jobs
 */
export function getJobsByStatus(status: JobStatus): ParallelJob[] {
  return Array.from(activeJobs.values()).filter((j) => j.status === status);
}

// ============================================================
// SIMPLE USER-FACING API (for Copilot)
// ============================================================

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
export async function parfor(
  count: number,
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  const throttle = options.throttleLimit
    ? `-ThrottleLimit ${options.throttleLimit}`
    : "";
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    parfor ${count} { ${scriptBlock} } ${throttle}
  `.trim();
  return executeParallelScript(script, options);
}

/**
 * Execute a parallel foreach operation.
 * Simple wrapper that Copilot can easily use.
 *
 * @param items - Array of items to process in parallel
 * @param scriptBlock - PowerShell scriptblock to execute per item
 * @param options - Optional job configuration
 * @returns Job ID
 *
 * @example
 * ```typescript
 * const files = ['file1.txt', 'file2.txt', 'file3.txt'];
 * const jobId = await parforeach(
 *   files,
 *   '{ param($f) Get-Content $f }'
 * );
 * ```
 */
export async function parrange(
  range: number[] | [number, number],
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  let rangeExpr: string;
  if (Array.isArray(range) && range.length === 2) {
    rangeExpr = `(${range[0]}..${range[1]})`;
  } else {
    rangeExpr = `@(${range.join(",")})`;
  }
  const throttle = options.throttleLimit
    ? `-ThrottleLimit ${options.throttleLimit}`
    : "";
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    parrange ${rangeExpr} { ${scriptBlock} } ${throttle}
  `.trim();
  return executeParallelScript(script, options);
}

/**
 * Execute a parallel range operation.
 *
 * @param range - Numeric range as [start, end] tuple or array of numbers
 * @param scriptBlock - PowerShell scriptblock to execute per item
 * @param options - Optional job configuration
 * @returns Job ID
 *
 * @example
 * ```typescript
 * // Range as tuple
 * const jobId = await parrange([1, 1000], '{ param($n) $n * $n }');
 *
 * // Range as array
 * const jobId = await parrange([1, 5, 10, 15, 20], '{ param($n) $n * 2 }');
 * ```
 */
export async function parrange(
  range: number[] | [number, number],
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  let rangeExpr: string;
  if (Array.isArray(range) && range.length === 2) {
    rangeExpr = `(${range[0]}..${range[1]})`;
  } else {
    rangeExpr = `@(${range.join(",")})`;
  }
  const throttle = options.throttleLimit
    ? `-ThrottleLimit ${options.throttleLimit}`
    : "";
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    parrange ${rangeExpr} { ${scriptBlock} } ${throttle}
  `.trim();
  return executeParallelScript(script, options);
}

/**
 * Execute a parallel while loop.
 * Continues while condition evaluates to true.
 *
 * @param condition - PowerShell condition scriptblock
 * @param scriptBlock - PowerShell scriptblock to execute per iteration
 * @param options - Optional job configuration
 * @returns Job ID
 *
 * @example
 * ```typescript
 * const jobId = await parwhile(
 *   '{ $script:count -lt 100 }',
 *   '{ $script:count++; "Item $count" }'
 * );
 * ```
 */
export async function parwhile(
  condition: string,
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  const throttle = options.throttleLimit
    ? `-ThrottleLimit ${options.throttleLimit}`
    : "";
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    parwhile { ${condition} } { ${scriptBlock} } ${throttle}
  `.trim();
  return executeParallelScript(script, options);
}

/**
 * Execute a parallel until loop.
 * Continues until condition evaluates to true.
 *
 * @param condition - PowerShell condition scriptblock
 * @param scriptBlock - PowerShell scriptblock to execute per iteration
 * @param options - Optional job configuration
 * @returns Job ID
 *
 * @example
 * ```typescript
 * const jobId = await paruntil(
 *   '{ $script:done }',
 *   '{ Test-Condition; if ($result) { $script:done = $true } }'
 * );
 * ```
 */
export async function paruntil(
  condition: string,
  scriptBlock: string,
  options: ParallelJobOptions = {}
): Promise<string> {
  const throttle = options.throttleLimit
    ? `-ThrottleLimit ${options.throttleLimit}`
    : "";
  const script = `
    Import-Module '${getModulePath("ParForPowerShellCP.psm1")}'
    paruntil { ${condition} } { ${scriptBlock} } ${throttle}
  `.trim();
  return executeParallelScript(script, options);
}
// ============================================================
// HELPER FUNCTIONS
// ============================================================

/**
 * Build the PowerShell command to execute a parallel job.
 */
function buildPowerShellCommand(
  jobId: string,
  operation: string,
  signalPath: string,
  resultPath: string,
  cancelSignalPath: string,
  throttleLimit: number | string
): string {
  // Escape paths for PowerShell
  const escapedSignal = signalPath.replace(/\\/g, "\\\\");
  const escapedResult = resultPath.replace(/\\/g, "\\\\");
  const escapedCancel = cancelSignalPath.replace(/\\/g, "\\\\");
  const escapedModule = powerShellModulePath.replace(/\\/g, "\\\\");

  return `
Import-Module "${escapedModule}" -Force

Invoke-ParallelJobWithSignal \`
    -JobId "${jobId}" \`
    -SignalPath "${escapedSignal}" \`
    -ResultPath "${escapedResult}" \`
    -CancelSignalPath "${escapedCancel}" \`
    -ScriptBlock {
        ${operation}
    }
`.trim();
}

/**
 * Execute PowerShell command asynchronously via supervisor.
 * Non-blocking dispatch to supervisor shell.
 */
async function executeShellAsync(
  jobId: string,
  script: string,
  options: ParallelJobOptions = {}
): Promise<void> {
  console.log(`[ParallelTools] Dispatching job ${jobId} to supervisor`);

  try {
    const result = await supervisorBridge.startParallelJob(jobId, script, {
      visible: options.visible || false,
      terminalName: options.terminalName,
      throttleLimit: options.throttleLimit,
    });

    console.log(
      `[ParallelTools] Job ${jobId} dispatched - worker PID: ${result.pid}, visible: ${result.visible}`
    );
  } catch (error) {
    console.error(`[ParallelTools] Failed to dispatch job ${jobId}:`, error);
    throw error;
  }
}

/**
 * Clean up temporary files for a job.
 */
function cleanupJobFiles(job: ParallelJob): void {
  const cleanedByCybernetics = clearCyberneticJobArtifacts([
    job.signalPath,
    job.resultPath,
    job.cancelSignalPath,
  ]);

  if (cleanedByCybernetics) {
    return;
  }

  const files = [job.signalPath, job.resultPath, job.cancelSignalPath];

  files.forEach((filePath) => {
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        console.log(`[ParallelTools] Cleaned up ${path.basename(filePath)}`);
      }
    } catch (error) {
      console.warn(`[ParallelTools] Failed to delete ${filePath}:`, error);
    }
  });
}

/**
 * Shutdown parallel tools system.
 * Should be called during extension deactivation.
 */
export async function shutdown(): Promise<void> {
  console.log("[ParallelTools] Shutting down...");

  // Cancel all running jobs
  const cancelledCount = cancelAllJobs();
  console.log(`[ParallelTools] Cancelled ${cancelledCount} running jobs`);

  // Shutdown supervisor
  await supervisorBridge.shutdown();

  console.log("[ParallelTools] Shutdown complete");
}

function resolveCyberneticJobPaths(
  jobId: string,
  tempDir: string
): CyberneticJobPaths {
  const result = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Get-CyberneticJobPaths",
    {
      JobId: jobId,
      JobRoot: tempDir,
    }
  );

  if (
    result &&
    typeof result.signalPath === "string" &&
    typeof result.resultPath === "string" &&
    typeof result.cancelSignalPath === "string"
  ) {
    return {
      jobId: typeof result.jobId === "string" ? result.jobId : jobId,
      jobRoot: typeof result.jobRoot === "string" ? result.jobRoot : tempDir,
      signalPath: result.signalPath,
      resultPath: result.resultPath,
      cancelSignalPath: result.cancelSignalPath,
      storePath:
        typeof result.storePath === "string" ? result.storePath : undefined,
    };
  }

  return {
    jobId,
    jobRoot: tempDir,
    signalPath: path.join(tempDir, `${jobId}.signal`),
    resultPath: path.join(tempDir, `${jobId}.jsonl`),
    cancelSignalPath: path.join(tempDir, `${jobId}_cancel.signal`),
  };
}

function getCyberneticJobStatus(
  job: ParallelJob
): CyberneticJobStatusInfo | null {
  const result = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Get-CyberneticJobStatus",
    {
      JobId: job.jobId,
      SignalPath: job.signalPath,
      ResultPath: job.resultPath,
      CancelSignalPath: job.cancelSignalPath,
      StartTime: job.startTime.toISOString(),
      TimeoutMilliseconds: DEFAULT_TIMEOUT_MS,
    }
  );

  if (!result || !isJobStatus(result.status)) {
    return null;
  }

  return {
    jobId: typeof result.jobId === "string" ? result.jobId : job.jobId,
    status: result.status,
    timestamp: typeof result.timestamp === "string" ? result.timestamp : undefined,
    resultPath:
      typeof result.resultPath === "string" ? result.resultPath : undefined,
    itemCount:
      typeof result.itemCount === "number" ? result.itemCount : undefined,
    error: typeof result.error === "string" ? result.error : undefined,
  };
}

function readCyberneticJobResults<T = any>(resultPath: string): T[] | null {
  const result = invokeCybernetics<unknown>(
    "CyberneticAutomata.psm1",
    "Read-CyberneticJobResults",
    {
      ResultPath: resultPath,
    },
    { forceArray: true }
  );

  if (!result) {
    return null;
  }

  return (Array.isArray(result) ? result : [result]) as T[];
}

function requestCyberneticJobCancellation(job: ParallelJob): boolean {
  const result = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Request-CyberneticJobCancellation",
    {
      JobId: job.jobId,
      CancelSignalPath: job.cancelSignalPath,
      Reason: "user_requested",
    }
  );

  return Boolean(result?.acknowledged);
}

function clearCyberneticJobArtifacts(paths: string[]): boolean {
  const result = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Clear-CyberneticJobArtifacts",
    {
      Paths: paths,
    }
  );

  if (!result) {
    return false;
  }

  const removedPaths = Array.isArray(result.removedPaths)
    ? result.removedPaths.filter((value): value is string => typeof value === "string")
    : [];

  for (const removedPath of removedPaths) {
    console.log(`[ParallelTools] Cleaned up ${path.basename(removedPath)}`);
  }

  return true;
}
