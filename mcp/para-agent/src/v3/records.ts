/** Wire records for the internal v3 workspace ledger. */
import type { AssemblyRecord, RawTraceRef, TerminalOutcome } from "../normalized-record.ts";

export interface Header {
  record_type: "transcript_header";
  schema_version: 3;
  workspace_id: string;
  ledger_id: string;
  route_version: 1;
  created_at: string;
}

export type Endpoint =
  | { strength: "unknown" }
  | { strength: "asserted" | "host_bound"; participant_id: string; session_id?: string };

export interface Binding {
  collaboration_id: string;
  assignment_id: string;
  sender: Endpoint;
  receiver: { participant_id: string; session_id: string };
  application_id: string;
  profile_id: string;
  lane_id: string;
}

export type Selector = "prompt" | "reply" | number;
export interface Address {
  workspace_id: string;
  ledger_id: string;
  exchange_id: string;
  selector: Selector;
}
export interface Content {
  text: string;
  bytes: number;
  sha256: string;
}
export interface Citation {
  relation: "answers" | "cites" | "challenges" | "supersedes";
  target: Address;
  // null means unresolved when accepted. Never backfill that observation.
  target_sha256: string | null;
  excerpt?: { start: number; end: number; content: Content };
}

export type Continuation =
  | { mode: "fresh" }
  | { mode: "reconstruction"; predecessor_session_id: string }
  | { mode: "native_resume"; store_id: string; conversation_id: string; expected_head?: string;
      expected_input_step?: number; expected_turn_id?: string };

export interface Acceptance {
  record_type: "exchange_acceptance";
  schema_version: 3;
  ledger_id: string;
  exchange_id: string;
  accepted_at: string;
  binding: Binding;
  operation: "submit" | "continue";
  retry: {
    key_sha256: string;
    intent_version: 1;
    intent_sha256: string;
    authorization: { kind: "host"; principal_id: string } | { kind: "capability"; verifier_sha256: string };
  };
  writer_generation: string;
  native_lease_generation?: string;
  continuation: Continuation;
  requested_model?: string;
  prompt: Content;
  citations: Citation[];
  inputs: Content[];
  report: "none" | "terminal_answer";
  deadline_ms: number | null;
}

export type Basis =
  | { kind: "unknown" }
  | { kind: "observed" | "asserted"; revision: string; changes_sha256: string };

export interface Terminal {
  record_type: "exchange";
  schema_version: 3;
  ledger_id: string;
  exchange_id: string;
  acceptance_sha256: string;
  binding: Binding;
  exchange_index: number;
  exchange_end: string;
  status: TerminalOutcome;
  execution_generation: string | null;
  native_stop_confirmed: boolean;
  session_relation: "fresh" | "reconstruction" | "resume_observed" | "unverified";
  // AGY reports conversation-relative step numbers, never a native turn UUID.
  native?: { store_id: string | null; conversation_id: string; turn_id: string | null; source: RawTraceRef;
    steps?: { input: number; response: number; input_frame: number; response_frame: number } };
  model?: { id: string; source: RawTraceRef };
  usage?: { scope: "claude_model_since_last_result" | "agy_result" | "codex_turn"; source: RawTraceRef;
    tokens: Partial<Record<"input" | "output" | "thinking" | "cache_read" | "cache_creation" | "total", number>> };
  evidence: { before: Basis; after: Basis; tools: "observed" | "unavailable" };
  delivery: { events: { stage: "rendered" | "adapter_emitted" | "host_acknowledged" | "receiver_observed" | "model_visible";
    observed_at: string; evidence: { kind: "mediation_observation" | "adapter_receipt" | "host_receipt" | "native_event"; ref: string } }[] };
  trace: { complete: boolean; raw?: { relative_ref: string; bytes: number; sha256: string; frame_count: number };
    omissions: { code: string; detail: string }[] };
  // Receiver records only. The accepted prompt always owns step zero.
  records: AssemblyRecord[];
  report: null | { selector: "reply"; sha256: string; bytes: number; media_type: "text/plain" | "text/markdown" };
  claims: Citation[];
  // Rejected assertions are evidence of a validation failure, never resolved citations.
  diagnostics?: { code: string; rejected_claims?: Citation[] }[];
  failure_code?: string;
}

export interface Marker {
  record_type: "exchange_terminal";
  schema_version: 3;
  ledger_id: string;
  exchange_id: string;
  terminal_sha256: string;
  status: TerminalOutcome;
  recovered: boolean;
}

export type LedgerRow = Header | Acceptance | Terminal | Marker;
export interface Entry { acceptance: Acceptance; terminal?: Terminal; marker?: Marker }
