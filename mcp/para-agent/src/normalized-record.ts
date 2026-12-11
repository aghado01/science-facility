/**
 * Canonical typed boundary ("the door") between untrusted receiver-native
 * streams and para-agent's client-agnostic mediation pipeline.
 *
 * Inbound native streams are `unknown`; every adapter projects them into
 * these closed, owned unions.
 */

import { createHash } from "node:crypto";

export type TerminalOutcome = "completed" | "failed" | "interrupted" | "timeout";

export interface RawTraceByteSpan {
  readonly start: number;
  readonly length: number;
}

export type RawTraceRef =
  | {
      readonly kind: "receiver_native";
      readonly trace_ref: string;
      readonly frame_index: number;
      readonly native_event_id?: string;
    }
  | {
      readonly kind: "receiver_native";
      readonly trace_ref: string;
      readonly byte_span: RawTraceByteSpan;
      readonly native_event_id?: string;
    };

type ResultStatus = "completed" | "failed" | "cancelled";
type CallStatus = ResultStatus | "pending" | "running";

// The same payload crosses both boundaries. Only the evidence envelope changes,
// and prompt echoes remain delivery evidence rather than transcript records.
type Payload =
  | { readonly _type: "prompt_echo"; readonly text: string }
  | { readonly _type: "thinking"; readonly text: string }
  | { readonly _type: "tool_call"; readonly tool_use_id: string; readonly tool_name: string;
      readonly tool_kind?: string; readonly status?: CallStatus; readonly input: unknown }
  | { readonly _type: "tool_result"; readonly tool_use_id: string; readonly status?: ResultStatus; readonly result: unknown }
  | { readonly _type: "response"; readonly text: string };

export type NormalizedRecordKind = Payload["_type"];

interface Observation {
  readonly observed_at: string;
  readonly native_timestamp?: string;
}

interface AdapterEvidence extends Observation {
  readonly source_ref: RawTraceRef;
  readonly native_turn_id?: string;
}

export type NormalizedRecord = Payload & AdapterEvidence;

type Stored<P extends Payload> = P extends { _type: "prompt_echo" } ? never
  : P extends { _type: "response" } ? P & { readonly phase: "partial" | "commentary" | "final"; readonly content_sha256: string }
  : P extends { _type: "tool_call" | "tool_result" } ? P & Required<Pick<P, "status">>
  : P;

export type AssemblyRecord = Stored<Payload> & Observation & {
  readonly record_id: string;
  readonly source: RawTraceRef;
};

export const REQUIRED_RECORD_FIELDS = Object.freeze({
  prompt_echo: ["text"],
  thinking: ["text"],
  tool_call: ["tool_use_id", "tool_name", "input"],
  tool_result: ["tool_use_id", "result"],
  response: ["text"],
} satisfies { [K in NormalizedRecordKind]: (keyof Extract<Payload, { _type: K }>)[] });

