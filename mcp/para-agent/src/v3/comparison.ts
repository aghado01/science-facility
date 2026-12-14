import type { Basis, Binding, Continuation, Endpoint, Entry, Terminal } from "./records.ts";
import { projectFacts } from "./views.ts";

export type DeliveryStage = Terminal["delivery"]["events"][number]["stage"];
export type DeliveryAvailability = "pending" | "unavailable" | "observed";
export type DigestChange = "same" | "different" | "unknown";
export type BasisAuthority = "observed" | "asserted" | "mixed" | "unavailable";
export type SessionIdentityChange =
  | "same_bound_session"
  | "different_session_same_participant"
  | "different_participant";

export interface ExchangeDescription {
  exchange_id: string;
  ledger_id: string;
  accepted_at: string;
  exchange_end: string | null;
  status: ReturnType<typeof projectFacts>["status"];
  exchange_index: number | null;
  sender_strength: Endpoint["strength"];
  binding: Binding;
  requested_mode: Continuation["mode"];
  expected_head?: string;
  expected_input_step?: number;
  expected_turn_id?: string;
  usage?: Omit<NonNullable<Terminal["usage"]>, "source">;
  predecessor_session_id: string | null;
  session_relation: Terminal["session_relation"] | null;
  requested_model: string | null;
  observed_model: string | null;
  native_session: Omit<NonNullable<Terminal["native"]>, "source"> | null;
  prompt_sha256: string;
  reply_sha256: string | null;
  report_sha256: string | null;
  report: Terminal["report"];
  evidence: Terminal["evidence"] | null;
  tool_coverage: Terminal["evidence"]["tools"] | null;
  delivery: { availability: DeliveryAvailability; observed_stages: DeliveryStage[] };
  trace: { complete: boolean; omission_count: number } | null;
  native_stop_confirmed: boolean | null;
  recovered: boolean | null;
  failure_code: string | null;
  input_count: number;
  record_count: number;
  citation_count: number;
  unresolved_citation_count: number;
  claim_count: number;
  unresolved_claim_count: number;
  diagnostic_count: number;
  rejected_claim_count: number;
}

export interface SessionChange {
  identity: SessionIdentityChange;
  same_participant: boolean;
  same_bound_session: boolean;
  native_conversation: DigestChange;
  earlier_requested_mode: Continuation["mode"];
  later_requested_mode: Continuation["mode"];
  earlier_relation: Terminal["session_relation"] | null;
  later_relation: Terminal["session_relation"] | null;
}

export interface InputChange {
  status: "none_supplied" | "same" | "different";
  quoted_change: "none_supplied" | "same" | "different";
  supplied_inputs: "none_supplied" | "same" | "different";
  earlier_count: number;
  later_count: number;
  prompt_change: "same" | "different";
}

export interface BasisComparison {
  status: "same" | "different" | "unavailable";
  authority: BasisAuthority;
  revision_changed: boolean | null;
  working_changes_differ: boolean | null;
}

export interface BasisChange {
  within_earlier: BasisComparison;
  within_later: BasisComparison;
  between_turns: BasisComparison;
  start_to_start: BasisComparison;
}

export interface ExchangeComparison {
  earlier_published_before_later_acceptance: boolean;
  earlier_exchange_id: string;
  later_exchange_id: string;
  same_collaboration: boolean;
  same_assignment: boolean;
  earlier_status: ExchangeDescription["status"];
  later_status: ExchangeDescription["status"];
  earlier_exchange_index: number | null;
  later_exchange_index: number | null;
  report_change: DigestChange;
  reply_change: DigestChange;
  session_change: SessionChange;
  input_change: InputChange;
  basis_change: BasisChange;
  tool_coverage: {
    earlier: Terminal["evidence"]["tools"] | null;
    later: Terminal["evidence"]["tools"] | null;
  };
}

function compareDigest(earlier: string | null, later: string | null): DigestChange {
  if (earlier === null || later === null) return "unknown";
  return earlier === later ? "same" : "different";
}

