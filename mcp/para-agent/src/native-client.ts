import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_BUFFER_BYTES = 32 * 1024 * 1024;
const DEFAULT_TERMINATION_GRACE_MS = 1_000;

export interface NativeClientOptions {
  readonly defaultTimeoutMs?: number;
  readonly maxBufferBytes?: number;
  readonly terminationGraceMs?: number;
}

export interface NativeStreamMeta {
  /** Position in the observation order shared by stdout and stderr. */
  readonly index: number;
  readonly stream: "stdout" | "stderr";
  readonly streamOffset: number;
  readonly totalObservedBytes: number;
}

export type NativeStreamCallback = (chunk: Buffer, meta: NativeStreamMeta) => void;

/** A request/response protocol may need a handshake before writing the actual prompt. */
export interface NativeChannel {
  send(bytes: Buffer, carriesPrompt?: boolean): void;
  end(): void;
}
export interface NativeDialog {
  start(channel: NativeChannel): void;
  receive(chunk: Buffer): void;
}

export interface NativeRunOptions {
  /** Omit for the client default. Use null when the caller owns the execution deadline. */
  readonly timeoutMs?: number | null | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onStdout?: NativeStreamCallback | undefined;
  readonly onStderr?: NativeStreamCallback | undefined;
}

interface NativeProcessFields extends NativeRunOptions {
  readonly dialog?: NativeDialog;
  readonly executable: string;
  readonly args: readonly string[];
  /** Overrides the reported prompt size when the prompt does not travel on stdin. */
  readonly reportedPromptBytes?: number;
  readonly cwd?: string | undefined;
  readonly env?: Readonly<Record<string, string>>;
}

/** When both prompt forms are supplied, promptBytes wins. */
export type NativeRunRequest = NativeProcessFields & (
  | { readonly prompt: string; readonly promptBytes?: undefined }
  | { readonly promptBytes: Buffer; readonly prompt?: string }
);

/** The part of a finalized invocation plan that this transport reads. */
export interface ProcessInvocationPlan {
  readonly plan_version: 1;
  readonly backend: { readonly kind: "process" };
  readonly executable: string;
  readonly argv: readonly string[];
  readonly cwd?: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly prompt:
    | { readonly kind: "stdin_utf8"; readBytes(): Uint8Array }
    | { readonly kind: "prompt_file"; readonly bytes: number };
}

export type NativeTerminationReason =
  | "cancelled"
  | "timeout"
  | "max_buffer"
  | "callback_failed"
  | "write_failed";

export type NativeOutcome = "completed" | "nonzero" | "spawn_failed" | NativeTerminationReason;

export interface NativeErrorFact {
  name: string;
  code: string | null;
  message: string;
}

export interface NativeTermination {
  requested: boolean;
  reason: NativeTerminationReason | null;
  requestedSignal: NodeJS.Signals | null;
  killAccepted: boolean | null;
  escalated: boolean;
  closed: boolean | null;
  closedAfterRequest: boolean | null;
}

export interface NativeRunResult {
  ok: boolean;
  outcome: NativeOutcome;
  executable: string;
  args: string[];
  pid: number | null;
  spawned: boolean;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  error: NativeErrorFact | null;
  prompt: { bytes: number; writeCompleted: boolean; writeCompletedAt?: string };
  stdout: Buffer;
  stderr: Buffer;
  output: {
    stdoutBytes: number;
    stderrBytes: number;
    capturedBytes: number;
    maxBufferBytes: number;
    truncated: boolean;
    observations: number;
  };
  termination: NativeTermination;
  timing: { startedAt: number; endedAt: number; durationMs: number };
}

interface FinishDetails {
  outcome: NativeOutcome;
  code?: number | null;
  childSignal?: NodeJS.Signals | null;
  error?: unknown;
}

function positiveInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive safe integer`);
  }
  return value;
}

function isWellFormedUnicode(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i++;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
  }
  return true;
}

function errorFact(error: unknown): NativeErrorFact | null {
  if (!error) return null;
  // Callbacks can throw anything, so no field is assumed to exist.
  const fact: { name?: unknown; code?: unknown; message?: unknown } = error;
  return {
    name: String(fact.name ?? "Error"),
    code: fact.code == null ? null : String(fact.code),
    message: String(fact.message ?? error),
  };
}

// Also called from JavaScript, where the compile-time contract is unavailable.
function validateRunRequest(request: NativeRunRequest): void {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    throw new TypeError("run request must be an object");
  }
  if (typeof request.executable !== "string" || request.executable.length === 0) {
    throw new TypeError("executable must be a non-empty string");
  }
  if (!Array.isArray(request.args) || request.args.some((arg: unknown) => typeof arg !== "string")) {
    throw new TypeError("args must be an array of strings");
  }
  if (request.promptBytes !== undefined) {
    if (!Buffer.isBuffer(request.promptBytes)) {
      throw new TypeError("promptBytes must be a Buffer when supplied");
    }
  } else {
    if (typeof request.prompt !== "string") {
      throw new TypeError("prompt must be a string");
    }
    if (!isWellFormedUnicode(request.prompt)) {
      throw new TypeError("prompt must be well-formed Unicode before UTF-8 encoding");
    }
  }
  if (request.cwd !== undefined && typeof request.cwd !== "string") {
    throw new TypeError("cwd must be a string when supplied");
  }
  if (request.env !== undefined) {
    if (!request.env || typeof request.env !== "object" || Array.isArray(request.env)) {
      throw new TypeError("env must be an object when supplied");
    }
    for (const [name, value] of Object.entries(request.env)) {
      if (typeof value !== "string") throw new TypeError(`env.${name} must be a string`);
    }
  }
  for (const callback of ["onStdout", "onStderr"] as const) {
    if (request[callback] !== undefined && typeof request[callback] !== "function") {
      throw new TypeError(`${callback} must be a function when supplied`);
    }
  }
}

function emptyTermination(): NativeTermination {
  return {
    requested: false,
    reason: null,
    requestedSignal: null,
    killAccepted: null,
    escalated: false,
    closed: null,
    closedAfterRequest: null,
  };
}

/**
 * Structured-CLI byte transport.
 *
 * This class deliberately does not parse output, identify events, or infer
 * application state. Callback invocation is synchronous and follows Node's
 * observed stdout/stderr event order. `meta.index` provides the shared ordering
 * witness; it does not claim an ordering stronger than the two OS pipes expose.
 */
export class ProcessNativeClient {
  defaultTimeoutMs: number;
  maxBufferBytes: number;
  terminationGraceMs: number;
  children: Set<ChildProcessWithoutNullStreams>;

  constructor(options: NativeClientOptions = {}) {
    this.defaultTimeoutMs = positiveInteger(
      options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS,
      "defaultTimeoutMs",
    );
    this.maxBufferBytes = positiveInteger(
      options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES,
      "maxBufferBytes",
    );
    this.terminationGraceMs = positiveInteger(
      options.terminationGraceMs ?? DEFAULT_TERMINATION_GRACE_MS,
      "terminationGraceMs",
    );
    this.children = new Set();
  }

  async runPlan(
    plan: ProcessInvocationPlan,
    { timeoutMs, signal, onStdout, onStderr }: NativeRunOptions = {},
  ): Promise<NativeRunResult> {
    if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
      throw new TypeError("invocation plan must be an object");
    }
    if (plan.plan_version !== 1 || plan.backend?.kind !== "process") {
      throw new TypeError("ProcessNativeClient requires a finalized v1 process invocation plan");
    }
    if (!plan.environment || typeof plan.environment !== "object" || Array.isArray(plan.environment)) {
      throw new TypeError("plan.environment must be a complete environment object");
    }
    if (!plan.prompt || (plan.prompt.kind !== "stdin_utf8" && plan.prompt.kind !== "prompt_file")) {
      throw new TypeError("plan.prompt must be a finalized stdin_utf8 or prompt_file carrier");
    }
    const isFileCarrier = plan.prompt.kind === "prompt_file";
    const promptBytes = isFileCarrier
      ? Buffer.alloc(0)
      : Buffer.from(plan.prompt.readBytes());
    return this.run({
      executable: plan.executable,
      args: [...plan.argv],
      promptBytes,
      reportedPromptBytes: isFileCarrier ? plan.prompt.bytes : promptBytes.length,
      cwd: plan.cwd,
      env: { ...plan.environment },
      timeoutMs,
      signal,
      onStdout,
      onStderr,
    });
  }

  async run(request: NativeRunRequest): Promise<NativeRunResult> {
    validateRunRequest(request);
    const { executable, args, reportedPromptBytes, timeoutMs, signal, cwd, env, onStdout, onStderr } = request;
    const effectiveTimeoutMs = timeoutMs === null ? null : positiveInteger(timeoutMs ?? this.defaultTimeoutMs, "timeoutMs");
    const promptBuffer = request.promptBytes !== undefined
      ? request.promptBytes
      : Buffer.from(request.prompt, "utf8");
    const promptByteCount = reportedPromptBytes !== undefined ? reportedPromptBytes : promptBuffer.length;
    const startedAt = Date.now();

    if (signal?.aborted) {
      return {
        ok: false,
        outcome: "cancelled",
        executable,
        args: [...args],
        pid: null,
        spawned: false,
        exitCode: null,
        signal: null,
        error: null,
        prompt: { bytes: promptBuffer.length, writeCompleted: false },
        stdout: Buffer.alloc(0),
        stderr: Buffer.alloc(0),
        output: {
          stdoutBytes: 0,
          stderrBytes: 0,
          capturedBytes: 0,
          maxBufferBytes: this.maxBufferBytes,
          truncated: false,
          observations: 0,
        },
        termination: emptyTermination(),
        timing: { startedAt, endedAt: startedAt, durationMs: 0 },
      };
    }

    return new Promise<NativeRunResult>((resolve) => {
      let child: ChildProcessWithoutNullStreams;
      try {
        child = spawn(executable, args, {
          cwd,
          env: env !== undefined ? { ...env } : { ...process.env },
          shell: false,
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch (error) {
        const endedAt = Date.now();
        resolve({
          ok: false,
          outcome: "spawn_failed",
          executable,
          args: [...args],
          pid: null,
          spawned: false,
          exitCode: null,
          signal: null,
          error: errorFact(error),
          prompt: { bytes: promptBuffer.length, writeCompleted: false },
          stdout: Buffer.alloc(0),
          stderr: Buffer.alloc(0),
          output: {
            stdoutBytes: 0,
            stderrBytes: 0,
            capturedBytes: 0,
            maxBufferBytes: this.maxBufferBytes,
            truncated: false,
            observations: 0,
          },
          termination: emptyTermination(),
          timing: { startedAt, endedAt, durationMs: endedAt - startedAt },
        });
        return;
      }

      this.children.add(child);
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      const observed = { stdout: 0, stderr: 0 };
      let capturedBytes = 0;
      let observationIndex = 0;
      let spawned = false;
      let promptWriteCompleted = false;
      let promptSent = false;
      let promptWriteCompletedAt: string | null = null;
      let forced: { outcome: NativeTerminationReason; error: unknown } | null = null;
      let settled = false;
      let closed = false;
      let timeoutTimer: NodeJS.Timeout | undefined;
      let escalationTimer: NodeJS.Timeout | undefined;
      let confirmationTimer: NodeJS.Timeout | undefined;
      const termination = emptyTermination();

      const cleanup = ({ keepChild = false } = {}): void => {
        clearTimeout(timeoutTimer);
        clearTimeout(escalationTimer);
        clearTimeout(confirmationTimer);
        signal?.removeEventListener("abort", onAbort);
        if (!keepChild) this.children.delete(child);
      };

      const makeResult = ({
        outcome,
        code = null,
        childSignal = null,
        error = null,
      }: FinishDetails): NativeRunResult => {
        const endedAt = Date.now();
        return {
          ok: outcome === "completed",
          outcome,
          executable,
          args: [...args],
          pid: child.pid ?? null,
          spawned,
          exitCode: Number.isInteger(code) ? code : null,
          signal: childSignal ?? null,
          error: errorFact(error),
          prompt: {
            bytes: promptByteCount,
            writeCompleted: promptWriteCompleted,
            ...(promptWriteCompletedAt ? { writeCompletedAt: promptWriteCompletedAt } : {}),
          },
          stdout: Buffer.concat(stdoutChunks),
          stderr: Buffer.concat(stderrChunks),
          output: {
            stdoutBytes: observed.stdout,
            stderrBytes: observed.stderr,
            capturedBytes,
            maxBufferBytes: this.maxBufferBytes,
            truncated: observed.stdout + observed.stderr > capturedBytes,
            observations: observationIndex,
          },
          termination: { ...termination },
          timing: { startedAt, endedAt, durationMs: endedAt - startedAt },
        };
      };

      const finish = (details: FinishDetails): void => {
        if (settled) return;
        settled = true;
        const keepChild = !closed && spawned;
        cleanup({ keepChild });
        resolve(makeResult(details));
      };

      const requestTermination = (outcome: NativeTerminationReason, error: unknown = null): void => {
        if (forced || settled) return;
        forced = { outcome, error };
        termination.requested = true;
        termination.reason = outcome;
        termination.requestedSignal = "SIGTERM";
        try {
          termination.killAccepted = child.kill("SIGTERM");
        } catch {
          termination.killAccepted = false;
        }

        escalationTimer = setTimeout(() => {
          if (closed || settled) return;
          termination.escalated = true;
          termination.requestedSignal = "SIGKILL";
          try {
            termination.killAccepted = child.kill("SIGKILL") || termination.killAccepted;
          } catch {
            // The confirmation timer reports whether close was actually seen.
          }
          confirmationTimer = setTimeout(() => {
            if (closed || settled) return;
            termination.closed = false;
            termination.closedAfterRequest = false;
            child.stdout.destroy();
            child.stderr.destroy();
            finish({ outcome, error });
          }, this.terminationGraceMs);
        }, this.terminationGraceMs);
      };

      const onAbort = (): void => requestTermination("cancelled");
      signal?.addEventListener("abort", onAbort, { once: true });

      const captureChunk = (
        stream: NativeStreamMeta["stream"],
        callback: NativeStreamCallback | undefined,
        bucket: Buffer[],
      ) => (chunk: Buffer): void => {
        if (settled) return;
        const raw = Buffer.from(chunk);
        const streamOffset = observed[stream];
        observed[stream] += raw.length;
        const index = observationIndex++;

        const dialog = stream === "stdout" ? request.dialog : undefined;
        if (dialog && observed.stdout + observed.stderr > this.maxBufferBytes) requestTermination("max_buffer");
        if (!forced && (callback || dialog)) {
          try {
            dialog?.receive(raw);
            callback?.(raw, {
              index,
              stream,
              streamOffset,
              totalObservedBytes: observed.stdout + observed.stderr,
            });
          } catch (error) {
            requestTermination("callback_failed", error);
          }
        }

        const remaining = Math.max(0, this.maxBufferBytes - capturedBytes);
        if (remaining > 0) {
          const retained = raw.subarray(0, remaining);
          bucket.push(retained);
          capturedBytes += retained.length;
        }
        if (observed.stdout + observed.stderr > this.maxBufferBytes) {
          requestTermination("max_buffer");
        }
      };

      child.stdout.on("data", captureChunk("stdout", onStdout, stdoutChunks));
      child.stderr.on("data", captureChunk("stderr", onStderr, stderrChunks));

      child.once("spawn", () => {
        spawned = true;
        const markPrompt = () => {
          promptWriteCompleted = true;
          promptWriteCompletedAt = new Date().toISOString();
        };
        child.stdin.once("error", (error) => {
          requestTermination("write_failed", error);
        });
        if (!request.dialog) {
          child.stdin.once("finish", markPrompt);
          child.stdin.end(promptBuffer);
          return;
        }
        if (forced || settled) return;
        try {
          request.dialog.start({
            send(bytes, carriesPrompt = false) {
              if (forced || settled || signal?.aborted) return;
              if (carriesPrompt && promptSent) throw new Error("Repeated prompt write");
              if (carriesPrompt) promptSent = true;
              child.stdin.write(bytes, error => {
                if (error) requestTermination("write_failed", error);
                else if (carriesPrompt) markPrompt();
              });
            },
            end: () => child.stdin.end(),
          });
        } catch (error) {
          requestTermination("callback_failed", error);
        }
      });

      child.once("error", (error) => {
        if (settled) return;
        if (forced) {
          termination.closed = false;
          termination.closedAfterRequest = false;
          finish({ ...forced });
          return;
        }
        finish({ outcome: "spawn_failed", error });
      });

      child.once("close", (code, childSignal) => {
        closed = true;
        this.children.delete(child);
        termination.closed = true;
        termination.closedAfterRequest = termination.requested ? true : null;
        if (settled) return;
        if (forced) {
          finish({ ...forced, code, childSignal });
        } else {
          finish({ outcome: code === 0 ? "completed" : "nonzero", code, childSignal });
        }
      });

      if (effectiveTimeoutMs !== null) {
        timeoutTimer = setTimeout(() => requestTermination("timeout"), effectiveTimeoutMs);
      }
    });
  }

  close(): void {
    for (const child of this.children) {
      try {
        child.kill("SIGKILL");
      } catch {
        // Best effort during owner shutdown.
      }
    }
  }
}
