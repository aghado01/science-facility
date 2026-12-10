/**
 * Canonical typed boundary ("the door") between untrusted receiver-native
 * streams and para-agent's client-agnostic mediation pipeline.
 *
 * Inbound native streams are `unknown`; every adapter projects them into
 * these closed, owned unions.
 */

export type TerminalOutcome = "completed" | "failed" | "interrupted" | "timeout";

export type NormalizedRecordKind =
  | "prompt_echo"
  | "thinking"
  | "tool_call"
  | "tool_result"
  | "response";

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

export interface NormalizedRecordBase {
  readonly source_ref: RawTraceRef;
  readonly native_message_id?: string;
  readonly native_timestamp?: string;
}

export interface PromptEchoRecord extends NormalizedRecordBase {
  readonly kind: "prompt_echo";
  readonly text: string;
}

export interface ThinkingRecord extends NormalizedRecordBase {
  readonly kind: "thinking";
  readonly text: string;
}

export interface ToolCallRecord extends NormalizedRecordBase {
  readonly kind: "tool_call";
  readonly tool_use_id: string;
  readonly tool_name: string;
  readonly input: unknown;
}

export interface ToolResultRecord extends NormalizedRecordBase {
  readonly kind: "tool_result";
  readonly tool_use_id: string;
  readonly result: unknown;
  readonly is_error?: boolean;
}

export interface ResponseRecord extends NormalizedRecordBase {
  readonly kind: "response";
  readonly text: string;
}

export type NormalizedRecord =
  | PromptEchoRecord
  | ThinkingRecord
  | ToolCallRecord
  | ToolResultRecord
  | ResponseRecord;

export const TERMINAL_OUTCOMES: ReadonlySet<TerminalOutcome> = new Set([
  "completed",
  "failed",
  "interrupted",
  "timeout",
]);

export const NORMALIZED_RECORD_KINDS: ReadonlySet<NormalizedRecordKind> = new Set([
  "prompt_echo",
  "thinking",
  "tool_call",
  "tool_result",
  "response",
]);

export function isTerminalOutcome(value: unknown): value is TerminalOutcome {
  return typeof value === "string" && TERMINAL_OUTCOMES.has(value as TerminalOutcome);
}

export function isNormalizedRecordKind(value: unknown): value is NormalizedRecordKind {
  return typeof value === "string" && NORMALIZED_RECORD_KINDS.has(value as NormalizedRecordKind);
}
