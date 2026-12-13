import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { openInvestigation, reconstruct } from "./v3/reconstruction.ts";
import { readRows, route } from "./v3/snapshot.ts";
import { check } from "./v3/validation.ts";

type View = ReturnType<typeof reconstruct>;

function save(view: View | null, directory: string, assignment?: string, destination?: string) {
  check(view, "NO_PUBLICATION", "No published transcript");
  const { markdown, turns, replies } = view.transcript(assignment);
  const sha256 = createHash("sha256").update(markdown).digest("hex");
  if (!destination) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    check(lstatSync(directory).isDirectory(), "UNSAFE_ROUTE", "Expected a local directory");
  }
  const path = destination ? resolve(destination) : join(directory, "conversation-" + sha256.slice(0, 16) + ".md");
  check(extname(path).toLowerCase() === ".md", "INVALID_OUTPUT", "Choose a Markdown file");
  try {
    writeFileSync(path, markdown, { flag: "wx", mode: 0o600, flush: true });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    // An exact repeat is safe. Never overwrite edits or follow a destination link.
    const info = lstatSync(path);
    check(info.isFile() && info.nlink === 1 && info.size === Buffer.byteLength(markdown)
      && readFileSync(path).equals(Buffer.from(markdown)), "EXPORT_EXISTS", "Choose a new destination");
  }
  return { path, turns, replies, sha256, bytes: Buffer.byteLength(markdown), snapshot_id: view.snapshot_id };
}

/** The MCP offers no caller-supplied paths. All output names are content-derived. */
export function exportWorkspaceTranscript(root: string, assignment?: string) {
  return save(openInvestigation(root), join(route(root).dir, "exports"), assignment);
}

/** Explicit local CLI input. A live journal must still obey its publication marker. */
export function exportTranscript(source: string, assignment?: string, destination?: string) {
  const file = realpathSync.native(source);
  const parent = dirname(file);
  const live = basename(file).toLowerCase() === "ledger.jsonl" && basename(parent).toLowerCase() === "v3"
    && basename(dirname(parent)).toLowerCase() === ".para-agent";
  if (live || statSync(file).isDirectory()) {
    const root = live ? dirname(dirname(parent)) : file;
    return destination ? save(openInvestigation(root), "", assignment, destination)
      : exportWorkspaceTranscript(root, assignment);
  }
  const data = readFileSync(file);
  // A standalone JSONL archive may end immediately after the last complete object.
  // Live journals always go through publication verification above.
  const rows: unknown = extname(file).toLowerCase() === ".jsonl"
    ? readRows(data.length && data.at(-1) !== 10 ? Buffer.concat([data, Buffer.from("\n")]) : data)
    : JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
  check(Array.isArray(rows), "INVALID_EXPORT", "Expected a saved v3 row array or JSONL transcript");
  return save(reconstruct(rows), parent, assignment, destination);
}
