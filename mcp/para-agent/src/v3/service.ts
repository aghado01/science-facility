import { realpathSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import type { LedgerReader, Observation } from "./assembler.ts";
import type { Acceptance, Endpoint } from "./records.ts";
import { PersistedValidationError } from "../schema-validation.js";
import { qualifyObservation } from "./qualification.ts";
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
  recover as recoverLedger,
} from "./protocol.ts";
import type { Adapter, AttemptReference, Credential, Prepared, Receipt, Request } from "./protocol.ts";
import { readPublication, readPublished } from "./snapshot.ts";
import { check } from "./validation.ts";

const CANCEL_GRACE_MS = 250;
const WAIT_POLL_MS = 25;
// Node fires a timer after 1 ms when its delay exceeds a signed 32-bit integer.
const MAX_TIMER_MS = 2 ** 31 - 1;

interface ServiceHooks extends StoreHooks {
  resolvePrincipal?(principal: string): Endpoint | undefined;
}

interface Inflight {
  retry: Acceptance["retry"];
  promise: Promise<Receipt>;
}

type Settlement = { ledger: LedgerReader | null } | { error: unknown };

interface ActiveJob {
  controller: AbortController;
  abortReason: "cancel" | "timeout" | null;
  cancel: () => boolean;
  /** Called once when the job settles, before the writer can be released. Must not throw. */
  waiters: Set<(result: Settlement) => void>;
}

