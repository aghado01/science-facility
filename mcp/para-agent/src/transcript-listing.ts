import { createHash } from "node:crypto";
import { projectRecords, summarizeExchanges, type Exchange, type Filter } from "./transcript-views.ts";

export const DEFAULT_LIST_LIMIT = 16;
export const MAX_LIST_LIMIT = 64;
export const MAX_LIST_BYTES = 8192;

interface Snapshot {
  header: object | null;
  exchangeRows: Exchange[];
  exchanges: Map<string, Exchange>;
  exchangeDigests: Map<string, string>;
}

interface Request {
  handle: string;
  xid?: string;
  filter?: Filter;
  cursor?: string;
  limit?: number;
}

const invalidCursor = () => new Error("Invalid or stale scrutiny cursor. Restart this listing without cursor.");

// A cursor is a position in the matching rows, not an exchange_index or step.
// Checksum the original prefix using digests already computed by store validation.
// No server-side reader state, secret or lease is needed to replay a read.
function scanWindow(state: Snapshot, { handle, xid, filter = "summary", cursor }: Request) {
  const count = xid ? state.exchanges.get(xid)!.records.length : state.exchangeRows.length;
  const parts = cursor?.split(".");
  const from = parts ? Number(parts[0]) : 0;
  const end = parts ? Number(parts[1]) : count;
  if (!Number.isSafeInteger(end) || end < 0 || end > count || !Number.isSafeInteger(from)
      || (parts && (from < 1 || from >= end))) {
    throw invalidCursor();
  }
  const hash = createHash("sha256").update(JSON.stringify(["scrutiny-v1", handle, xid, filter, end, state.header]));
  if (xid) {
    const digest = state.exchangeDigests.get(xid);
    if (!digest) throw invalidCursor();
    hash.update(digest);
  } else {
    for (let i = 0; i < end; i++) hash.update(state.exchangeDigests.get(state.exchangeRows[i]!.exchange_id)!);
  }
  const cursorAt = (position: number) =>
    `${position}.${end}.${hash.copy().update(String(position)).digest("base64url")}`;
  if (parts && cursor !== cursorAt(from)) throw invalidCursor();
  return { from, end, cursorAt };
}

export async function transcriptListing(state: Snapshot, session: string, request: Request, signal?: AbortSignal) {
  const { xid, filter = "summary", limit = DEFAULT_LIST_LIMIT, cursor } = request;
  const exchange = xid ? state.exchanges.get(xid) : undefined;
  if (!state.header || (xid && !exchange)) {
    if (cursor) throw invalidCursor();
    return null;
  }
  const { from, end, cursorAt } = scanWindow(state, request);
  if (!exchange) {
    const rows = await summarizeExchanges(state.exchangeRows.slice(from, Math.min(end, from + limit)), signal);
    return { meta: { session, found: true }, key: "exchanges", rows, total: end, from, cursorAt };
  }
  const { total, rows } = await projectRecords(exchange.records, filter, { from, limit }, signal);
  const codes = exchange.trace.omissions.map(({ code }) => code);
  const meta = {
    xid, found: true, filter, status: exchange.status, outcome_code: exchange.outcome?.code,
    trace: { complete: exchange.trace.complete, omission_codes: codes },
  };
  return { meta, key: "records", rows, total, from, cursorAt };
}

type Listing = Awaited<ReturnType<typeof transcriptListing>>;
type Reply = (value: object) => { content: { text: string }[] };

// Measure the actual MCP tool result, including escaping of its text block.
// Only consume rows that fit. Never cut a string or advance over an unseen row.
export function listingReply(listing: Listing, missing: object, reply: Reply) {
  const fits = (value: ReturnType<Reply>) => Buffer.byteLength(JSON.stringify(value)) <= MAX_LIST_BYTES;
  if (!listing) {
    const empty = reply(missing);
    if (fits(empty)) return empty;
    throw new Error("Scrutiny identity exceeds the listing byte budget.");
  }
  const { meta, key, total, rows, from, cursorAt } = listing;
  function render(items: unknown[]) {
    const next = from + items.length;
    return reply({
      ...meta, count: items.length, total, omitted_before: from, omitted_after: total - next,
      next_cursor: next < total ? cursorAt(next) : null, [key]: items,
    });
  }
  const page = render(rows);
  if (fits(page)) return page;
  // A shorter page has a cursor even if the full page would have ended the scan.
  let low = 1;
  let high = rows.length - 1;
  let best;
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const shorter = render(rows.slice(0, count));
    if (fits(shorter)) {
      best = shorter;
      low = count + 1;
    } else {
      high = count - 1;
    }
  }
  if (best) return best;

  // If even one row cannot fit, retain its address and report any elided fields.
  // Never shorten a lookup key into a different, apparently usable identity.
  if (rows.length) {
    const row = { ...rows[0] as Record<string, unknown> };
    const fields = ["tool_name", "tool_use_id", "application_id", "model_id"]
      .filter((key) => typeof row[key] === "string")
      .sort((a, b) => String(row[b]).length - String(row[a]).length);
    const omitted: string[] = [];
    for (const field of fields) {
      delete row[field];
      omitted.push(field);
      const reduced = render([{ ...row, omitted_fields: omitted }]);
      if (fits(reduced)) return reduced;
    }
  }
  throw new Error("Required scrutiny metadata exceeds the listing byte budget.");
}
