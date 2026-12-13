import { semanticSha256 } from "../client-integration/semantic-json.js";
import { sha256Utf8 } from "../schema-validation.js";
import { MODEL } from "./claude.ts";
import { PROFILE } from "./claude-profile.ts";
import type { Credential, Request } from "./protocol.ts";
import type { Citation, Content, Endpoint } from "./records.ts";
import { readPublished, route } from "./snapshot.ts";
import { check } from "./validation.ts";

interface Challenge {
  mode: "native_resume" | "reconstruction";
  exchange_id: string;
  sha256: string;
  start: number;
  end: number;
}

export interface Review {
  credential: Credential;
  question: string;
  evidence: string;
  challenge?: Challenge;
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
  const { credential, question, evidence, challenge } = review;
  const { ledger_id, workspace_id } = route(root);
  const session = semanticSha256(["packet-session-v1", ledger_id, challenge ? "continue" : "submit", credential.key]);
  const inputs = [content(evidence)];
  const base = { requested_model: MODEL, report: "terminal_answer" as const, deadline_ms: 180_000, inputs };
  const prompt = question + "\n\nSupplied evidence\n" + evidence;
  if (!challenge) {
    return { credential, intent: {
      ...base, operation: "submit", continuation: { mode: "fresh" }, citations: [], prompt: content(prompt),
      binding: { collaboration_id: session, sender, receiver: { participant_id: "reviewer", session_id: session },
        application_id: "claude", profile_id: PROFILE, lane_id: session },
    } };
  }

  const { mode, exchange_id, sha256, start, end } = challenge;
  check((mode === "native_resume" || mode === "reconstruction") &&
    Number.isSafeInteger(end) && Number.isSafeInteger(start) && end > start,
    "INVALID_CHALLENGE", "Choose a continuation and a nonempty half-open byte range");
  const ledger = readPublished(root);
  const prior = ledger?.summary(exchange_id);
  check(ledger && prior?.report && prior.report.sha256 === sha256 && prior.binding.profile_id === PROFILE &&
    prior.binding.application_id === "claude", "REPORT_UNAVAILABLE", "Expected a matching Claude packet report");
  const target = { workspace_id, ledger_id, exchange_id, selector: "reply" as const };
  const page = ledger.read(target, { offset: start, maxBytes: Math.max(4, end - start), sha256 });
  check(page && page.bytes >= end - start, "INVALID_CHALLENGE", "Range exceeds the report or splits UTF-8");
  const excerpt = content(Buffer.from(page.text).subarray(0, end - start).toString("utf8"));
  check(Buffer.from(excerpt.text).equals(Buffer.from(page.text).subarray(0, end - start)),
    "INVALID_CHALLENGE", "Range splits UTF-8");
  const citation: Citation = { relation: "challenges", target, target_sha256: sha256,
    excerpt: { start, end, content: excerpt } };
  const { assignment_id, ...binding } = prior.binding;
  const fresh = mode === "reconstruction";
  check(fresh || (prior.native?.store_id && prior.native.turn_id &&
    prior.session_relation !== "unverified" && prior.native_stop_confirmed),
    "RESUME_UNKNOWN", "Report lacks a verified native session");
  return { credential, intent: {
    ...base, operation: "continue", assignment_id, citations: [citation],
    prompt: content(prompt + "\n\nChallenged report passage\n" + excerpt.text),
    binding: { ...binding, sender, ...(fresh && {
      receiver: { ...binding.receiver, session_id: session }, lane_id: session,
    }) },
    continuation: fresh
      ? { mode, predecessor_session_id: binding.receiver.session_id }
      : { mode, store_id: prior.native!.store_id!, conversation_id: prior.native!.conversation_id },
  } };
}
