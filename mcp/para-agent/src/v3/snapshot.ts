import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { reader, WorkspaceTranscript, type LedgerReader } from "./assembler.ts";
import type { Header, LedgerRow } from "./records.ts";
import { assertRow, check } from "./validation.ts";

export interface Route {
  dir: string;
  journal: string;
  boundary: string;
  lock: string;
  workspace_id: string;
  ledger_id: string;
}

const hash = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** One local registration per real workspace. Handles and user-supplied IDs never form paths. */
export function route(root: string): Route {
  const canonical = realpathSync.native(root);
  const home = join(canonical, ".para-agent");
  const dir = join(home, "v3");
  const workspace_id = hash("para-agent:workspace:v1\0" + canonical);
  const paths = {
    dir, workspace_id, ledger_id: hash("para-agent:ledger:v3\0" + workspace_id),
    journal: join(dir, "ledger.jsonl"), boundary: join(dir, "published.json"), lock: join(dir, "writer.sqlite"),
  };
  for (const folder of [home, dir]) {
    const info = lstatSync(folder, { throwIfNoEntry: false });
    check(!info || info.isDirectory(), "UNSAFE_ROUTE", "Workspace storage must be a local directory");
  }
  for (const file of [paths.journal, paths.boundary, paths.lock]) {
    const info = lstatSync(file, { throwIfNoEntry: false });
    check(!info || (info.isFile() && info.nlink === 1), "UNSAFE_ROUTE", "Expected an unaliased workspace file");
  }
  return paths;
}

export function checkHeader(r: Route, value: LedgerRow | undefined): asserts value is Header {
  check(value?.record_type === "transcript_header" && value.workspace_id === r.workspace_id &&
    value.ledger_id === r.ledger_id, "WORKSPACE_MISMATCH", "Wrong ledger for this workspace");
}

export function readRows(bytes: Buffer): LedgerRow[] {
  if (!bytes.length) return [];
  check(bytes.at(-1) === 10, "TORN_JOURNAL", "Incomplete JSONL tail, refusing to truncate or append");
  return utf8.decode(bytes).slice(0, -1).split("\n").map(line => {
    const row: unknown = JSON.parse(line);
    assertRow(row);
    return row;
  });
}

function readBoundary(r: Route) {
  try {
    return utf8.decode(readFileSync(r.boundary));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function prefix(r: Route, raw: string, bytes: Buffer) {
  const b = JSON.parse(raw);
  check(b?.version === 1 && b.workspace_id === r.workspace_id && b.ledger_id === r.ledger_id &&
    typeof b.generation === "string" && b.generation && Number.isSafeInteger(b.offset) &&
    b.offset > 0 && b.offset <= bytes.length, "BOUNDARY_INVALID", "Invalid workspace publication boundary");
  const visible = bytes.subarray(0, b.offset);
  check(hash(visible) === b.sha256, "PUBLISHED_DIGEST_MISMATCH", "Published journal prefix changed");
  return visible;
}

export function checkPrefix(r: Route, bytes: Buffer) {
  const raw = readBoundary(r);
  if (raw !== null) prefix(r, raw, bytes);
}

// Only the exclusive writer publishes. The journal owns all facts. The
// boundary is a visibility limit, advanced after fsync, never a retry index.
export function publish(r: Route, generation: string, bytes: Buffer) {
  const temp = r.boundary + "." + randomUUID();
  const fd = openSync(temp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify({
        version: 1, workspace_id: r.workspace_id, ledger_id: r.ledger_id,
        generation, offset: bytes.length, sha256: hash(bytes),
      }) + "\n");
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(temp, r.boundary);
  } catch (error) {
    try { unlinkSync(temp); } catch { /* preserve publication error */ }
    throw error;
  }
}

/**
 * Capture the notification token with the verified prefix so a publication
 * between reading and starting a wait cannot be missed. Only the ledger
 * returned here can supply a receipt. The token is just a reason to recheck.
 */
export function readPublication(root: string) {
  const r = route(root);
  for (let attempt = 0; attempt < 3; attempt++) {
    const boundary = readBoundary(r);
    if (boundary === null) return null;
    const data = readFileSync(r.journal);
    if (boundary !== readBoundary(r)) continue;
    const rows = readRows(prefix(r, boundary, data));
    checkHeader(r, rows[0]);
    return {
      ledger: reader(WorkspaceTranscript.replay(rows)),
      changed: () => readBoundary(route(root)) !== boundary,
    };
  }
  throw Object.assign(new Error("Publication changed during read"), { code: "SNAPSHOT_BUSY" });
}

/** Each call opens a new, read-only snapshot. Ignore even a malformed unpublished tail. */
export function readPublished(root: string): LedgerReader | null {
  return readPublication(root)?.ledger ?? null;
}
