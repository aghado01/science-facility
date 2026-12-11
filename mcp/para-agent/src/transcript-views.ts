import { execFile } from "node:child_process";
import path from "node:path";
import { resolveNuBin } from "./mux.js";

const script = path.join(import.meta.dirname, "scrutinize.nu");

interface TranscriptRecord {
  _type: string;
  text?: string;
  input?: unknown;
  result?: unknown;
  tool_name?: string;
  tool_use_id?: string;
  status?: string;
  phase?: string;
  observed_at: string;
  source: object;
}

// Keep arbitrary payloads out of the projection transport. The host dereferences
// steps against the same validated snapshot, preserving exact nested JSON.
export function recordMetadata(records: TranscriptRecord[]) {
  return records.map(({ _type, tool_name, tool_use_id, status, phase, observed_at, source }) =>
    ({ _type, tool_name, tool_use_id, status, phase, observed_at, source }));
}

export type Filter = "tools" | "thinking" | "failures" | "summary";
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
          const result = JSON.parse(stdout);
          const { from = 0, limit = rows.length } = options.page ?? {};
          if (Number.isSafeInteger(result.total) && result.total >= from && result.total <= rows.length
              && Array.isArray(result.rows) && result.rows.length === Math.min(limit, result.total - from)) {
            return resolve(result);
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
  status: string;
  records: TranscriptRecord[];
  application?: { id: string };
  model?: { id: string };
  outcome?: { code: string };
  trace: { complete: boolean; omissions: { code: string }[] };
}

export async function summarizeExchanges(exchanges: Exchange[], signal?: AbortSignal) {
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
  if (result.length !== rows.length || result.some((row, i) =>
    !row || typeof row !== "object" || !("exchange_id" in row) || row.exchange_id !== rows[i]?.exchange_id)) {
    throw new Error("Invalid exchange summary returned by Nu.");
  }
  return result;
}

// Measure listings and slice excerpts using the same payload representation.
function payloadOf(record: TranscriptRecord) {
  const field = record._type === "tool_result" ? "result" : record._type === "tool_call" ? "input" : "text";
  const value = record[field];
  const raw = typeof value === "string" && value.isWellFormed();
  return { field, format: raw ? "text" : "json", text: raw ? value : JSON.stringify(value) };
}

export async function projectRecords(records: TranscriptRecord[], filter: Filter, page: Window, signal?: AbortSignal) {
  const { total, rows } = await project(filter, recordMetadata(records), signal, { page });
  if (filter === "summary" && total !== records.length) {
    throw new Error("Incomplete transcript summary returned by Nu.");
  }
  let previous = page.from - 1;
  const result = rows.map((row, i) => {
    if (!row || typeof row !== "object" || !("step" in row) || !("type" in row)
        || typeof row.step !== "number" || !Number.isSafeInteger(row.step) || row.step <= previous
        || row.step >= records.length || row.type !== records[row.step]!._type
        || (filter === "summary" && row.step !== page.from + i)) {
      throw new Error("Invalid transcript metadata returned by Nu.");
    }
    previous = row.step;
    return { ...row, bytes: Buffer.byteLength(payloadOf(records[row.step]!).text) };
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
export async function stepExcerpt(exchange: Exchange, step: number, maxBytes = DEFAULT_EXCERPT_BYTES, offset = 0, signal?: AbortSignal) {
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