function compareBasisPair(from: Basis | null, to: Basis | null): BasisComparison {
  if (!from || !to || from.kind === "unknown" || to.kind === "unknown") {
    return { status: "unavailable", authority: "unavailable", revision_changed: null, working_changes_differ: null };
  }
  const revision_changed = from.revision !== to.revision;
  const working_changes_differ = from.changes_sha256 !== to.changes_sha256;
  const authority: BasisAuthority = from.kind === to.kind ? from.kind : "mixed";
  return {
    status: revision_changed || working_changes_differ ? "different" : "same",
    authority,
    revision_changed,
    working_changes_differ,
  };
}

// A quotation is also supplied evidence, even with an empty inputs array.
// Changing the cited source or byte range matters even when the text repeats.
function quotations(entry: Entry) {
  return entry.acceptance.citations.flatMap(({ target, target_sha256, excerpt }) =>
    excerpt ? [JSON.stringify([target.workspace_id, target.ledger_id, target.exchange_id,
      target.selector, target_sha256, excerpt.start, excerpt.end, excerpt.content.sha256])] : []);
}

function orderedChange(a: string[], b: string[]): InputChange["status"] {
  if (!a.length && !b.length) return "none_supplied";
  return a.length === b.length && a.every((s, i) => s === b[i]) ? "same" : "different";
}

function compareInputs(earlier: Entry, later: Entry): InputChange {
  const a = earlier.acceptance.inputs;
  const b = later.acceptance.inputs;
  const prompt_change: "same" | "different" =
    earlier.acceptance.prompt.sha256 === later.acceptance.prompt.sha256 ? "same" : "different";
  const supplied_inputs = orderedChange(a.map(i => i.sha256), b.map(i => i.sha256));
  const quoted_change = orderedChange(quotations(earlier), quotations(later));
  const kinds = [supplied_inputs, quoted_change];
  return {
    status: kinds.includes("different") ? "different" : kinds.includes("same") ? "same" : "none_supplied",
    supplied_inputs, quoted_change,
    earlier_count: a.length,
    later_count: b.length,
    prompt_change,
  };
}

function compareNativeConversation(a: ExchangeDescription, b: ExchangeDescription): DigestChange {
  const earlier = a.native_session, later = b.native_session;
  if (!earlier || !later || a.session_relation === "unverified" || b.session_relation === "unverified")
    return "unknown";
  return a.binding.application_id === b.binding.application_id &&
    earlier.store_id === later.store_id && earlier.conversation_id === later.conversation_id
    ? "same"
    : "different";
}

