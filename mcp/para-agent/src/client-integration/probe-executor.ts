/**
 * Default bounded process probe executor for `runReadiness()`.
 *
 * Executes one readiness command probe with verbatim compiled environment,
 * bounded stdout/stderr capture, timeout termination, and confirmed close.
 */

import { spawn } from "node:child_process";

export type ProbeRequest =
  | { readonly kind: "command"; readonly executable: string; readonly argv: readonly string[]; readonly probe_id: string }
  | { readonly kind: "static"; readonly probe_id: string };

export function compileProbeRequest(kind: ProbeRequest["kind"], id: string, executable: string, argv: string[]): ProbeRequest {
  return kind === "command"
    ? { kind, executable, argv: [...argv], probe_id: id }
    : { kind, probe_id: id };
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

interface Probe {
  readonly dimension: string;
  readonly request: ProbeRequest;
}

export type ProbeExecutor = (input: Probe & {
  readonly signal: AbortSignal;
  readonly maxOutputBytes: number;
}) => Promise<ProbeResult>;

export function executeProbe(executor: ProbeExecutor, probe: Probe, signal: AbortSignal, maxOutputBytes: number) {
  return executor({ dimension: probe.dimension, request: probe.request, signal, maxOutputBytes });
}

export function createProcessProbeExecutor(context: ProbeExecutionContext): ProbeExecutor {
  return async ({ request, signal, maxOutputBytes: maxBytes }) => {
    if (request.kind !== "command") throw new Error("expected command probe");

    return new Promise<ProbeResult>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error("probe aborted"));
        return;
      }

      let child;
      try {
        child = spawn(request.executable, [...request.argv], {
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
      signal.addEventListener("abort", onAbort, { once: true });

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
        signal.removeEventListener("abort", onAbort);
        reject(error);
      });

      child.once("close", (code) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", onAbort);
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
