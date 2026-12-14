import { semanticSha256 } from "../client-integration/semantic-json.js";
import { sha256Utf8 } from "../schema-validation.js";
import { AGY_MODEL, AGY_PROFILE } from "./agy.ts";
import { MODEL } from "./claude.ts";
import { PROFILE } from "./claude-profile.ts";
import { CODEX_MODEL, CODEX_PROFILE } from "./codex.ts";
import type { LedgerReader } from "./assembler.ts";
import type { Credential, Request } from "./protocol.ts";
import type { Citation, Content, Endpoint, Binding } from "./records.ts";
import { readPublished, route } from "./snapshot.ts";
import { check } from "./validation.ts";

interface Challenge {
  mode: "native_resume" | "reconstruction";
  expected_head?: string;
  exchange_id: string;
  sha256: string;
  start: number;
  end: number;
  context_from?: string;
  relation?: "answers" | "challenges";
}

const profiles = {
  claude: { participant: "reviewer", model: MODEL, profile: PROFILE },
  agy: { participant: "gemini", model: AGY_MODEL, profile: AGY_PROFILE },
  codex: { participant: "codex-cli", model: CODEX_MODEL, profile: CODEX_PROFILE },
};
type Reviewer = keyof typeof profiles;

function packetReviewer(binding: Binding) {
  const id = binding.application_id;
  return (id === "claude" || id === "agy" || id === "codex") && profiles[id].profile === binding.profile_id ? id : undefined;
}

export interface Review {
  credential: Credential;
  deadline_ms?: number;
  reviewer?: Reviewer;
  resume_from?: string;
  question: string;
  evidence: string;
  challenge?: Challenge;
}

function targetBinding(reviewer: Reviewer, sender: Endpoint, session: string, collaboration_id = session) {
  return { collaboration_id, sender, receiver: { participant_id: profiles[reviewer].participant, session_id: session },
    application_id: reviewer, profile_id: profiles[reviewer].profile, lane_id: session };
}

const DEFAULT_DEADLINE_MS = 180_000;

/** Each independent reviewer gets the original packet verbatim, without reply bytes. */
export function peerRequest(root: string, sender: Endpoint, credential: Credential, reviewer: Reviewer, peerOf: string,
  deadline_ms = DEFAULT_DEADLINE_MS): Request {
  const { ledger_id, workspace_id } = route(root);
  const source = readPublished(root)?.rows().find(row =>
    row.record_type === "exchange_acceptance" && row.exchange_id === peerOf);
  check(source?.record_type === "exchange_acceptance" && source.operation === "submit" &&
    packetReviewer(source.binding) && source.binding.application_id !== reviewer,
    "INVALID_PEER", "Choose an initial packet from the other reviewer");
  const session = semanticSha256(["packet-session-v1", ledger_id, "continue", credential.key]);
  return { credential, intent: {
    operation: "continue", assignment_id: source.binding.assignment_id,
    binding: targetBinding(reviewer, sender, session, source.binding.collaboration_id),
    requested_model: profiles[reviewer].model, report: "terminal_answer", deadline_ms,
    continuation: { mode: "fresh" }, inputs: source.inputs, prompt: source.prompt,
    citations: [{ relation: "cites", target: { workspace_id, ledger_id, exchange_id: peerOf, selector: "prompt" },
      target_sha256: source.prompt.sha256 }],
  } };
}

function content(text: string): Content {
  return { text, bytes: Buffer.byteLength(text), sha256: sha256Utf8(text) };
}

function resumeTarget(head: ReturnType<LedgerReader["summary"]> | undefined, reviewer: Reviewer,
  sender: Endpoint, expectedHead?: string) {
  check(head && packetReviewer(head.binding) === reviewer && head.status === "completed" &&
    head.native?.store_id && head.session_relation !== "unverified" && head.native_stop_confirmed &&
    (reviewer === "agy" ? expectedHead && head.native.steps : head.native.turn_id &&
      (reviewer === "claude" || expectedHead)),
    "RESUME_UNKNOWN", "Expected a verified native packet conversation");
  const { assignment_id, ...binding } = head.binding;
  const native = head.native;
  return { operation: "continue" as const, assignment_id, binding: { ...binding, sender },
    continuation: { mode: "native_resume" as const, store_id: head.native.store_id, conversation_id: native.conversation_id,
      ...(expectedHead && { expected_head: expectedHead }),
      ...(reviewer === "codex" && native.turn_id && { expected_turn_id: native.turn_id }),
      ...(native.steps && { expected_input_step: native.steps.response + 1 }) } };
}

/**
 * For a trusted workspace host with independent read and execution rights.
 * The host supplies the sender. Callers select a report range, never a native id.
 * Store the exact same rendered bytes for retries, dispatch and later scrutiny.
 */
