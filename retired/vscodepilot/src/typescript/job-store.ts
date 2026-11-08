/**
 * Persistent Job Store Implementation
 *
 * Adds write/rehydrate functionality to parallel-tools.ts for jobs.jsonl
 */

import * as fs from "fs";
import * as path from "path";
import { invokeCybernetics } from "./cybernetics-bridge";
import type { JobStatus, ParallelJob } from "./parallel-tools";

const DEFAULT_TEMP_DIR = path.join(
  process.env.TEMP || "/tmp",
  "vscode-copilot-jobs"
);
const JOBS_FILE = path.join(DEFAULT_TEMP_DIR, "jobs.jsonl");

/**
 * Persist a job to the jobs.jsonl store
 */
export async function persistJob(job: ParallelJob): Promise<void> {
  const persisted = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Write-CyberneticJobStoreRecord",
    {
      Job: job,
      JobRoot: DEFAULT_TEMP_DIR,
    }
  );

  if (persisted) {
    console.log(`[JobStore] Persisted job ${job.jobId}`);
    return;
  }

  try {
    // Ensure directory exists
    if (!fs.existsSync(DEFAULT_TEMP_DIR)) {
      fs.mkdirSync(DEFAULT_TEMP_DIR, { recursive: true });
    }

    // Append job as JSONL line
    const line = JSON.stringify(job) + "\n";
    fs.appendFileSync(JOBS_FILE, line, "utf-8");

    console.log(`[JobStore] Persisted job ${job.jobId}`);
  } catch (error) {
    console.error(`[JobStore] Failed to persist job ${job.jobId}:`, error);
  }
}

/**
 * Update an existing job in the store
 */
export async function updateJob(job: ParallelJob): Promise<void> {
  const persisted = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Write-CyberneticJobStoreRecord",
    {
      Job: job,
      JobRoot: DEFAULT_TEMP_DIR,
    }
  );

  if (persisted) {
    console.log(`[JobStore] Updated job ${job.jobId}`);
    return;
  }

  try {
    if (!fs.existsSync(JOBS_FILE)) {
      // File doesn't exist, just persist the job
      await persistJob(job);
      return;
    }

    // Read all jobs
    const content = fs.readFileSync(JOBS_FILE, "utf-8");
    const jobs = content
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as ParallelJob);

    // Update the job
    const index = jobs.findIndex((j) => j.jobId === job.jobId);
    if (index >= 0) {
      jobs[index] = job;
    } else {
      jobs.push(job);
    }

    // Rewrite file
    const newContent = jobs.map((j) => JSON.stringify(j)).join("\n") + "\n";
    fs.writeFileSync(JOBS_FILE, newContent, "utf-8");

    console.log(`[JobStore] Updated job ${job.jobId}`);
  } catch (error) {
    console.error(`[JobStore] Failed to update job ${job.jobId}:`, error);
  }
}

/**
 * Rehydrate jobs from persistent store
 * Returns map of jobId → ParallelJob
 */
export async function rehydrateJobs(): Promise<Map<string, ParallelJob>> {
  const jobs = new Map<string, ParallelJob>();

  const persistedJobs = invokeCybernetics<unknown>(
    "CyberneticAutomata.psm1",
    "Read-CyberneticJobStore",
    {
      JobRoot: DEFAULT_TEMP_DIR,
    },
    { forceArray: true }
  );

  if (persistedJobs) {
    const jobArray = (Array.isArray(persistedJobs)
      ? persistedJobs
      : [persistedJobs]) as ParallelJob[];

    console.log(`[JobStore] Rehydrating ${jobArray.length} jobs...`);

    for (const job of jobArray) {
      job.startTime = new Date(job.startTime);
      if (job.endTime) {
        job.endTime = new Date(job.endTime);
      }

      if (job.status === "running") {
        await checkOrphanedJob(job);
      }

      jobs.set(job.jobId, job);
    }

    console.log(`[JobStore] Rehydrated ${jobs.size} jobs`);
    return jobs;
  }

  try {
    if (!fs.existsSync(JOBS_FILE)) {
      console.log("[JobStore] No jobs.jsonl file found, starting fresh");
      return jobs;
    }

    const content = fs.readFileSync(JOBS_FILE, "utf-8");
    const jobArray = content
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as ParallelJob);

    console.log(`[JobStore] Rehydrating ${jobArray.length} jobs...`);

    for (const job of jobArray) {
      // Restore Date objects
      job.startTime = new Date(job.startTime);
      if (job.endTime) {
        job.endTime = new Date(job.endTime);
      }

      // Check for orphaned jobs (running when extension closed)
      if (job.status === "running") {
        await checkOrphanedJob(job);
      }

      jobs.set(job.jobId, job);
    }

    console.log(`[JobStore] Rehydrated ${jobs.size} jobs`);
    console.log(`[JobStore] Running: ${getJobCountByStatus(jobs, "running")}`);
    console.log(
      `[JobStore] Completed: ${getJobCountByStatus(jobs, "completed")}`
    );
    console.log(`[JobStore] Failed: ${getJobCountByStatus(jobs, "failed")}`);
    console.log(
      `[JobStore] Cancelled: ${getJobCountByStatus(jobs, "cancelled")}`
    );

    return jobs;
  } catch (error) {
    console.error("[JobStore] Failed to rehydrate jobs:", error);
    return jobs;
  }
}

/**
 * Check if a "running" job is actually orphaned
 * Updates job status based on signal files
 */
