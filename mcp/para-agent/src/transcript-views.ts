import { execFile } from "node:child_process";
import path from "node:path";
import type { AssemblyRecord, TerminalOutcome } from "./normalized-record.ts";
import type { ExchangeSummary, Filter, RecordSummary, StepExcerpt } from "./scrutiny.ts";
import { resolveNuBin } from "./mux.js";

const script = path.join(import.meta.dirname, "scrutinize.nu");

// The store adds the accepted prompt to the receiver records at commit time.
export type TranscriptRecord = AssemblyRecord | {
  _type: "prompt";
  record_id: string;
  text: string;
  content_sha256: string;
  observed_at: string;
  source: { kind: "mediation_ingress"; request_id?: string };
};

// Keep arbitrary payloads out of the projection transport. The host dereferences
// steps against the same validated snapshot, preserving exact nested JSON.
export function recordMetadata(records: TranscriptRecord[]) {
  return records.map((record) => {
    const { _type, observed_at, source } = record;
    return {
      _type,
      ...("tool_name" in record && { tool_name: record.tool_name }),
      ...("tool_use_id" in record && { tool_use_id: record.tool_use_id, status: record.status }),
      ...("phase" in record && { phase: record.phase }),
      observed_at, source,
    };
  });
}

interface Window { from: number; limit: number }

function project(view: Filter | "step" | "exchanges", rows: unknown[], signal?: AbortSignal,
  options: { step?: number; page?: Window } = {}): Promise<{ total: number; rows: unknown[] }> {
  const input = JSON.stringify({ view, rows, ...options });
  return new Promise((resolve, reject) => {
    const child = execFile(resolveNuBin(),
      ["--no-config-file", "--no-std-lib", "--stdin", script],
      { cwd: import.meta.dirname, windowsHide: true, signal, timeout: 15_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        // Nu's diagnostics can contain ledger values. Never forward them as MCP text.
        if (error) {
          reject(new Error(`Transcript view '${view}' failed (${error.code ?? error.signal ?? "Nu error"}).`));
          return;
        }
        try {
          const result: unknown = JSON.parse(stdout);
          const { from = 0, limit = rows.length } = options.page ?? {};
          if (isRow(result) && isCount(result.total) && result.total >= from && result.total <= rows.length
              && Array.isArray(result.rows) && result.rows.length === Math.min(limit, result.total - from)) {
            return resolve({ total: result.total, rows: result.rows });
          }
        } catch { /* malformed output is a provider failure */ }
        reject(new Error("Invalid transcript view response."));
      });
    child.stdin!.on("error", () => reject(new Error("Could not send transcript view input.")));
    child.stdin!.end(input);
  });
}

export interface Exchange {
  exchange_id: string;
  exchange_index: number;
  exchange_start: string;
  exchange_end: string;
  status: TerminalOutcome;
  records: TranscriptRecord[];
  application?: { id: string };
  model?: { id: string };
  outcome?: { code: string };
  trace: {
    complete: boolean;
    omissions: { code: string; detail: string; source_ref?: string }[];
    raw?: {
      relative_ref: string; sha256: string; bytes: number; format: string;
      adapter: { id: string; version: string; profile_id?: string };
      application_id?: string; application_version?: string;
      frame_count?: number; malformed_frame_count?: number;
    };
  };
}

