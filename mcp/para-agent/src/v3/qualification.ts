import { PersistedValidationError } from "../schema-validation.js";
import type { Observation } from "./assembler.ts";
import type { Acceptance, Endpoint, Entry } from "./records.ts";
import { check } from "./validation.ts";

const CITATION_ERROR_CODES = new Set([
  "CITATION_MISMATCH",
  "EXCERPT_MISMATCH",
  "UNRESOLVED_EXCERPT",
  "CONTENT_MISMATCH",
]);

const SESSION_ERROR_CODES = new Set([
  "NATIVE_INCOMPLETE",
  "NATIVE_ALIAS",
  "RESUME_MISMATCH",
  "SESSION_RELATION_INVALID",
]);

// Called after assertCitations and assertAcceptance verify the target, excerpt
// bytes and input digests. Only the relationship to the predecessor is left.
export function assertLineage(row: Acceptance, entries: ReadonlyMap<string, Entry>): void {
  const mode = row.continuation;
  if (mode.mode !== "reconstruction") return;
  const valid = row.citations.some(({ target, target_sha256, excerpt }) => {
    if (!target_sha256 || target.selector === "prompt" || target.selector === 0) return false;
    const prior = entries.get(target.exchange_id)?.acceptance.binding.receiver;
    return prior?.session_id === mode.predecessor_session_id &&
      prior.participant_id === row.binding.receiver.participant_id &&
      (excerpt !== undefined || row.inputs.some(input => input.bytes > 0 && input.sha256 === target_sha256));
  });
  check(valid, "RECONSTRUCTION_INVALID",
    "Reconstruction requires verified receiver bytes from the same participant and predecessor session");
}

export function assertSender(sender: Endpoint, verified?: Endpoint): void {
  if (sender.strength !== "host_bound") return;
  check(
    verified !== undefined &&
      verified.strength === "host_bound" &&
      verified.participant_id === sender.participant_id &&
      verified.session_id === sender.session_id,
    "FORBIDDEN",
    "Host-bound sender must exactly match an independently verified host-bound endpoint",
  );
}

export function qualifyObservation(o: Observation, error: unknown): Observation | null {
  if (!(error instanceof PersistedValidationError)) return null;
  const code = error.code;
  if (typeof code !== "string") return null;

  if (CITATION_ERROR_CODES.has(code)) {
    if (o.claims.length === 0) return null;
    const next = structuredClone(o);
    const rejected_claims = next.claims;
    next.claims = [];
    next.diagnostics = [...(next.diagnostics ?? []), { code, rejected_claims }];
    return next;
  }

  if (SESSION_ERROR_CODES.has(code)) {
    if (o.session_relation === "unverified") return null;
    const next = structuredClone(o);
    next.session_relation = "unverified";
    next.diagnostics = [...(next.diagnostics ?? []), { code }];
    return next;
  }

  return null;
}