function fail(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

// Matches the rejection of an aborted node:timers/promises delay, whatever the signal's reason.
function abortError(cause: unknown): Error {
  return Object.assign(new Error("The operation was aborted", { cause }), { name: "AbortError", code: "ABORT_ERR" });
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

type AdapterChoice = Adapter | ((application: string) => Adapter);

export class AssignmentService {
  #root: string;
  #adapter: AdapterChoice;
  #hooks: ServiceHooks | undefined;
  #writer: WorkspaceWriter | null = null;
  #inflight = new Map<string, Inflight>();
  #active = new Map<string, ActiveJob>();
  #commitErrors = new Map<string, Error>();

  constructor(root: string, adapter: AdapterChoice, hooks?: ServiceHooks) {
    this.#root = realpathSync.native(root);
    this.#adapter = adapter;
    this.#hooks = hooks;
  }

  async submit(request: Request, signal?: AbortSignal): Promise<Receipt> {
    signal?.throwIfAborted();
    const principal = request.credential?.principal;
    const p = prepare(this.#root, request, principal ? this.#hooks?.resolvePrincipal?.(principal) : undefined);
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

  #checked(current: Receipt): Receipt {
    const commitErr = this.#commitErrors.get(current.exchange_id);
    if (commitErr && current.status === "pending") throw commitErr;
    return current;
  }

  // Keep only the receipt and the marker check across a wait, never the replayed transcript.
  #observe(id: string, credential: Credential) {
    const publication = readPublication(this.#root);
    const current = this.#checked(inspectLedger(publication?.ledger ?? null, id, credential));
    return { current, changed: publication?.changed };
  }

  inspect(id: string, credential: Credential): Receipt {
    return this.#observe(id, credential).current;
  }

  /** Read-only recovery of a lost receipt. Never admits work or acquires a writer. */
  recover(ref: AttemptReference): Receipt {
    return this.#checked(recoverLedger(readPublished(this.#root), ref));
  }

  async wait(id: string, credential: Credential, waitMs: number, signal?: AbortSignal): Promise<Receipt> {
    check(typeof waitMs === "number" && Number.isFinite(waitMs) && waitMs >= 0, "INVALID_WAIT", "waitMs must be >= 0");
    signal?.throwIfAborted();
    const deadline = performance.now() + waitMs;
    for (;;) {
      const { current, changed } = this.#observe(id, credential);
      let remaining = deadline - performance.now();
      if (!changed || current.status !== "pending" || remaining <= 0) return current;
      // No await between the published read and subscription to a local completion.
      const job = this.#active.get(id);
      if (job) return this.#waitForJob(job, id, credential, remaining, signal);
      // A peer can observe only publications. Reverify on change and at expiry.
      do {
        await delay(Math.min(remaining, WAIT_POLL_MS), undefined, { signal });
        signal?.throwIfAborted();
        remaining = deadline - performance.now();
      } while (remaining > 0 && !changed());
    }
  }

  // The first of settlement, expiry or abort detaches the waiter from the others.
  // Settlement and expiry both answer from the published ledger, synchronously, so
  // a commit error is delivered before the writer can be released and reopened.
  #waitForJob(
    job: ActiveJob, id: string, credential: Credential, waitMs: number, signal?: AbortSignal,
  ): Promise<Receipt> {
    const { promise, resolve, reject } = Promise.withResolvers<Receipt>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const detach = (): void => {
      clearTimeout(timer);
      job.waiters.delete(finish);
      signal?.removeEventListener("abort", abort);
    };
    const finish = (result?: Settlement): void => {
      detach();
      try {
        if (!result) resolve(this.inspect(id, credential));
        else if ("error" in result) reject(result.error);
        else resolve(inspectLedger(result.ledger, id, credential));
      } catch (err) {
        reject(err);
      }
    };
    const abort = (): void => {
      detach();
      reject(abortError(signal?.reason));
    };
    const arm = (remaining: number): void => {
      const slice = Math.min(remaining, MAX_TIMER_MS);
      timer = setTimeout(() => {
        if (remaining > slice) arm(remaining - slice);
        else finish();
      }, slice);
    };
    job.waiters.add(finish);
    signal?.addEventListener("abort", abort, { once: true });
    arm(waitMs);
    return promise;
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
    const adapter = typeof this.#adapter === "function" ? this.#adapter(p.intent.binding.application_id) : this.#adapter;
    check(p.intent.continuation.mode !== "native_resume" || adapter.reserveNative,
      "UNSUPPORTED_RESUME", "This profile does not establish exclusive native continuity");
    await adapter.ready(structuredClone(p.intent));
    const existing = lookup(writer.ledger, p);
    if (existing) return existing;
    const acceptance = makeAcceptance(p, writer.header, writer.generation);
    if (adapter.reserveNative) {
      adapter.reserveNative(structuredClone(acceptance), writer.ledger);
      acceptance.native_lease_generation = writer.generation;
    }
    writer.accept(acceptance);
    const rec = receipt(writer.ledger, acceptance.exchange_id);
    this.#startJob(writer, acceptance, adapter);
    return rec;
  }

  #startJob(writer: WorkspaceWriter, acceptance: Acceptance, adapter: Adapter): void {
    const job: ActiveJob = {
      controller: new AbortController(), abortReason: null, cancel: () => false, waiters: new Set(),
    };
    this.#active.set(acceptance.exchange_id, job);
    void this.#runJob(writer, acceptance, job, adapter).catch(() => {
      // Closing an idle writer can still fail after the durable outcome was delivered.
      // Never attach this late error to another writer's receipts.
      process.emitWarning("Assignment writer cleanup failed");
    });
  }

  #notify(job: ActiveJob, id: string): void {
    if (!job.waiters.size) return;
    // One final verified snapshot for all local waiters. Each rechecks its own proof.
    let result: Settlement;
    try {
      const error = this.#commitErrors.get(id);
      result = error ? { error } : { ledger: readPublished(this.#root) };
    } catch (error) {
      result = { error };
    }
    for (const wake of job.waiters) wake(result);
  }

  async #runJob(writer: WorkspaceWriter, acceptance: Acceptance, job: ActiveJob, adapter: Adapter): Promise<void> {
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
          return await adapter.run(structuredClone(acceptance), job.controller.signal);
        } catch {
          if (job.abortReason === "timeout") return failure(acceptance, "EXECUTION_TIMEOUT", "timeout");
          if (job.abortReason === "cancel") return failure(acceptance, "CANCELLED", "interrupted");
          return failure(acceptance, "ADAPTER_EXECUTION_ERROR");
        }
      };
      let observation = await Promise.race([execute(), grace.promise]);
      // Each qualification can only remove a claim batch or downgrade continuity.
      // Revalidate the whole candidate. Never retry a storage failure.
      for (;;) {
        try {
          writer.commit(acceptance.exchange_id, observation);
          break;
        } catch (error) {
          if (!writer.canFinalize(acceptance.exchange_id)) throw error;
          const qualified = qualifyObservation(observation, error);
          if (qualified) {
            observation = qualified;
            continue;
          }
          const invalid = failure(acceptance, "INVALID_ADAPTER_OBSERVATION");
          if (error instanceof PersistedValidationError) invalid.diagnostics = [{ code: error.code }];
          writer.commit(acceptance.exchange_id, invalid);
          break;
        }
      }
    } catch (err) {
      // Record before waking waiters and before release, since reopening clears these errors.
      this.#commitErrors.set(acceptance.exchange_id, err instanceof Error ? err : fail("COMMIT_FAILED", "Commit failed"));
    } finally {
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
      if (graceTimer !== null) clearTimeout(graceTimer);
      this.#active.delete(acceptance.exchange_id);
      try {
        this.#notify(job, acceptance.exchange_id);
      } finally {
        this.#releaseIfIdle();
      }
    }
  }
}
