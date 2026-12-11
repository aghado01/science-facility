import { execFile } from "node:child_process";
import path from "node:path";

// Never resolve executable code relative to the workspace containing the ledger.
const script = path.join(import.meta.dirname, "scrutinize.nu");
const bundledNu = path.join(import.meta.dirname, "../deps/bin/nu", process.platform === "win32" ? "nu.exe" : "nu");

interface TranscriptRecord {
  _type: string;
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

type Filter = "all" | "tools" | "thinking" | "failures" | "summary";

function project(view: Filter | "step" | "exchanges", rows: unknown[], signal?: AbortSignal, step?: number): Promise<unknown[]> {
  const input = JSON.stringify({ view, rows, step });
  return new Promise((resolve, reject) => {
    const child = execFile(process.env.PARA_NU_BIN || bundledNu,
      ["--no-config-file", "--no-std-lib", "--stdin", script],
      { windowsHide: true, signal, timeout: 15_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        // Nu's diagnostics can contain ledger values. Never forward them as MCP text.
        if (error) {
          reject(new Error(`Transcript view '${view}' failed (${error.code ?? error.signal ?? "Nu error"}).`));
          return;
        }
        try {
          const result: unknown = JSON.parse(stdout);
          if (Array.isArray(result)) return resolve(result);
        } catch { /* malformed output is a provider failure */ }
        reject(new Error("Invalid transcript view response."));
      });
    child.stdin!.on("error", () => reject(new Error("Could not send transcript view input.")));
    child.stdin!.end(input);
  });
}

interface Exchange {
  exchange_id: string;
  exchange_index: number;
  exchange_start: string;
  exchange_end: string;
  status: string;
  records: TranscriptRecord[];
  application?: { id: string };
  model?: { id: string };
  trace: { complete: boolean; omissions: unknown[] };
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
  const result = await project("exchanges", rows, signal);
  if (result.length !== rows.length || result.some((row, i) =>
    !row || typeof row !== "object" || !("exchange_id" in row) || row.exchange_id !== rows[i]?.exchange_id)) {
    throw new Error("Invalid exchange summary returned by Nu.");
  }
  return result;
}

export async function projectRecords(records: TranscriptRecord[], filter: Filter, step?: number, signal?: AbortSignal) {
  const view = step === undefined ? filter : "step";
  const result = await project(view, recordMetadata(records), signal, step);
  if (view === "summary") {
    if (result.length !== records.length || result.some((row, i) =>
      !row || typeof row !== "object" || !("step" in row) || row.step !== i)) {
      throw new Error("Invalid record summary returned by Nu.");
    }
    return { records: result };
  }
  let previous = -1;
  const steps = result.map((index) => {
    if (typeof index !== "number" || !Number.isSafeInteger(index) || index <= previous || index >= records.length
        || (step !== undefined && index !== step)) {
      throw new Error("Invalid transcript step returned by Nu.");
    }
    previous = index;
    return index;
  });
  if ((view === "all" && steps.length !== records.length)
      || (step !== undefined && step < records.length && !steps.length)) {
    throw new Error("Incomplete transcript projection returned by Nu.");
  }
  return {
    records: steps.map((index) => records[index]),
    ...(view === "all" || view === "step" ? {} : { steps }),
  };
}
