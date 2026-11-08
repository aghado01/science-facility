// src/toolbelt/parallel-tools.ts

import { executePowerShell } from './safe-shell';
import _ as fs from 'fs';
import _ as path from 'path';
import \* as os from 'os';

// ============================================================
// JOB MANAGEMENT
// ============================================================

interface ParallelJob {
jobId: string;
status: 'running' | 'completed' | 'failed' | 'timeout';
startTime: Date;
resultPath: string;
signalPath: string;
error?: string;
itemCount?: number;
}

const activeJobs = new Map<string, ParallelJob>();

export async function startParallelJob(
script: string,
options?: { throttleLimit?: number }
): Promise<{ jobId: string; message: string }> {
/\*\*

- 1.  Generate unique jobId and temp paths
- 2.  Wrap script with result/signal file writing
- 3.  Execute PowerShell asynchronously (don't await)
- 4.  Track job in activeJobs map
- 5.  Start polling in background
- 6.  Return jobId immediately
      \*/

const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
const resultPath = path.join(os.tmpdir(), `${jobId}_results.jsonl`);
const signalPath = path.join(os.tmpdir(), `${jobId}_signal.json`);

// Wrap script with signal writing
const wrappedScript = `
Import-Module '${getParForModulePath()}'

    # Execute user script
    $results = & {
      ${script}
    }

    # Write results to JSONL
    $results | ForEach-Object {
      $_ | ConvertTo-Json -Compress -Depth 10
    } | Set-Content '${resultPath}'

    # Write signal file (phone home)
    @{
      jobId = '${jobId}'
      status = 'completed'
      timestamp = (Get-Date).ToString('o')
      resultPath = '${resultPath}'
      itemCount = $results.Count
    } | ConvertTo-Json | Set-Content '${signalPath}'

`;

// Execute async (fire and forget)
executePowerShellAsync(wrappedScript);

// Track job
const job: ParallelJob = {
jobId,
status: 'running',
startTime: new Date(),
resultPath,
signalPath
};
activeJobs.set(jobId, job);

// Start polling
pollJobStatus(job);

return {
jobId,
message: `⚡ Parallel job ${jobId} started. Check status with job ID.`
};
}

async function pollJobStatus(job: ParallelJob): Promise<void> {
/\*\*

- Dual detection strategy:
- 1.  Check for signal file (phone home)
- 2.  Fallback: Check if result file exists and stable
- 3.  Timeout after 5 minutes
- 4.  Poll every 2 seconds
      \*/

const maxWaitMs = 300000; // 5 minutes
const pollIntervalMs = 2000;

const pollInterval = setInterval(async () => {
try {
// Strategy 1: Check signal file
if (fs.existsSync(job.signalPath)) {
clearInterval(pollInterval);
const signal = JSON.parse(fs.readFileSync(job.signalPath, 'utf-8'));
completeJob(job.jobId, signal);
fs.unlinkSync(job.signalPath); // Cleanup
return;
}

      // Strategy 2: Check result file stability
      if (fs.existsSync(job.resultPath)) {
        const stats = fs.statSync(job.resultPath);
        const ageMs = Date.now() - stats.mtimeMs;

        if (ageMs > 3000) {  // Stable for 3 seconds
          clearInterval(pollInterval);
          completeJobFromFile(job.jobId);
          return;
        }
      }

      // Strategy 3: Timeout check
      const elapsedMs = Date.now() - job.startTime.getTime();
      if (elapsedMs > maxWaitMs) {
        clearInterval(pollInterval);
        failJob(job.jobId, 'Job timed out after 5 minutes');
      }

    } catch (error: any) {
      clearInterval(pollInterval);
      failJob(job.jobId, error.message);
    }

}, pollIntervalMs);
}

function completeJob(jobId: string, signal: any): void {
/\*\*

- Mark job as completed
- Update with signal data
- Show VS Code notification
  \*/
  const job = activeJobs.get(jobId);
  if (!job) return;

job.status = 'completed';
job.itemCount = signal.itemCount;

// Notification
vscode.window.showInformationMessage(
`✅ Parallel job ${jobId} completed: ${signal.itemCount} items`
);
}

function completeJobFromFile(jobId: string): void {
/\*\*

- Fallback completion (signal missed)
- Read result file and count lines
- Mark job complete
  \*/
  const job = activeJobs.get(jobId);
  if (!job) return;

const lines = fs.readFileSync(job.resultPath, 'utf-8')
.split('\n')
.filter(l => l.trim());

job.status = 'completed';
job.itemCount = lines.length;

vscode.window.showInformationMessage(
`✅ Job ${jobId} completed: ${lines.length} items (fallback detection)`
);
}

function failJob(jobId: string, error: string): void {
const job = activeJobs.get(jobId);
if (!job) return;

job.status = 'failed';
job.error = error;

vscode.window.showErrorMessage(`❌ Job ${jobId} failed: ${error}`);
}

export function getJobStatus(jobId: string): ParallelJob | undefined {
return activeJobs.get(jobId);
}

export function getJobResults(jobId: string): any[] {
/\*\*

- Read and parse JSONL results file
- Return array of parsed objects
  \*/
  const job = activeJobs.get(jobId);
  if (!job || job.status !== 'completed') {
  return [];
  }

return fs.readFileSync(job.resultPath, 'utf-8')
.split('\n')
.filter(l => l.trim())
.map(l => JSON.parse(l));
}

function getParForModulePath(): string {
return path.join(\_\_dirname, '..', '..', 'lib', 'powershell', 'ParForPowerShell.psm1');
}

function executePowerShellAsync(script: string): void {
/\*\*

- Execute PowerShell without waiting
- Uses child_process.spawn in detached mode
  \*/
  const { spawn } = require('child_process');

const ps = spawn('pwsh', ['-NoProfile', '-Command', script], {
detached: true,
stdio: 'ignore'
});

ps.unref(); // Don't keep parent alive
}
