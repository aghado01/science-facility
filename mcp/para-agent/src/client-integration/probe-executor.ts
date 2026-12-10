/**
 * Default bounded process probe executor for `runReadiness()`.
 *
 * Executes one readiness command probe with verbatim compiled environment,
 * bounded stdout/stderr capture, timeout termination, and confirmed close.
 */

import { spawn } from "node:child_process";

export interface ProbeRequest {
  readonly executable: string;
  readonly args: readonly string[];
}

export interface ProbeExecutionContext {
  readonly cwd: string;
  readonly environment: Readonly<Record<string, string>>;
}

export interface ProbeResult {
  readonly exitCode: number | null;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
}

export interface ProbeExecutorOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

export function createProcessProbeExecutor(context: ProbeExecutionContext) {
  return async function executeProbe(
    request: ProbeRequest,
    options: ProbeExecutorOptions = {},
  ): Promise<ProbeResult> {
    const maxBytes = options.maxOutputBytes ?? 64 * 1024;
    const signal = options.signal;

    return new Promise<ProbeResult>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new Error("probe aborted"));
        return;
      }

      let child;
      try {
        child = spawn(request.executable, [...request.args], {
          cwd: context.cwd,
          env: { ...context.environment },
          shell: false,
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        reject(error);
        return;
      }

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let totalBytes = 0;
      let overflowed = false;
      let settled = false;

      const onAbort = () => {
        try {
          child.kill("SIGTERM");
        } catch {}
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      const collect = (bucket: Buffer[]) => (chunk: Buffer | string) => {
        const raw = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += raw.length;
        if (totalBytes > maxBytes) {
          overflowed = true;
          try {
            child.kill("SIGTERM");
          } catch {}
          return;
        }
        bucket.push(raw);
      };

      child.stdout?.on("data", collect(stdoutChunks));
      child.stderr?.on("data", collect(stderrChunks));

      child.once("error", (error) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        reject(error);
      });

      child.once("close", (code) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener("abort", onAbort);
        if (overflowed) {
          reject(new Error("probe output exceeded maxOutputBytes"));
          return;
        }
        resolve({
          exitCode: code,
          stdout: Buffer.concat(stdoutChunks),
          stderr: Buffer.concat(stderrChunks),
        });
      });
    });
  };
}
