"use strict";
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
exports.initialize = initialize;
exports.startParallelJob = startParallelJob;
exports.checkJobStatus = checkJobStatus;
exports.pollJobUntilComplete = pollJobUntilComplete;
exports.getJobResults = getJobResults;
exports.cancelJob = cancelJob;
exports.cancelAllJobs = cancelAllJobs;
exports.getJobInfo = getJobInfo;
exports.getAllJobs = getAllJobs;
exports.getJobsByStatus = getJobsByStatus;
exports.parforeach = parforeach;
exports.parfor = parfor;
exports.parrange = parrange;
exports.shutdown = shutdown;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const supervisor_bridge_1 = require("./supervisor-bridge");
// ============================================================
// MODULE STATE
// ============================================================
/** Active jobs tracked by the extension */
const activeJobs = new Map();
/** Default temp directory for job files */
const DEFAULT_TEMP_DIR = path.join(os.tmpdir(), "vscode-copilot-jobs");
/** Polling interval in milliseconds */
const POLL_INTERVAL_MS = 2000;
/** Default timeout in milliseconds (5 minutes) */
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
/** Path to PowerShell module */
let powerShellModulePath;
// ============================================================
// INITIALIZATION
// ============================================================
/**
 * Initialize the parallel tools system.
 * Must be called during extension activation.
 *
 * @param extensionPath - The extension's installation path
 */
async function initialize(extensionPath) {
    powerShellModulePath = path.join(extensionPath, "lib", "powershell", "ParForPowerShellCP.psm1");
    // Ensure temp directory exists
    if (!fs.existsSync(DEFAULT_TEMP_DIR)) {
        fs.mkdirSync(DEFAULT_TEMP_DIR, { recursive: true });
    }
    // Initialize supervisor
    const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || "";
    try {
        await supervisor_bridge_1.supervisorBridge.initialize(extensionPath, workspacePath);
        console.log(`[ParallelTools] Initialized with supervisor and module: ${powerShellModulePath}`);
    }
    catch (error) {
        console.error("[ParallelTools] Failed to initialize supervisor:", error);
        throw error;
    }
}
/**
 * Get the temp directory path for job files.
 * Creates it if it doesn't exist.
 */
function getTempDir(customPath) {
    const dir = customPath || DEFAULT_TEMP_DIR;
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
}
/**
 * Generate a unique job ID
 */