function isRow(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export async function summarizeExchanges(exchanges: Exchange[], signal?: AbortSignal): Promise<ExchangeSummary[]> {
  const rows = exchanges.map((exchange) => ({
    exchange_id: exchange.exchange_id,
    exchange_index: exchange.exchange_index,
    exchange_start: exchange.exchange_start,
    exchange_end: exchange.exchange_end,
    start_ms: Date.parse(exchange.exchange_start),
    end_ms: Date.parse(exchange.exchange_end),
    status: exchange.status,
    application_id: exchange.application?.id,
    model_id: exchange.model?.id,
    types: exchange.records.map((record) => record._type),
    trace_complete: exchange.trace.complete,
    omissions: exchange.trace.omissions.length,
  }));
  const { rows: result } = await project("exchanges", rows, signal);
  if (result.length !== rows.length) throw new Error("Incomplete exchange summary returned by Nu.");
  return result.map((row, i): ExchangeSummary => {
    const source = rows[i]!;
    if (!isRow(row) || row.exchange_id !== source.exchange_id || row.exchange_index !== source.exchange_index
        || row.exchange_start !== source.exchange_start || row.exchange_end !== source.exchange_end
        || row.status !== source.status || row.trace_complete !== source.trace_complete
        || row.omissions !== source.omissions || row.application_id !== source.application_id
        || row.model_id !== source.model_id || !isCount(row.duration_ms) || !isCount(row.records)
        || !isCount(row.tool_calls) || !isCount(row.thinking)) {
      throw new Error("Invalid exchange summary returned by Nu.");
    }
    return {
      exchange_id: row.exchange_id, exchange_index: row.exchange_index,
      exchange_start: row.exchange_start, exchange_end: row.exchange_end, duration_ms: row.duration_ms,
      status: source.status, records: row.records, tool_calls: row.tool_calls, thinking: row.thinking,
      trace_complete: row.trace_complete, omissions: row.omissions,
      ...(source.application_id !== undefined && { application_id: source.application_id }),
      ...(source.model_id !== undefined && { model_id: source.model_id }),
    };
  });
}

// Measure listings and slice excerpts using the same payload representation.
function payloadOf(record: TranscriptRecord): Pick<StepExcerpt, "field" | "format" | "text"> {
  const [field, value]: [StepExcerpt["field"], unknown] = "result" in record ? ["result", record.result]
    : "input" in record ? ["input", record.input] : ["text", record.text];
  const raw = typeof value === "string" && value.isWellFormed();
  return { field, format: raw ? "text" : "json", text: raw ? value : JSON.stringify(value) };
}

export async function projectRecords(records: TranscriptRecord[], filter: Filter, page: Window, signal?: AbortSignal) {
  const { total, rows } = await project(filter, recordMetadata(records), signal, { page });
  if (filter === "summary" && total !== records.length) {
    throw new Error("Incomplete transcript summary returned by Nu.");
  }
  let previous = page.from - 1;
  const result = rows.map((row, i): RecordSummary => {
    const invalid = () => new Error("Invalid transcript metadata returned by Nu.");
    if (!isRow(row) || !isCount(row.step) || row.step <= previous || row.step >= records.length
        || (filter === "summary" && row.step !== page.from + i)) throw invalid();
    const step = row.step;
    previous = step;
    const record = records[step]!;
    if (row.type !== record._type) throw invalid();
    const bytes = Buffer.byteLength(payloadOf(record).text);
    switch (record._type) {
      case "prompt":
      case "thinking":
        return { step, type: record._type, bytes };
      case "response":
        if (row.phase !== record.phase) throw invalid();
        return { step, type: record._type, phase: record.phase, bytes };
      case "tool_call":
      case "tool_result":
        if (row.tool_use_id !== record.tool_use_id || row.status !== record.status
            || (typeof row.tool_name !== "string" && row.tool_name !== null)) throw invalid();
        return { step, type: record._type, tool_name: row.tool_name, tool_use_id: row.tool_use_id,
          status: record.status, bytes };
    }
  });
  return { total, rows: result };
}

export async function stepRecord(records: TranscriptRecord[], step: number, signal?: AbortSignal) {
  const { rows: result } = await project("step", recordMetadata(records), signal, { step });
  if (step >= records.length && !result.length) return null;
  if (result.length !== 1 || result[0] !== step || !records[step]) {
    throw new Error("Invalid transcript step returned by Nu.");
  }
  return records[step];
}

export const DEFAULT_EXCERPT_BYTES = 512;
export const MAX_EXCERPT_BYTES = 65536;

// The budget is on the UTF-8 payload, before JSON envelope and escaping.
export async function stepExcerpt(exchange: Exchange, step: number, maxBytes = DEFAULT_EXCERPT_BYTES, offset = 0, signal?: AbortSignal): Promise<StepExcerpt | null> {
  if (!Number.isSafeInteger(step) || step < 0 || !Number.isSafeInteger(offset) || offset < 0
      || !Number.isSafeInteger(maxBytes) || maxBytes < 4 || maxBytes > MAX_EXCERPT_BYTES) {
    throw new Error("Invalid step, offset, or excerpt byte limit.");
  }
  const record = await stepRecord(exchange.records, step, signal);
  if (!record) return null;
  const { field, format, text } = payloadOf(record);
  const body = Buffer.from(text);
  const continuation = (at: number) => at < body.length && (body[at]! & 0xc0) === 0x80;
  if (offset > body.length || continuation(offset)) {
    throw new Error("Excerpt offset must be a UTF-8 boundary within the step payload.");
  }
  let end = Math.min(body.length, offset + maxBytes);
  while (continuation(end)) end--;
  return {
    field, format, text: body.toString("utf8", offset, end),
    offset, bytes: end - offset, total_bytes: body.length,
    omitted_before: offset, omitted_after: body.length - end,
    next_offset: end < body.length ? end : null,
    trace_complete: exchange.trace.complete, trace_omissions: exchange.trace.omissions.length,
  };
}
