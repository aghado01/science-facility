import { createHash } from "node:crypto";
import { projectRecords, summarizeExchanges, type Exchange } from "./transcript-views.ts";
import type { Missing, Page, RecordPage, Reply, ScrutinyRequest, SessionPage } from "./scrutiny.ts";

export const DEFAULT_LIST_LIMIT = 16;
export const MAX_LIST_LIMIT = 64;
export const MAX_LIST_BYTES = 8192;

interface Snapshot {
  header: object | null;
  exchangeRows: Exchange[];
  exchanges: Map<string, Exchange>;
  exchangeDigests: Map<string, string>;
}

export type ListingRequest = Pick<ScrutinyRequest, "handle" | "xid" | "filter" | "cursor" | "limit">;

interface Window {
  from: number;
  total: number;
  cursorAt: (position: number) => string;
}

type Listing = Missing | (Window & (
  Omit<SessionPage, keyof Page> | Omit<RecordPage, keyof Page>
));

const invalidCursor = () => new Error("Invalid or stale scrutiny cursor. Restart this listing without cursor.");

// A cursor is a position in the matching rows, not an exchange_index or step.
// Checksum the original prefix using digests already computed by store validation.
// No server-side reader state, secret or lease is needed to replay a read.
function scanWindow(state: Snapshot, { handle, xid, filter = "summary", cursor }: ListingRequest) {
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

export async function transcriptListing(
  state: Snapshot, session: string, request: ListingRequest, signal?: AbortSignal,
): Promise<Listing> {
  const { xid, filter = "summary", limit = DEFAULT_LIST_LIMIT, cursor } = request;
  const exchange = xid ? state.exchanges.get(xid) : undefined;
  if (!state.header || (xid && !exchange)) {
    if (cursor) throw invalidCursor();
    return xid ? { xid, found: false } : { session, found: false, exchanges: [] };
  }
  const { from, end, cursorAt } = scanWindow(state, request);
  if (!exchange) {
    const exchanges = await summarizeExchanges(state.exchangeRows.slice(from, Math.min(end, from + limit)), signal);
    return { session, found: true, exchanges, total: end, from, cursorAt };
  }
  const { total, rows } = await projectRecords(exchange.records, filter, { from, limit }, signal);
  const codes = exchange.trace.omissions.map(({ code }) => code);
  return {
    xid: exchange.exchange_id, found: true, filter, status: exchange.status,
    ...(exchange.outcome?.code !== undefined && { outcome_code: exchange.outcome.code }),
    trace: { complete: exchange.trace.complete, omission_codes: codes },
    records: rows, total, from, cursorAt,
  };
}

function fits(value: ReturnType<Reply>) {
  return Buffer.byteLength(JSON.stringify(value)) <= MAX_LIST_BYTES;
}

// Never shorten a lookup key into a different, apparently usable identity.
function* reduced<Row extends { omitted_fields?: string[] }>(
  original: Row, fields: (keyof Row & NonNullable<Row["omitted_fields"]>[number])[],
) {
  const row = { ...original };
  const omitted_fields: typeof fields = [];
  fields.sort((a, b) => String(row[b]).length - String(row[a]).length);
  for (const field of fields) {
    if (typeof row[field] !== "string") continue;
    delete row[field];
    omitted_fields.push(field);
    yield { ...row, omitted_fields };
  }
}

// Measure the actual MCP result. Never advance over an unseen row.
function fitPage<Row>(
  { total, from, cursorAt }: Window, rows: Row[], render: (page: Page, items: Row[]) => ReturnType<Reply>,
  shorten: (row: Row) => Iterable<Row>,
): ReturnType<Reply> {
  function page(items: Row[]) {
    const next = from + items.length;
    return render({
      count: items.length, total, omitted_before: from, omitted_after: total - next,
      next_cursor: next < total ? cursorAt(next) : null,
    }, items);
  }
  const complete = page(rows);
  if (fits(complete)) return complete;
  // A shorter page has a cursor even if the full page would have ended the scan.
  let low = 1;
  let high = rows.length - 1;
  let best;
  while (low <= high) {
    const count = Math.floor((low + high) / 2);
    const shorter = page(rows.slice(0, count));
    if (fits(shorter)) {
      best = shorter;
      low = count + 1;
    } else {
      high = count - 1;
    }
  }
  if (best) return best;
  if (rows.length) {
    for (const row of shorten(rows[0]!)) {
      const smaller = page([row]);
      if (fits(smaller)) return smaller;
    }
  }
  throw new Error("Required scrutiny metadata exceeds the listing byte budget.");
}

export function listingReply(listing: Listing, reply: Reply): ReturnType<Reply> {
  if (!listing.found) {
    const empty = reply(listing);
    if (fits(empty)) return empty;
    throw new Error("Scrutiny identity exceeds the listing byte budget.");
  }
  if ("exchanges" in listing) {
    return fitPage(listing, listing.exchanges,
      (page, exchanges) => reply({ session: listing.session, found: true, ...page, exchanges }),
      (row) => reduced(row, ["application_id", "model_id"]));
  }
  const { xid, filter, status, outcome_code, trace } = listing;
  return fitPage(listing, listing.records,
    (page, records) => reply({
      xid, found: true, filter, status, ...(outcome_code !== undefined && { outcome_code }), trace, ...page, records,
    }),
    (row) => "tool_use_id" in row ? reduced(row, ["tool_name", "tool_use_id"]) : []);
}
