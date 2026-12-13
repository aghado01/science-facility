import type { infer as Infer } from "zod";
import { semanticSha256 } from "./client-integration/semantic-json.js";
import { z } from "./deps.ts";
import { DEFAULT_EXCERPT_BYTES } from "./transcript-excerpt.ts";
import { openPublishedView, type Query } from "./v3/reconstruction.ts";
import { check } from "./v3/validation.ts";

const MAX_ITEMS = 20;
const MIN_BYTES = 4;
const MAX_BYTES = 8192;
const MAX_RESPONSE_BYTES = 48 * 1024;
const MAX_CURSOR_LENGTH = 256;
const CURSOR = /^v1\.(\d{1,16})\.(\d{1,16})\.([0-9a-f]{64})\.([0-9a-f]{64})\.[0-9a-f]{64}$/;

const id = z.string().min(1).max(512);
const index = z.number().int().nonnegative();
const listPage = { limit: z.number().int().min(1).max(MAX_ITEMS).optional() };
const bodyPage = {
  maxBytes: z.number().int().min(MIN_BYTES).max(MAX_BYTES).optional(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(),
};

// The two quote shapes share an op. Use an ordinary union inside the strict
// input object so the pinned SDK can publish every alternative in discovery.
const publicQuery = z.union([
  z.strictObject({ op: z.literal("list"), assignment_id: id.optional(), ...listPage }),
  z.strictObject({
    op: z.enum(["references", "inputs", "diagnostics", "omissions"]), exchange_id: id, ...listPage,
  }),
  z.strictObject({ op: z.literal("rejected"), exchange_id: id, diagnostic: index, ...listPage }),
  z.strictObject({
    op: z.literal("read"), exchange_id: id,
    selector: z.union([z.enum(["prompt", "reply"]), index]), ...bodyPage,
  }),
  z.strictObject({ op: z.enum(["input", "omission"]), exchange_id: id, index, ...bodyPage }),
  z.strictObject({
    op: z.literal("quote"), exchange_id: id, phase: z.enum(["acceptance", "terminal"]), index, ...bodyPage,
  }),
  z.strictObject({
    op: z.literal("quote"), exchange_id: id, phase: z.literal("diagnostic"), diagnostic: index, index, ...bodyPage,
  }),
  z.strictObject({ op: z.literal("compare"), earlier: id, later: id }),
]);

export const assignmentReadInput = z.object({
  query: publicQuery,
  cursor: z.string().min(1).max(MAX_CURSOR_LENGTH).optional()
    .describe("next_cursor from the previous page, sent with the identical query"),
}).strict();

type ReadArgs = Infer<typeof assignmentReadInput>;
type PublicQuery = ReadArgs["query"];
type View = NonNullable<ReturnType<typeof openPublishedView>>;
type Position = { rows: number; offset: number; snapshot_id: string };

// The checksum detects corruption only. Anyone can compute it, so a cursor
// never grants access: the host's root and the validated prefix decide that.
function encodeCursor({ rows, offset, snapshot_id }: Position, queryDigest: string) {
  const checksum = semanticSha256(["assignment-read-cursor-v1", rows, offset, snapshot_id, queryDigest]);
  return `v1.${rows}.${offset}.${snapshot_id}.${queryDigest}.${checksum}`;
}

function decodeCursor(cursor: string, queryDigest: string): Position {
  const match = CURSOR.exec(cursor);
  check(match, "INVALID_CURSOR", "Malformed cursor");
  const [, rows = "", offset = "", snapshot_id = "", boundDigest = ""] = match;
  const position = { rows: Number(rows), offset: Number(offset), snapshot_id };
  check(Number.isSafeInteger(position.rows) && position.rows > 0 &&
    Number.isSafeInteger(position.offset) && position.offset > 0 &&
    encodeCursor(position, boundDigest) === cursor, "INVALID_CURSOR", "Cursor failed its integrity check");
  check(boundDigest === queryDigest, "CURSOR_MISMATCH", "Repeat the original query with its cursor");
  return position;
}

/** Initial page size and the smallest size that still guarantees progress. */
function pageBounds(q: PublicQuery) {
  switch (q.op) {
    case "read":
    case "input":
    case "omission":
    case "quote":
      return { initial: q.maxBytes ?? DEFAULT_EXCERPT_BYTES, floor: MIN_BYTES };
    case "compare":
      return { initial: 1, floor: 1 };
    default:
      return { initial: q.limit ?? MAX_ITEMS, floor: 1 };
  }
}

function internalQuery(q: PublicQuery, view: View, offset: number, size: number): Query {
  const { workspace_id, ledger_id, snapshot_id } = view;
  const list = { snapshot_id, offset, limit: size };
  const body: { snapshot_id: string; offset: number; maxBytes: number; sha256?: string } = {
    snapshot_id, offset, maxBytes: size,
    ...("sha256" in q && q.sha256 !== undefined ? { sha256: q.sha256 } : {}),
  };
  switch (q.op) {
    case "list":
      return { op: q.op, ...list, ...(q.assignment_id === undefined ? {} : { assignment_id: q.assignment_id }) };
    case "references":
    case "inputs":
    case "diagnostics":
    case "omissions":
      return { op: q.op, exchange_id: q.exchange_id, ...list };
    case "rejected":
      return { op: q.op, exchange_id: q.exchange_id, diagnostic: q.diagnostic, ...list };
    case "read":
      return {
        op: q.op, address: { workspace_id, ledger_id, exchange_id: q.exchange_id, selector: q.selector }, ...body,
      };
    case "input":
    case "omission":
      return { op: q.op, exchange_id: q.exchange_id, index: q.index, ...body };
    case "quote":
      return q.phase === "diagnostic"
        ? { op: q.op, exchange_id: q.exchange_id, phase: q.phase, diagnostic: q.diagnostic, index: q.index, ...body }
        : { op: q.op, exchange_id: q.exchange_id, phase: q.phase, index: q.index, ...body };
    case "compare":
      return { op: q.op, snapshot_id, earlier: q.earlier, later: q.later };
  }
}

/** The trusted host supplies root. All continuation state lives in the cursor. */
export function readAssignment(root: string, args: ReadArgs) {
  const queryDigest = semanticSha256(args.query);
  const resumed = args.cursor === undefined ? undefined : decodeCursor(args.cursor, queryDigest);
  const view = openPublishedView(root, resumed && { rows: resumed.rows, snapshot_id: resumed.snapshot_id });
  check(view, "NO_PUBLICATION", "No assignments have been published in this workspace");

  const { rows, workspace_id, ledger_id, snapshot_id } = view;
  const offset = resumed?.offset ?? 0;
  const { initial, floor } = pageBounds(args.query);
  let size = initial;
  for (;;) {
    const result = view.query(internalQuery(args.query, view, offset, size));
    const next = "next_offset" in result ? result.next_offset : null;
    const response = {
      workspace_id, ledger_id, snapshot_id, result,
      next_cursor: next === null ? null : encodeCursor({ rows, offset: next, snapshot_id }, queryDigest),
    };
    // Measure the encoded envelope: JSON escaping can expand a body sixfold.
    if (Buffer.byteLength(JSON.stringify(response)) < MAX_RESPONSE_BYTES) return response;
    check(size > floor, "RESULT_TOO_LARGE", "The smallest page exceeds the response limit");
    size = Math.max(floor, Math.floor(size / 2));
  }
}
