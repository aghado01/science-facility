/**
 * Persistent Job Store Implementation
 *
 * Adds write/rehydrate functionality to parallel-tools.ts for jobs.jsonl
 */
import type { ParallelJob } from "./parallel-tools";
/**
 * Persist a job to the jobs.jsonl store
 */
export declare function persistJob(job: ParallelJob): Promise<void>;
/**
 * Update an existing job in the store
 */
export declare function updateJob(job: ParallelJob): Promise<void>;
/**
 * Rehydrate jobs from persistent store
 * Returns map of jobId → ParallelJob
 */
export declare function rehydrateJobs(): Promise<Map<string, ParallelJob>>;
/**
 * Clean up orphaned signal files
 * Removes signal/result files for completed jobs older than retention period
 */
export declare function cleanupOrphanedFiles(retentionHours?: number): Promise<number>;
/**
 * Compact jobs.jsonl file by removing completed/failed/cancelled jobs older than retention
 */
export declare function compactJobStore(retentionHours?: number): Promise<void>;
/**
 * Delete all jobs from store (for testing)
 */
export declare function clearJobStore(): Promise<void>;
//# sourceMappingURL=job-store.d.ts.map