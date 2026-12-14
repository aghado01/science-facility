import { isDeepStrictEqual } from "node:util";
import transcriptV3Schema from "../schemas/transcript-v3.schema.json" with { type: "json" };
import { createSchemaValidator } from "../schema-validator.ts";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import {
  assertExchangeEvidence, assertSchema, PersistedValidationError, sha256Utf8, transcriptExchangeV2Schema,
} from "../schema-validation.js";
import type { Acceptance, Citation, Content, Entry, Header, LedgerRow, Marker, Terminal } from "./records.ts";
import { contribution } from "./views.ts";

// Keep this registry off the live v2 startup path. The schema imports only
// receiver record, delivery and trace coordinate definitions from v2.
export { transcriptV3Schema };
const ajv = createSchemaValidator({ ownProperties: true });
ajv.addSchema(transcriptExchangeV2Schema);
const validate = ajv.compile(transcriptV3Schema);

export function check(ok: unknown, code: string, message: string): asserts ok {
  if (!ok) throw new PersistedValidationError(code, message);
}

export function assertRow(value: unknown): asserts value is LedgerRow {
  assertSchema(validate, value, "transcript_v3");
  // Enforce plain JSON and well-formed Unicode even on in-memory fixture input.
  semanticSha256(value);
}

function assertContent(body: Content) {
  check(Buffer.byteLength(body.text) === body.bytes && sha256Utf8(body.text) === body.sha256,
    "CONTENT_MISMATCH", "Declared length and SHA-256 must match the exact UTF-8 bytes");
}

/** Resolve against the prefix at the time of the claim. Never upgrade a null digest during replay. */
export function assertCitations(header: Header, entries: ReadonlyMap<string, Entry>, citations: Citation[]) {
  for (const { target, target_sha256, excerpt } of citations) {
    if (target_sha256 === null) {
      check(!excerpt, "UNRESOLVED_EXCERPT", "An unverified target cannot authenticate supplied bytes");
      continue;
    }
    const entry = entries.get(target.exchange_id);
    const body = entry && contribution(entry, target.selector);
    check(target.workspace_id === header.workspace_id && target.ledger_id === header.ledger_id &&
      body && sha256Utf8(body.text) === target_sha256,
      "CITATION_MISMATCH", "Resolved citation must match an available contribution in this ledger");
    if (excerpt) {
      assertContent(excerpt.content);
      const { start, end, content } = excerpt;
      const bytes = Buffer.from(body.text);
      check(start < end && end <= bytes.length && bytes.subarray(start, end).equals(Buffer.from(content.text)),
        "EXCERPT_MISMATCH", "Excerpt must match the target's half-open UTF-8 byte range");
    }
  }
}

export function assertAcceptance(header: Header, row: Acceptance) {
  check(row.native_lease_generation === undefined || row.native_lease_generation === row.writer_generation,
    "NATIVE_GENERATION", "Native reservation must be held by the accepting workspace writer");
  check(row.ledger_id === header.ledger_id && Date.parse(row.accepted_at) >= Date.parse(header.created_at),
    "ACCEPTANCE_HEADER_MISMATCH", "Acceptance must belong to an existing ledger");
  assertContent(row.prompt);
  row.inputs.forEach(assertContent);
  const { continuation, binding } = row;
  if (continuation.mode === "reconstruction") {
    check(binding.receiver.session_id !== continuation.predecessor_session_id &&
      (row.inputs.length || row.citations.some(c => c.excerpt)),
      "RECONSTRUCTION_INVALID", "Reconstruction needs a distinct session and supplied context");
  }
}

export function assertTerminal(a: Acceptance, row: Terminal, index: number) {
  check(row.ledger_id === a.ledger_id && row.exchange_id === a.exchange_id &&
    row.acceptance_sha256 === semanticSha256(a) && isDeepStrictEqual(row.binding, a.binding),
    "ACCEPTANCE_MISMATCH", "Terminal identity must match its original acceptance");
  check(row.exchange_index === index, "COMMIT_ORDER", "Exchange index must follow terminal commit order");
  const start = Date.parse(a.accepted_at), end = Date.parse(row.exchange_end);
  check(start <= end, "EXCHANGE_TIME_ORDER", "Terminal time precedes acceptance");
  const { native, session_relation: relation, status, failure_code, report } = row;
  const mode = a.continuation;
  const steps = native?.steps;
  const resultFrame = native && "frame_index" in native.source ? native.source.frame_index : undefined;
  if (steps) {
    check(a.binding.application_id === "agy" && native.turn_id === null && steps.input < steps.response &&
      steps.input_frame < steps.response_frame && resultFrame !== undefined && steps.response_frame < resultFrame,
      "NATIVE_INCOMPLETE", "Invalid AGY native step range or trace coordinates");
  }
  if (native && relation !== "unverified") {
    if (a.binding.application_id === "codex") {
      check(a.native_lease_generation && a.native_lease_generation === a.writer_generation &&
        status === "completed" && row.native_stop_confirmed && row.model && row.model.id === a.requested_model &&
        (mode.mode !== "native_resume" || (mode.expected_turn_id && mode.expected_turn_id !== native.turn_id)),
        "NATIVE_INCOMPLETE", "Expected a new completed Codex turn on the reserved profile");
    }
    const expected = mode.mode === "native_resume" ? mode.expected_input_step : 0;
    const qualified = a.binding.application_id === "agy"
      ? steps && steps.input === expected && a.native_lease_generation === a.writer_generation &&
        status === "completed" && row.native_stop_confirmed && row.trace.complete && row.trace.raw &&
        resultFrame === row.trace.raw.frame_count - 1 && (mode.mode !== "native_resume" || mode.expected_head)
      : native.turn_id;
    check(native.store_id && qualified, "NATIVE_INCOMPLETE", "Missing scoped native turn or adjacent AGY steps");
  }
  if (relation === "resume_observed") {
    check(mode.mode === "native_resume" && native && mode.store_id === native.store_id &&
      mode.conversation_id === native.conversation_id,
      "RESUME_MISMATCH", "Observed resume requires matching requested and observed native identities");
  } else {
    check(relation === "unverified" || (relation === mode.mode && native),
      "SESSION_RELATION_INVALID", "Session evidence must agree with the requested mode");
  }
  check(status === "completed" ? native && row.execution_generation && !failure_code : failure_code,
    "TERMINAL_OUTCOME_INVALID", "Completion needs native evidence and execution, other outcomes need a failure code");
  assertExchangeEvidence({ ...row, native: native ? { receiver: native } : {} }, start, end, row.records);
  if (row.usage) {
    const app = { agy_result: "agy", claude_model_since_last_result: "claude", codex_turn: "codex" }[row.usage.scope];
    const origin = app === "codex" ? row.model?.source : native?.source;
    check(native && origin && isDeepStrictEqual(row.usage.source, origin) && row.binding.application_id === app,
      "USAGE_SOURCE_INVALID", "Usage must refer to the provider's observed usage frame");
  }
  const final = row.records.at(-1);
  const required = status === "completed" && a.report === "terminal_answer";
  check(required ? report && final?._type === "response" &&
    report.sha256 === final.content_sha256 && report.bytes === Buffer.byteLength(final.text) : !report,
    "REPORT_MISMATCH", "Only the exact requested terminal answer may be published as a report");
}

export function assertMarker(terminal: Terminal, marker: Marker) {
  check(marker.exchange_id === terminal.exchange_id && marker.ledger_id === terminal.ledger_id &&
    marker.status === terminal.status && marker.terminal_sha256 === semanticSha256(terminal),
    "MARKER_MISMATCH", "Marker must attest to the exact terminal record");
}