function generateJobId() {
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
async function startParallelJob(operation, options = {}) {
    const jobId = generateJobId();
    const tempDir = getTempDir(options.tempDir);
    const signalPath = path.join(tempDir, `${jobId}.signal`);
    const resultPath = path.join(tempDir, `${jobId}.jsonl`);
    const cancelSignalPath = path.join(tempDir, `${jobId}_cancel.signal`);
    // Create job tracking object
    const job = {
        jobId,
        status: "pending",
        startTime: new Date(),
        signalPath,
        resultPath,
        cancelSignalPath,
        operation,
    };
    activeJobs.set(jobId, job);
    // Build PowerShell script for the job
    const throttleLimit = options.throttleLimit || "default";
    const psScript = buildPowerShellCommand(jobId, operation, signalPath, resultPath, cancelSignalPath, throttleLimit);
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
async function checkJobStatus(jobId) {
    const job = activeJobs.get(jobId);
    if (!job) {
        return null;
    }
    // If already in terminal state, return cached status
    if (["completed", "failed", "cancelled"].includes(job.status)) {
        return job.status;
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
            const signal = JSON.parse(signalContent);
            // Update job with signal data
            job.status = signal.status;
            job.endTime = new Date();
            job.itemCount = signal.itemCount;
            job.error = signal.error;
            console.log(`[ParallelTools] Job ${jobId} ${signal.status} (${signal.itemCount || 0} items)`);
            return job.status;
        }
        catch (error) {
            // Signal file exists but is incomplete/corrupted, continue polling
            console.warn(`[ParallelTools] Could not parse signal for ${jobId}:`, error);
        }
    }
    // Fallback: Check result file stability
    if (fs.existsSync(job.resultPath)) {
        const stats = fs.statSync(job.resultPath);
        const ageMs = Date.now() - stats.mtimeMs;
        // If file hasn't been modified in 3 seconds, consider job done
        if (ageMs > 3000) {
            job.status = "completed";
            job.endTime = new Date();
            console.log(`[ParallelTools] Job ${jobId} completed (detected via file stability)`);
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
async function pollJobUntilComplete(jobId, onProgress) {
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
async function getJobResults(jobId, keepFiles = false) {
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
        // Read JSONL file (one JSON object per line)
        const content = fs.readFileSync(job.resultPath, "utf-8");
        const results = content
            .split("\n")
            .filter((line) => line.trim())
            .map((line) => JSON.parse(line));
        console.log(`[ParallelTools] Retrieved ${results.length} results for ${jobId}`);
        // Cleanup files unless requested to keep
        if (!keepFiles) {
            cleanupJobFiles(job);
            activeJobs.delete(jobId);
        }
        return results;
    }
    catch (error) {
        console.error(`[ParallelTools] Failed to read results for ${jobId}:`, error);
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
async function cancelJob(jobId) {
    const job = activeJobs.get(jobId);
    if (!job) {
        console.warn(`[ParallelTools] Cannot cancel ${jobId}: job not found`);
        return false;
    }
    if (job.status !== "running" && job.status !== "pending") {
        console.warn(`[ParallelTools] Cannot cancel ${jobId}: job is ${job.status}`);
        return false;
    }
    try {
        // Create cancellation signal file
        const cancelSignal = {
            jobId: jobId,
            cancelledAt: new Date().toISOString(),
            reason: "user_requested",
        };
        fs.writeFileSync(job.cancelSignalPath, JSON.stringify(cancelSignal, null, 2), "utf-8");
        job.status = "cancelled";
        console.log(`[ParallelTools] Cancellation signal sent for ${jobId}`);
        return true;
    }
    catch (error) {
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
function cancelAllJobs() {
    const runningJobs = Array.from(activeJobs.values()).filter((j) => j.status === "running" || j.status === "pending");
    console.log(`[ParallelTools] Cancelling ${runningJobs.length} running jobs`);
    let cancelled = 0;
    for (const job of runningJobs) {
        cancelJob(job.jobId).then((success) => {
            if (success)
                cancelled++;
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
function getJobInfo(jobId) {
    return activeJobs.get(jobId) || null;
}
/**
 * Get all active jobs.
 *
 * @returns Array of all tracked jobs
 */
function getAllJobs() {
    return Array.from(activeJobs.values());
}
/**
 * Get jobs by status.
 *
 * @param status - Filter by this status
 * @returns Array of matching jobs
 */
function getJobsByStatus(status) {
    return Array.from(activeJobs.values()).filter((j) => j.status === status);
}
// ============================================================
// SIMPLE USER-FACING API (for Copilot)
// ============================================================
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
async function parforeach(items, scriptBlock, options = {}) {
    const throttle = options.throttleLimit
        ? `-ThrottleLimit ${options.throttleLimit}`
        : "";
    const operation = `parforeach (${items}) ${scriptBlock} ${throttle}`;
    return startParallelJob(operation, options);
}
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
async function parfor(count, scriptBlock, options = {}) {
    const throttle = options.throttleLimit
        ? `-ThrottleLimit ${options.throttleLimit}`
        : "";
    const operation = `parfor ${count} ${scriptBlock} ${throttle}`;
    return startParallelJob(operation, options);
}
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
async function parrange(range, scriptBlock, options = {}) {
    const throttle = options.throttleLimit
        ? `-ThrottleLimit ${options.throttleLimit}`
        : "";
    const operation = `parrange (${range}) ${scriptBlock} ${throttle}`;
    return startParallelJob(operation, options);
}
// ============================================================
// HELPER FUNCTIONS
// ============================================================
/**
 * Build the PowerShell command to execute a parallel job.
 */
function buildPowerShellCommand(jobId, operation, signalPath, resultPath, cancelSignalPath, throttleLimit) {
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
async function executeShellAsync(jobId, script, options = {}) {
    console.log(`[ParallelTools] Dispatching job ${jobId} to supervisor`);
    try {
        const result = await supervisor_bridge_1.supervisorBridge.startParallelJob(jobId, script, {
            visible: options.visible || false,
            terminalName: options.terminalName,
            throttleLimit: options.throttleLimit,
        });
        console.log(`[ParallelTools] Job ${jobId} dispatched - worker PID: ${result.pid}, visible: ${result.visible}`);
    }
    catch (error) {
        console.error(`[ParallelTools] Failed to dispatch job ${jobId}:`, error);
        throw error;
    }
}
/**
 * Clean up temporary files for a job.
 */
function cleanupJobFiles(job) {
    const files = [job.signalPath, job.resultPath, job.cancelSignalPath];
    files.forEach((filePath) => {
        try {
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                console.log(`[ParallelTools] Cleaned up ${path.basename(filePath)}`);
            }
        }
        catch (error) {
            console.warn(`[ParallelTools] Failed to delete ${filePath}:`, error);
        }
    });
}
/**
 * Shutdown parallel tools system.
 * Should be called during extension deactivation.
 */
async function shutdown() {
    console.log("[ParallelTools] Shutting down...");
    // Cancel all running jobs
    const cancelledCount = cancelAllJobs();
    console.log(`[ParallelTools] Cancelled ${cancelledCount} running jobs`);
    // Shutdown supervisor
    await supervisor_bridge_1.supervisorBridge.shutdown();
    console.log("[ParallelTools] Shutdown complete");
}
//# sourceMappingURL=parallel-tools.js.map