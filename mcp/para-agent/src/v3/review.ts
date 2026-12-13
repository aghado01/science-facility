import { semanticSha256 } from "../client-integration/semantic-json.js";
import { sha256Utf8 } from "../schema-validation.js";
import { AGY_MODEL, AGY_PROFILE } from "./agy.ts";
import { MODEL } from "./claude.ts";
import { PROFILE } from "./claude-profile.ts";
import type { Credential, Request } from "./protocol.ts";
import type { Citation, Content, Endpoint, Binding } from "./records.ts";
import { readPublished, route } from "./snapshot.ts";
import { check } from "./validation.ts";

interface Challenge {
  mode: "native_resume" | "reconstruction";
  exchange_id: string;
  sha256: string;
  start: number;
  end: number;
  expected_head?: string;
  context_from?: string;
  relation?: "answers" | "challenges";
}

const profiles = {
  claude: { participant: "reviewer", model: MODEL, profile: PROFILE },
  agy: { participant: "gemini", model: AGY_MODEL, profile: AGY_PROFILE },
};
type Reviewer = keyof typeof profiles;

function packetReviewer(binding: Binding) {
  const id = binding.application_id;
  return (id === "claude" || id === "agy") && profiles[id].profile === binding.profile_id ? id : undefined;
}

export interface Review {
  credential: Credential;
  reviewer?: Reviewer;
  question: string;
  evidence: string;
  challenge?: Challenge;
}

function targetBinding(reviewer: Reviewer, sender: Endpoint, session: string, collaboration_id = session) {
  return { collaboration_id, sender, receiver: { participant_id: profiles[reviewer].participant, session_id: session },
    application_id: reviewer, profile_id: profiles[reviewer].profile, lane_id: session };
}

/** The second reviewer gets the first packet verbatim. No reply bytes enter the packet. */
export function peerRequest(root: string, sender: Endpoint, credential: Credential, reviewer: Reviewer, peerOf: string): Request {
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
    requested_model: profiles[reviewer].model, report: "terminal_answer", deadline_ms: 180_000,
    continuation: { mode: "fresh" }, inputs: source.inputs, prompt: source.prompt,
    citations: [{ relation: "cites", target: { workspace_id, ledger_id, exchange_id: peerOf, selector: "prompt" },
      target_sha256: source.prompt.sha256 }],
  } };
}

function content(text: string): Content {
  return { text, bytes: Buffer.byteLength(text), sha256: sha256Utf8(text) };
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
  const base = { requested_model: profiles[reviewer].model, report: "terminal_answer" as const, deadline_ms: 180_000, inputs };
  const prompt = question + "\n\nSupplied evidence\n" + evidence;
  if (!challenge) {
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
  const head = challenge.expected_head ? ledger.summary(challenge.expected_head) : prior;
  check(reviewer === "claude" && head && packetReviewer(head.binding) === reviewer &&
    head.binding.assignment_id === assignment_id && head.native?.store_id && head.native.turn_id &&
    head.session_relation !== "unverified" && head.native_stop_confirmed,
    "RESUME_UNKNOWN", "Expected a verified Claude conversation in this assignment");
  const { assignment_id: _, ...binding } = head.binding;
  return { credential, intent: {
    ...common, binding: { ...binding, sender },
    continuation: { mode, store_id: head.native.store_id, conversation_id: head.native.conversation_id,
      ...(challenge.expected_head && { expected_head: challenge.expected_head }) },
  } };
}
