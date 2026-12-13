import type { TranscriptStore } from "./transcript.js";
import { reply as toolReply } from "./tool-reply.ts";
import type { AssemblyRecord, TerminalOutcome } from "./normalized-record.ts";
import { listingReply } from "./transcript-listing.ts";
import { stepExcerpt, stepRecord, type Exchange, type TranscriptRecord } from "./transcript-views.ts";

export const SCRUTINY_FILTERS = ["summary", "thinking", "tools", "failures"] as const;
export type Filter = typeof SCRUTINY_FILTERS[number];

export interface ScrutinyRequest {
  handle: string;
  xid?: string;
  filter?: Filter;
  limit?: number;
  cursor?: string;
  step?: number;
  full?: boolean;
  maxBytes?: number;
  offset?: number;
}

export interface ExchangeSummary {
  exchange_id: string;
  exchange_index: number;
  exchange_start: string;
  exchange_end: string;
  duration_ms: number;
  status: TerminalOutcome;
  records: number;
  tool_calls: number;
  thinking: number;
  trace_complete: boolean;
  omissions: number;
  application_id?: string;
  model_id?: string;
  omitted_fields?: ("application_id" | "model_id")[];
}

type Tool = Extract<AssemblyRecord, { _type: "tool_call" | "tool_result" }>;
export type RecordSummary = { step: number; bytes: number } & (
  | { type: "prompt" | "thinking" }
  | { type: "response"; phase: Extract<AssemblyRecord, { _type: "response" }>["phase"] }
  | { type: Tool["_type"]; status: Tool["status"]; tool_name?: string | null; tool_use_id?: string;
      omitted_fields?: ("tool_name" | "tool_use_id")[] }
);

export interface Page {
  count: number;
  total: number;
  omitted_before: number;
  omitted_after: number;
  next_cursor: string | null;
}

export interface SessionPage extends Page {
  found: true;
  session: string;
  exchanges: ExchangeSummary[];
}

export interface RecordPage extends Page {
  found: true;
  xid: string;
  filter: Filter;
  status: TerminalOutcome;
  outcome_code?: string;
  trace: { complete: boolean; omission_codes: string[] };
  records: RecordSummary[];
}

export interface StepExcerpt {
  field: "result" | "input" | "text";
  format: "text" | "json";
  text: string;
  offset: number;
  bytes: number;
  total_bytes: number;
  omitted_before: number;
  omitted_after: number;
  next_offset: number | null;
  trace_complete: boolean;
  trace_omissions: number;
}

type Step = { xid: string; found: true; step: number };
export type Missing = { session: string; found: false; exchanges: [] } | { xid: string; found: false };
export type ScrutinyResponse = Missing | SessionPage | RecordPage
  | (Step & { excerpt: StepExcerpt | null; record?: never; trace?: never })
  | (Step & { record: TranscriptRecord | null; trace: Exchange["trace"]; excerpt?: never });

// Both listing byte measurement and dispatch use the registered tool's serializer.
const reply = (value: ScrutinyResponse) => toolReply(value);
export type Reply = typeof reply;

export async function scrutinize(
  request: ScrutinyRequest, open: (handle: string) => Promise<TranscriptStore>, signal?: AbortSignal,
): Promise<ReturnType<Reply>> {
  const { step, full, maxBytes, offset, ...listingRequest } = request;
  const { handle, xid, filter, limit, cursor } = listingRequest;
  if ((filter || step !== undefined) && !xid) throw new Error("filter and step require xid.");
  if (filter && step !== undefined) throw new Error("Choose a filter or an original step.");
  if (step !== undefined && (limit !== undefined || cursor !== undefined)) {
    throw new Error("limit and cursor apply only to listings. Use maxBytes and offset for a step.");
  }
  if (step === undefined && (full || maxBytes !== undefined || offset !== undefined)) {
    throw new Error("full, maxBytes and offset require a step.");
  }
  if (full && (maxBytes !== undefined || offset !== undefined)) {
    throw new Error("A full record cannot be combined with maxBytes or offset.");
  }

  const store = await open(handle);
  try {
    if (step === undefined || !xid) {
      const listing = await store.listPage(listingRequest, signal);
      return listingReply(listing, reply);
    }
    const exchange = await store.select({ kind: "exchange", exchangeId: xid });
    if (!exchange) return reply({ xid, found: false });
    if (full) {
      const record = await stepRecord(exchange.records, step, signal);
      return reply({ xid, found: true, step, record, trace: exchange.trace });
    }
    const excerpt = await stepExcerpt(exchange, step, maxBytes, offset, signal);
    return reply({ xid, found: true, step, excerpt });
  } finally {
    await store.close();
  }
}
