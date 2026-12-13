import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import { reader, WorkspaceTranscript, type LedgerReader, type Observation } from "./assembler.ts";
import { failure } from "./protocol.ts";
import type { Acceptance, Header, LedgerRow, Marker, Terminal } from "./records.ts";
import { checkHeader, checkPrefix, publish, readRows, route } from "./snapshot.ts";
import type { Route } from "./snapshot.ts";
import { check } from "./validation.ts";

/** Crash-test seams. A hook that throws is treated like any other ambiguous I/O failure. */
export interface StoreHooks {
  afterAcceptanceSync?: () => void;
  afterTerminalSync?: () => void;
  afterAcquire?: () => void;
}

interface Loaded {
  bytes: Buffer;
  header: Header;
  ledger: WorkspaceTranscript;
  /** The one row a new or torn journal still needs: its header or its last marker. */
  repair: LedgerRow | null;
}

const SQLITE_BUSY = 5;

function isBusy(error: unknown): boolean {
  // node:sqlite reports extended result codes. The low byte is the primary code.
  return error instanceof Error && "errcode" in error && typeof error.errcode === "number"
    && (error.errcode & 0xff) === SQLITE_BUSY;
}

/** The database holds no data. Its open write transaction is the lock, which the OS drops on process death. */
function acquire(path: string): DatabaseSync | null {
  const lock = new DatabaseSync(path);
  try {
    lock.exec("PRAGMA busy_timeout = 0");
    lock.exec("BEGIN IMMEDIATE");
    return lock;
  } catch (error) {
    lock.close();
    if (isBusy(error)) return null;
    throw error;
  }
}

function readJournal(path: string): Buffer {
  try {
    return readFileSync(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return Buffer.alloc(0);
    throw error;
  }
}

function newHeader(target: Route): Header {
  return {
    record_type: "transcript_header",
    schema_version: 3,
    workspace_id: target.workspace_id,
    ledger_id: target.ledger_id,
    route_version: 1,
    created_at: new Date().toISOString(),
  };
}

function missingMarker(last: LedgerRow | undefined): Marker | null {
  if (last?.record_type !== "exchange") return null;
  return {
    record_type: "exchange_terminal",
    schema_version: 3,
    ledger_id: last.ledger_id,
    exchange_id: last.exchange_id,
    terminal_sha256: semanticSha256(last),
    status: last.status,
    recovered: true,
  };
}

/** Validates the whole journal, including any repair, before anything is written. */
function load(target: Route): Loaded {
  const bytes = readJournal(target.journal);
  // Throws when a published journal is now missing, empty, truncated or altered.
  checkPrefix(target, bytes);
  const isNew = bytes.length === 0;
  const rows: LedgerRow[] = isNew ? [] : readRows(bytes);
  const repair = isNew ? newHeader(target) : missingMarker(rows.at(-1));
  const complete = repair ? [...rows, repair] : rows;
  const header = complete[0];
  checkHeader(target, header);
  return { bytes, header, ledger: WorkspaceTranscript.replay(complete), repair };
}

/**
 * Exclusive owner of one workspace journal. Keep it referenced while work is in flight and always close it.
 * Every row is file-synced. Durability of new directory entries is left to the filesystem.
 */
export class WorkspaceWriter {
  /** Callers stamp this into Acceptance.writer_generation. */
  readonly generation: string = randomUUID();
  readonly header: Header;
  readonly #route: Route;
  readonly #lock: DatabaseSync;
  readonly #hooks: StoreHooks;
  readonly #ledger: WorkspaceTranscript;
  readonly #journal: number;
  #bytes: Buffer;
  #poisoned = false;
  #closed = false;

  private constructor(target: Route, lock: DatabaseSync, hooks: StoreHooks, loaded: Loaded) {
    this.header = Object.freeze(loaded.header);
    this.#route = target;
    this.#lock = lock;
    this.#hooks = hooks;
    this.#ledger = loaded.ledger;
    this.#bytes = loaded.bytes;
    this.#journal = openSync(target.journal, "a", 0o600);
  }

  /** Returns null only when another writer holds the lock. */
  static tryOpen(root: string, hooks: StoreHooks = {}): WorkspaceWriter | null {
    const target = route(root);
    mkdirSync(target.dir, { recursive: true });
    const lock = acquire(target.lock);
    if (lock === null) return null;

    let writer: WorkspaceWriter | undefined;
    try {
      hooks.afterAcquire?.();
      const loaded = load(target);
      writer = new WorkspaceWriter(target, lock, hooks, loaded);
      writer.#recover(loaded.repair);
      return writer;
    } catch (error) {
      if (writer) writer.close();
      else lock.close();
      throw error;
    }
  }

  /** Trusted reads for the owning service. Other processes use readPublished. */
  get ledger(): LedgerReader {
    this.#checkUsable();
    return reader(this.#ledger);
  }

  canFinalize(id: string) {
    return !this.#poisoned && !this.#closed && this.#ledger.summary(id)?.status === "pending";
  }

  /** On return the acceptance is durable and published, so the caller may dispatch. */
  accept(row: Acceptance): void {
    this.#checkUsable();
    check(row.writer_generation === this.generation, "WRITER_MISMATCH", "Acceptance belongs to another writer");
    if (row.operation === "continue") {
      check(this.#ledger.hasAssignment(row.binding.assignment_id),
        "UNKNOWN_ASSIGNMENT", "A continuation requires a previously accepted assignment");
    }
    this.#ledger.accept(row);
    this.#persist(() => {
      this.#append(row);
      this.#hooks.afterAcceptanceSync?.();
      this.#publish();
    });
  }

  commit(id: string, observation: Observation): void {
    this.#checkUsable();
    const committed = this.#ledger.commit(id, observation);
    this.#persist(() => {
      this.#appendTerminal(committed);
      this.#publish();
    });
  }

  /** Releases ownership. Pending exchanges stay pending until the next writer recovers them. */
  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    try {
      closeSync(this.#journal);
    } finally {
      this.#lock.close();
    }
  }

  #recover(repair: LedgerRow | null): void {
    // A crashed writer may have left complete rows that were never synced.
    fsyncSync(this.#journal);
    if (repair) this.#append(repair);
    for (const row of this.#ledger.rows()) {
      if (row.record_type !== "exchange_acceptance") continue;
      if (this.#ledger.summary(row.exchange_id)?.status !== "pending") continue;
      // A lease can turn over within one process. Only the missing terminal is known.
      const observation = failure(row, "WRITER_RECOVERY", "interrupted");
      this.#appendTerminal(this.#ledger.commit(row.exchange_id, observation, { recovered: true }));
    }
    this.#publish();
  }

  #checkUsable(): void {
    check(!this.#closed, "WRITER_CLOSED", "workspace writer is closed");
    check(!this.#poisoned, "WRITER_POISONED", "an earlier write has an unknown outcome; close and reopen the workspace");
  }

  /** The transcript has already changed, so any escape from `write` leaves the writer poisoned. */
  #persist(write: () => void): void {
    this.#poisoned = true;
    write();
    this.#poisoned = false;
  }

  #appendTerminal({ terminal, marker }: { terminal: Terminal; marker: Marker }): void {
    this.#append(terminal);
    this.#hooks.afterTerminalSync?.();
    this.#append(marker);
  }

  #append(row: LedgerRow): void {
    const line = Buffer.from(`${JSON.stringify(row)}\n`, "utf8");
    writeFileSync(this.#journal, line);
    fsyncSync(this.#journal);
    this.#bytes = Buffer.concat([this.#bytes, line]);
  }

  #publish(): void {
    publish(this.#route, this.generation, this.#bytes);
  }
}