export function describeExchange(entry: Entry): ExchangeDescription {
  const projected = projectFacts(entry);
  const { acceptance, terminal, marker } = entry;
  const observed_stages: DeliveryStage[] = [...new Set(projected.delivery_stages)];
  const availability: DeliveryAvailability = !terminal
    ? "pending"
    : observed_stages.length > 0
      ? "observed"
      : "unavailable";
  let unresolved_citation_count = 0;
  for (const c of acceptance.citations) if (c.target_sha256 === null) unresolved_citation_count++;
  let unresolved_claim_count = 0;
  for (const c of terminal?.claims ?? []) if (c.target_sha256 === null) unresolved_claim_count++;
  let rejected_claim_count = 0;
  for (const d of terminal?.diagnostics ?? []) rejected_claim_count += d.rejected_claims?.length ?? 0;

  return {
    exchange_id: projected.exchange_id,
    ledger_id: projected.ledger_id,
    accepted_at: projected.accepted_at,
    exchange_end: projected.exchange_end,
    status: projected.status,
    exchange_index: projected.exchange_index,
    sender_strength: projected.binding.sender.strength,
    binding: projected.binding,
    requested_mode: projected.requested_mode,
    ...(acceptance.continuation.mode === "native_resume" && acceptance.continuation.expected_head &&
      { expected_head: acceptance.continuation.expected_head }),
    ...(acceptance.continuation.mode === "native_resume" && acceptance.continuation.expected_input_step !== undefined &&
      { expected_input_step: acceptance.continuation.expected_input_step }),
    ...(acceptance.continuation.mode === "native_resume" && acceptance.continuation.expected_turn_id &&
      { expected_turn_id: acceptance.continuation.expected_turn_id }),
    ...(terminal?.usage && { usage: { scope: terminal.usage.scope, tokens: { ...terminal.usage.tokens } } }),
    predecessor_session_id:
      acceptance.continuation.mode === "reconstruction" ? acceptance.continuation.predecessor_session_id : null,
    session_relation: projected.session_relation,
    requested_model: projected.requested_model,
    observed_model: projected.observed_model,
    native_session: projected.native
      ? {
          store_id: projected.native.store_id,
          conversation_id: projected.native.conversation_id,
          turn_id: projected.native.turn_id,
          ...(projected.native.steps && { steps: projected.native.steps }),
        }
      : null,
    prompt_sha256: projected.prompt_sha256,
    reply_sha256: projected.reply_sha256,
    report_sha256: projected.report?.sha256 ?? null,
    report: projected.report,
    evidence: projected.evidence,
    tool_coverage: projected.tool_coverage,
    delivery: { availability, observed_stages },
    trace: terminal ? { complete: terminal.trace.complete, omission_count: terminal.trace.omissions.length } : null,
    native_stop_confirmed: projected.native_stop_confirmed,
    recovered: marker ? marker.recovered : null,
    failure_code: projected.failure_code,
    input_count: acceptance.inputs.length,
    record_count: projected.record_count,
    citation_count: acceptance.citations.length,
    unresolved_citation_count,
    claim_count: terminal?.claims.length ?? 0,
    unresolved_claim_count,
    diagnostic_count: terminal?.diagnostics?.length ?? 0,
    rejected_claim_count,
  };
}

export function compareExchanges(earlier: Entry, later: Entry, sequential: boolean): ExchangeComparison {
  const e = describeExchange(earlier);
  const l = describeExchange(later);
  const same_participant = e.binding.receiver.participant_id === l.binding.receiver.participant_id;
  const same_bound_session = same_participant && e.binding.receiver.session_id === l.binding.receiver.session_id;
  const identity: SessionIdentityChange = !same_participant
    ? "different_participant"
    : same_bound_session
      ? "same_bound_session"
      : "different_session_same_participant";

  return {
    earlier_published_before_later_acceptance: sequential,
    earlier_exchange_id: e.exchange_id,
    later_exchange_id: l.exchange_id,
    same_collaboration: e.binding.collaboration_id === l.binding.collaboration_id,
    same_assignment: e.binding.assignment_id === l.binding.assignment_id,
    earlier_status: e.status,
    later_status: l.status,
    earlier_exchange_index: e.exchange_index,
    later_exchange_index: l.exchange_index,
    report_change: compareDigest(e.report_sha256, l.report_sha256),
    reply_change: compareDigest(e.reply_sha256, l.reply_sha256),
    session_change: {
      identity,
      same_participant,
      same_bound_session,
      native_conversation: compareNativeConversation(e, l),
      earlier_requested_mode: e.requested_mode,
      later_requested_mode: l.requested_mode,
      earlier_relation: e.session_relation,
      later_relation: l.session_relation,
    },
    input_change: compareInputs(earlier, later),
    basis_change: {
      within_earlier: compareBasisPair(e.evidence?.before ?? null, e.evidence?.after ?? null),
      within_later: compareBasisPair(l.evidence?.before ?? null, l.evidence?.after ?? null),
      // An overlapping exchange may finish long after the later prompt.
      between_turns: compareBasisPair(sequential ? e.evidence?.after ?? null : null, l.evidence?.before ?? null),
      start_to_start: compareBasisPair(e.evidence?.before ?? null, l.evidence?.before ?? null),
    },
    tool_coverage: {
      earlier: e.tool_coverage,
      later: l.tool_coverage,
    },
  };
}