export class AdapterError extends Error {
  readonly code: string;
  declare readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AdapterError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function projectRecord(
  mapping: { kind: unknown; native_type: string },
  fields: Record<string, unknown>,
  evidence: AdapterEvidence,
): NormalizedRecord {
  const kind = mapping.kind;
  if (!isNormalizedRecordKind(kind)) throw new AdapterError("ADAPTER_EVENT_FIELD_INVALID", "unknown record kind");
  for (const name of REQUIRED_RECORD_FIELDS[kind]) {
    if (fields[name] == null) {
      throw new AdapterError("ADAPTER_EVENT_FIELD_MISSING",
        `native '${mapping.native_type}' event did not supply '${name}' for ${kind}`);
    }
  }
  function stringField(name: string): string {
    const value = fields[name];
    if (typeof value !== "string" || (name !== "text" && !value.length)) {
      throw new AdapterError("ADAPTER_EVENT_FIELD_INVALID", `${kind}.${name} must be a valid string`);
    }
    return value;
  }
  const { status } = fields;
  switch (kind) {
    case "prompt_echo":
    case "thinking":
    case "response":
      return { ...evidence, _type: kind, text: stringField("text") };
    case "tool_call":
    case "tool_result": {
      const tool_use_id = stringField("tool_use_id");
      const finished = status === "completed" || status === "failed" || status === "cancelled";
      if (kind === "tool_call") {
        if (status !== undefined && !finished && status !== "pending" && status !== "running") {
          throw new AdapterError("ADAPTER_EVENT_FIELD_INVALID", "invalid tool_call status");
        }
        return { ...evidence, _type: kind, tool_use_id, tool_name: stringField("tool_name"), input: fields.input,
          ...(fields.tool_kind !== undefined ? { tool_kind: stringField("tool_kind") } : {}),
          ...(status !== undefined ? { status } : {}) };
      }
      if (status !== undefined && !finished) {
        throw new AdapterError("ADAPTER_EVENT_FIELD_INVALID", "invalid tool_result status");
      }
      return { ...evidence, _type: kind, tool_use_id, result: fields.result,
        ...(status !== undefined ? { status } : {}) };
    }
  }
}

function digest(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function recordId(exchangeId: string, source: RawTraceRef, kind: string): string {
  const locator = "frame_index" in source
    ? `frame:${source.frame_index}`
    : `span:${source.byte_span.start}:${source.byte_span.length}`;
  return "rec-" + digest(`${exchangeId}|${locator}|${kind}`);
}

export function canonicalRecord(exchangeId: string, record: NormalizedRecord | null): AssemblyRecord | null {
  if (!record || record._type === "prompt_echo") return null;
  const base = {
    record_id: recordId(exchangeId, record.source_ref, record._type),
    observed_at: record.observed_at,
    ...(record.native_timestamp ? { native_timestamp: record.native_timestamp } : {}),
    source: record.source_ref,
  };
  switch (record._type) {
    case "thinking":
      return { ...base, _type: record._type, text: record.text };
    case "tool_call":
      return { ...base, _type: record._type, tool_use_id: record.tool_use_id, tool_name: record.tool_name,
        ...(record.tool_kind ? { tool_kind: record.tool_kind } : {}),
        status: record.status ?? "running", input: record.input };
    case "tool_result":
      return { ...base, _type: record._type, tool_use_id: record.tool_use_id,
        status: record.status ?? "completed", result: record.result };
    case "response":
      return { ...base, _type: record._type, phase: "partial", text: record.text, content_sha256: digest(record.text) };
    default:
      throw new AdapterError("NATIVE_RECORD_UNSUPPORTED", "unsupported receiver record");
  }
}

interface TerminalProjection {
  terminal: { reply_source: { strategy: string } };
  mediation: { exchange_id: string };
  source_ref: RawTraceRef;
  observed_at: string;
  provenance: { native_timestamp?: string };
}

export function enrichFinalResponse(records: readonly AssemblyRecord[], terminalProjection: TerminalProjection, reply: string): AssemblyRecord[] {
  const result = [...records];
  if (terminalProjection.terminal.reply_source.strategy === "latest_record") {
    const index = result.findLastIndex((record) => record._type === "response");
    const response = result[index];
    if (response?._type !== "response" || response.text !== reply) {
      throw new AdapterError("NATIVE_TERMINAL_REPLY_UNBOUND", "terminal reply is not bound to the projected response record");
    }
    result[index] = { ...response, phase: "final" };
    return result;
  }

  result.push({
    _type: "response",
    record_id: recordId(terminalProjection.mediation.exchange_id, terminalProjection.source_ref, "response-final"),
    observed_at: terminalProjection.observed_at,
    ...(terminalProjection.provenance.native_timestamp
      ? { native_timestamp: terminalProjection.provenance.native_timestamp }
      : {}),
    phase: "final",
    text: reply,
    content_sha256: digest(reply),
    source: terminalProjection.source_ref,
  });
  return result;
}

export function validateRecords(
  input: readonly (AssemblyRecord | { _type: "prompt" })[],
  status: TerminalOutcome,
  fail: (code: string, message: string) => never,
) {
  const records = input;
  if (!Array.isArray(input)) fail("ASSEMBLY_INVALID_RECORDS", "records must be an array");
  if (records.some((record) => !record || typeof record !== "object" || Array.isArray(record))) {
    fail("ASSEMBLY_INVALID_RECORDS", "records must contain objects only");
  }
  if (records.some((record) => record._type === "prompt")) {
    fail(
      "ASSEMBLY_INGRESS_OWNERSHIP",
      "records must contain receiver-derived records only; TranscriptStore owns the accepted ingress prompt",
    );
  }

  const finalResponses = records.filter(
    (record) => record._type === "response" && record.phase === "final",
  );
  if (status === "completed") {
    const final = records.at(-1);
    if (final?._type !== "response" || finalResponses.length !== 1 || final !== finalResponses[0]) {
      fail(
        "ASSEMBLY_TERMINAL_REPLY_REQUIRED",
        "completed assembly requires exactly one final receiver response as the last normalized record",
      );
    }
    if (typeof final.text !== "string" || final.content_sha256 !== digest(final.text)) {
      fail("ASSEMBLY_TERMINAL_REPLY_INVALID", "final receiver response text and digest do not agree");
    }
    if (final.source?.kind !== "receiver_native") {
      fail("ASSEMBLY_TERMINAL_REPLY_INVALID", "final receiver response must carry receiver-native evidence");
    }
  } else if (finalResponses.length !== 0) {
    fail("ASSEMBLY_NONCOMPLETED_REPLY", "non-completed assembly cannot expose a final receiver reply");
  }
}

export const TERMINAL_OUTCOMES: ReadonlySet<TerminalOutcome> = new Set([
  "completed",
  "failed",
  "interrupted",
  "timeout",
]);

export const NORMALIZED_RECORD_KINDS: ReadonlySet<string> = new Set(Object.keys(REQUIRED_RECORD_FIELDS));

export function isTerminalOutcome(value: unknown): value is TerminalOutcome {
  return typeof value === "string" && TERMINAL_OUTCOMES.has(value as TerminalOutcome);
}

export function isNormalizedRecordKind(value: unknown): value is NormalizedRecordKind {
  return typeof value === "string" && NORMALIZED_RECORD_KINDS.has(value);
}