async function checkOrphanedJob(job: ParallelJob): Promise<void> {
  try {
    // Check if completion signal exists
    if (fs.existsSync(job.signalPath)) {
      const signal = JSON.parse(fs.readFileSync(job.signalPath, "utf-8"));
      job.status = signal.status as JobStatus;
      job.endTime = new Date(signal.timestamp);

      if (signal.error) {
        job.error = signal.error;
      }

      console.log(
        `[JobStore] Job ${job.jobId} actually ${job.status} (signal file found)`
      );
    } else {
      // No signal file, job was orphaned
      job.status = "failed";
      job.error = "Orphaned job (extension restarted before completion)";
      job.endTime = new Date();

      console.log(`[JobStore] Job ${job.jobId} marked as orphaned`);
    }
  } catch (error) {
    // Error reading signal, mark as failed
    job.status = "failed";
    job.error = `Failed to check orphan status: ${error}`;
    job.endTime = new Date();

    console.error(
      `[JobStore] Error checking orphaned job ${job.jobId}:`,
      error
    );
  }
}

/**
 * Clean up orphaned signal files
 * Removes signal/result files for completed jobs older than retention period
 */
export async function cleanupOrphanedFiles(
  retentionHours: number = 24
): Promise<number> {
  const cleanupResult = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Remove-CyberneticStaleJobArtifacts",
    {
      JobRoot: DEFAULT_TEMP_DIR,
      RetentionHours: retentionHours,
    }
  );

  if (cleanupResult && typeof cleanupResult.removedCount === "number") {
    if (cleanupResult.removedCount > 0) {
      console.log(
        `[JobStore] Cleaned up ${cleanupResult.removedCount} orphaned files`
      );
    }
    return cleanupResult.removedCount;
  }

  let cleaned = 0;

  try {
    if (!fs.existsSync(DEFAULT_TEMP_DIR)) {
      return 0;
    }

    const now = Date.now();
    const retentionMs = retentionHours * 60 * 60 * 1000;

    const files = fs.readdirSync(DEFAULT_TEMP_DIR);

    for (const file of files) {
      const filePath = path.join(DEFAULT_TEMP_DIR, file);
      const stats = fs.statSync(filePath);

      // Check if file is old enough
      if (now - stats.mtimeMs > retentionMs) {
        fs.unlinkSync(filePath);
        cleaned++;
        console.log(`[JobStore] Cleaned up old file: ${file}`);
      }
    }

    if (cleaned > 0) {
      console.log(`[JobStore] Cleaned up ${cleaned} orphaned files`);
    }
  } catch (error) {
    console.error("[JobStore] Error during cleanup:", error);
  }

  return cleaned;
}

/**
 * Compact jobs.jsonl file by removing completed/failed/cancelled jobs older than retention
 */
export async function compactJobStore(
  retentionHours: number = 24
): Promise<void> {
  const compacted = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Compress-CyberneticJobStore",
    {
      JobRoot: DEFAULT_TEMP_DIR,
      RetentionHours: retentionHours,
    }
  );

  if (compacted) {
    const removedCount =
      typeof compacted.removedCount === "number" ? compacted.removedCount : 0;
    const keptCount =
      typeof compacted.keptCount === "number" ? compacted.keptCount : 0;

    if (removedCount > 0) {
      console.log(
        `[JobStore] Compacted store: removed ${removedCount} old jobs, kept ${keptCount}`
      );
    }
    return;
  }

  try {
    if (!fs.existsSync(JOBS_FILE)) {
      return;
    }

    const content = fs.readFileSync(JOBS_FILE, "utf-8");
    const jobs = content
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as ParallelJob);

    const now = Date.now();
    const retentionMs = retentionHours * 60 * 60 * 1000;

    // Keep only recent jobs or running jobs
    const keptJobs = jobs.filter((job) => {
      if (job.status === "running" || job.status === "pending") {
        return true; // Always keep active jobs
      }

      const jobTime = job.endTime
        ? new Date(job.endTime).getTime()
        : new Date(job.startTime).getTime();
      return now - jobTime < retentionMs;
    });

    const removedCount = jobs.length - keptJobs.length;

    if (removedCount > 0) {
      const newContent =
        keptJobs.map((j) => JSON.stringify(j)).join("\n") + "\n";
      fs.writeFileSync(JOBS_FILE, newContent, "utf-8");

      console.log(
        `[JobStore] Compacted store: removed ${removedCount} old jobs, kept ${keptJobs.length}`
      );
    }
  } catch (error) {
    console.error("[JobStore] Error compacting store:", error);
  }
}

/**
 * Get count of jobs by status
 */
function getJobCountByStatus(
  jobs: Map<string, ParallelJob>,
  status: JobStatus
): number {
  return Array.from(jobs.values()).filter((j) => j.status === status).length;
}

/**
 * Delete all jobs from store (for testing)
 */
export async function clearJobStore(): Promise<void> {
  const cleared = invokeCybernetics<Record<string, unknown>>(
    "CyberneticAutomata.psm1",
    "Clear-CyberneticJobStore",
    {
      JobRoot: DEFAULT_TEMP_DIR,
    }
  );

  if (cleared?.cleared) {
    console.log("[JobStore] Cleared job store");
    return;
  }

  try {
    if (fs.existsSync(JOBS_FILE)) {
      fs.unlinkSync(JOBS_FILE);
      console.log("[JobStore] Cleared job store");
    }
  } catch (error) {
    console.error("[JobStore] Error clearing store:", error);
  }
}
