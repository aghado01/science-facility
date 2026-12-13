import { realpathSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import type { Acceptance } from "./records.ts";
import type { Observation } from "./assembler.ts";
import { WorkspaceWriter } from "./store.ts";
import type { StoreHooks } from "./store.ts";
import {
  checkRetry,
  failure,
  inspect as inspectLedger,
  lookup,
  makeAcceptance,
  prepare,
  receipt,
} from "./protocol.ts";
import type { Adapter, Credential, Prepared, Receipt, Request } from "./protocol.ts";
import { readPublished } from "./snapshot.ts";
import { check } from "./validation.ts";

const CANCEL_GRACE_MS = 250;
const WAIT_POLL_MS = 25;

interface Inflight {
  retry: Acceptance["retry"];
  promise: Promise<Receipt>;
}

interface ActiveJob {
  controller: AbortController;
  abortReason: "cancel" | "timeout" | null;
  cancel: () => boolean;
}

function fail(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

// A caller can stop waiting even before admission completes. The underlying
// promise stays owned by the service, including when the first RPC disappears.
async function waitForAdmission(promise: Promise<Receipt>, signal?: AbortSignal) {
  if (!signal) return { ...await promise };
  const detached = Promise.withResolvers<never>();
  const abort = () => detached.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  try {
    return { ...await Promise.race([promise, detached.promise]) };
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export class AssignmentService {
  #root: string;
  #adapter: Adapter;
  #hooks: StoreHooks | undefined;
  #writer: WorkspaceWriter | null = null;
  #inflight = new Map<string, Inflight>();
  #active = new Map<string, ActiveJob>();
  #commitErrors = new Map<string, Error>();

  constructor(root: string, adapter: Adapter, hooks?: StoreHooks) {
    this.#root = realpathSync.native(root);
    this.#adapter = adapter;
    this.#hooks = hooks;
  }

  async submit(request: Request, signal?: AbortSignal): Promise<Receipt> {
    signal?.throwIfAborted();
    const p = prepare(this.#root, request);
    const inflight = this.#inflight.get(p.lookup);
    if (inflight) {
      checkRetry(inflight.retry, p.retry);
      return waitForAdmission(inflight.promise, signal);
    }
    const writer = this.#ensureWriter();
    if (!writer) {
      const found = lookup(readPublished(this.#root), p);
      if (found) return found;
      throw fail("OWNER_BUSY", "workspace ledger is owned by another active writer");
    }
    let existing: Receipt | null;
    try {
      existing = lookup(writer.ledger, p);
    } catch (err) {
      this.#releaseIfIdle();
      throw err;
    }
    if (existing) {
      const commitErr = this.#commitErrors.get(existing.exchange_id);
      this.#releaseIfIdle();
      if (commitErr) throw commitErr;
      return existing;
    }
    // Register synchronously before readiness can re-enter the service.
    const promise = Promise.resolve().then(() => this.#admit(p, writer)).finally(() => {
      this.#inflight.delete(p.lookup);
      this.#releaseIfIdle();
    });
    this.#inflight.set(p.lookup, { retry: p.retry, promise });
    return waitForAdmission(promise, signal);
  }

  cancel(id: string, credential: Credential): boolean {
    inspectLedger(readPublished(this.#root), id, credential);
    const job = this.#active.get(id);
    return job ? job.cancel() : false;
  }

  inspect(id: string, credential: Credential): Receipt {
    const current = inspectLedger(readPublished(this.#root), id, credential);
    const commitErr = this.#commitErrors.get(id);
    if (commitErr && current.status === "pending") throw commitErr;
    return current;
  }

  async wait(id: string, credential: Credential, waitMs: number, signal?: AbortSignal): Promise<Receipt> {
    check(typeof waitMs === "number" && Number.isFinite(waitMs) && waitMs >= 0, "INVALID_WAIT", "waitMs must be >= 0");
    signal?.throwIfAborted();
    let current = this.inspect(id, credential);
    if (current.status !== "pending" || waitMs === 0) return current;
    const deadline = Date.now() + waitMs;
    while (current.status === "pending") {
      const remaining = deadline - Date.now();
      if (remaining <= 0) return current;
      await delay(Math.min(remaining, WAIT_POLL_MS), undefined, { signal });
      signal?.throwIfAborted();
      current = this.inspect(id, credential);
    }
    return current;
  }

  #ensureWriter(): WorkspaceWriter | null {
    if (this.#writer) return this.#writer;
    const opened = WorkspaceWriter.tryOpen(this.#root, this.#hooks);
    if (opened) {
      this.#commitErrors.clear();
      this.#writer = opened;
    }
    return opened;
  }

  #releaseIfIdle(): void {
    if (this.#writer && this.#inflight.size === 0 && this.#active.size === 0) {
      const w = this.#writer;
      this.#writer = null;
      w.close();
    }
  }

  async #admit(p: Prepared, writer: WorkspaceWriter): Promise<Receipt> {
    await this.#adapter.ready(structuredClone(p.intent));
    const existing = lookup(writer.ledger, p);
    if (existing) return existing;
    const acceptance = makeAcceptance(p, writer.header, writer.generation);
    writer.accept(acceptance);
    const rec = receipt(writer.ledger, acceptance.exchange_id);
    this.#startJob(writer, acceptance);
    return rec;
  }

  #startJob(writer: WorkspaceWriter, acceptance: Acceptance): void {
    const job: ActiveJob = { controller: new AbortController(), abortReason: null, cancel: () => false };
    this.#active.set(acceptance.exchange_id, job);
    void this.#runJob(writer, acceptance, job).catch(err => {
      this.#commitErrors.set(acceptance.exchange_id, err instanceof Error ? err : fail("COMMIT_FAILED", "Commit failed"));
    });
  }

  async #runJob(writer: WorkspaceWriter, acceptance: Acceptance, job: ActiveJob): Promise<void> {
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const grace = Promise.withResolvers<Observation>();
    const requestAbort = (reason: "cancel" | "timeout"): boolean => {
      if (job.abortReason !== null) return false;
      job.abortReason = reason;
      job.controller.abort(fail(reason === "timeout" ? "EXECUTION_TIMEOUT" : "CANCELLED", reason));
      graceTimer = setTimeout(() => {
        const status = reason === "timeout" ? "timeout" : "interrupted";
        const code = reason === "timeout" ? "EXECUTION_TIMEOUT" : "CANCEL_STOP_UNCONFIRMED";
        grace.resolve(failure(acceptance, code, status));
      }, CANCEL_GRACE_MS);
      return true;
    };
    job.cancel = () => requestAbort("cancel");
    if (acceptance.deadline_ms !== null) {
      deadlineTimer = setTimeout(() => {
        requestAbort("timeout");
      }, acceptance.deadline_ms);
    }
    try {
      const execute = async (): Promise<Observation> => {
        try {
          return await this.#adapter.run(structuredClone(acceptance), job.controller.signal);
        } catch {
          if (job.abortReason === "timeout") return failure(acceptance, "EXECUTION_TIMEOUT", "timeout");
          if (job.abortReason === "cancel") return failure(acceptance, "CANCELLED", "interrupted");
          return failure(acceptance, "ADAPTER_EXECUTION_ERROR");
        }
      };
      const observation = await Promise.race([execute(), grace.promise]);
      try {
        writer.commit(acceptance.exchange_id, observation);
      } catch (error) {
        // A rejected projection leaves the acceptance untouched. A storage
        // error instead poisons the writer and must go through recovery.
        if (!writer.canFinalize(acceptance.exchange_id)) throw error;
        writer.commit(acceptance.exchange_id, failure(acceptance, "INVALID_ADAPTER_OBSERVATION"));
      }
    } finally {
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
      if (graceTimer !== null) clearTimeout(graceTimer);
      this.#active.delete(acceptance.exchange_id);
      this.#releaseIfIdle();
    }
  }
}