export function reviewRequest(root: string, sender: Endpoint, review: Review): Request {
  const { credential, question, evidence, challenge, reviewer = "claude" } = review;
  const { ledger_id, workspace_id } = route(root);
  const session = semanticSha256(["packet-session-v1", ledger_id, challenge ? "continue" : "submit", credential.key]);
  const inputs = [content(evidence)];
  const base = { requested_model: profiles[reviewer].model, report: "terminal_answer" as const,
    deadline_ms: review.deadline_ms ?? DEFAULT_DEADLINE_MS, inputs };
  const prompt = question + "\n\nSupplied evidence\n" + evidence;
  if (!challenge) {
    if (review.resume_from) {
      const head = readPublished(root)?.summary(review.resume_from);
      return { credential, intent: { ...base, ...resumeTarget(head, reviewer, sender, review.resume_from),
        citations: [], prompt: content(prompt) } };
    }
    return { credential, intent: {
      ...base, operation: "submit", continuation: { mode: "fresh" }, citations: [], prompt: content(prompt),
      binding: targetBinding(reviewer, sender, session),
    } };
  }

  const { mode, exchange_id, sha256, start, end } = challenge;
  check((mode === "native_resume" || mode === "reconstruction") &&
    Number.isSafeInteger(end) && Number.isSafeInteger(start) && end > start,
    "INVALID_CHALLENGE", "Choose a continuation and a nonempty half-open byte range");
  const ledger = readPublished(root);
  const prior = ledger?.summary(exchange_id);
  check(ledger && prior?.report && prior.report.sha256 === sha256 && packetReviewer(prior.binding),
    "REPORT_UNAVAILABLE", "Expected a matching packet report");
  check(review.reviewer || prior.binding.application_id === reviewer,
    "INVALID_CHALLENGE", "Name the reviewer for a cross-provider challenge");
  const target = { workspace_id, ledger_id, exchange_id, selector: "reply" as const };
  const page = ledger.read(target, { offset: start, maxBytes: Math.max(4, end - start), sha256 });
  check(page && page.bytes >= end - start, "INVALID_CHALLENGE", "Range exceeds the report or splits UTF-8");
  const excerpt = content(Buffer.from(page.text).subarray(0, end - start).toString("utf8"));
  check(Buffer.from(excerpt.text).equals(Buffer.from(page.text).subarray(0, end - start)),
    "INVALID_CHALLENGE", "Range splits UTF-8");
  const relation = challenge.relation ?? "challenges";
  const citation: Citation = { relation, target, target_sha256: sha256,
    excerpt: { start, end, content: excerpt } };
  const { assignment_id, collaboration_id, receiver } = prior.binding;
  const passage = relation === "answers" ? "Passage to answer" : "Challenged report passage";
  const citations = [citation];
  let previous = "", predecessor = reviewer === prior.binding.application_id ? receiver.session_id : undefined;
  if (challenge.context_from) {
    const own = ledger.summary(challenge.context_from);
    check(own?.report && own.binding.assignment_id === assignment_id && packetReviewer(own.binding) === reviewer &&
      own.report.bytes <= 65536, "INVALID_CONTEXT", "Expected a report by this reviewer in the same assignment");
    const ownTarget = { ...target, exchange_id: challenge.context_from };
    const body = ledger.read(ownTarget, { offset: 0, maxBytes: 65536, sha256: own.report.sha256 });
    check(body && body.bytes === own.report.bytes, "INVALID_CONTEXT", "Incomplete context");
    predecessor = own.binding.receiver.session_id;
    previous = "\n\nEarlier report by this reviewer\n" + body.text;
    citations.push({ relation: "cites", target: ownTarget, target_sha256: own.report.sha256,
      excerpt: { start: 0, end: body.bytes, content: content(body.text) } });
  }
  const common = { ...base, operation: "continue" as const, assignment_id, citations,
    prompt: content(prompt + previous + "\n\n" + passage + "\n" + excerpt.text) };
  if (mode === "reconstruction") {
    return { credential, intent: { ...common,
      binding: targetBinding(reviewer, sender, session, collaboration_id),
      continuation: predecessor ? { mode, predecessor_session_id: predecessor } : { mode: "fresh" },
    } };
  }
  // The quoted author and the conversation we resume can be different participants.
  const expected = review.resume_from ?? challenge.expected_head;
  check(!review.resume_from || !challenge.expected_head || challenge.expected_head === review.resume_from,
    "INVALID_CHALLENGE", "Conflicting resume targets");
  const head = expected ? ledger.summary(expected) : prior;
  const resumed = resumeTarget(head, reviewer, sender, expected);
  check(resumed.assignment_id === assignment_id, "RESUME_UNKNOWN", "Quoted report and resume must share an assignment");
  return { credential, intent: { ...common, ...resumed } };
}
