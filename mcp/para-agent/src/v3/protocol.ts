import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import type { LedgerReader, Observation } from "./assembler.ts";
import type { Acceptance, Binding, Endpoint, Header, Terminal } from "./records.ts";
import { assertSender } from "./qualification.ts";
import { route } from "./snapshot.ts";
import { assertRow, check } from "./validation.ts";

// Internal trusted-host boundary. A principal must come from a verified local
// binding, never from MCP arguments. Unbound callers use a bearer capability.
export type Credential = { key: string } & (
  { secret: string; principal?: never } | { principal: string; secret?: never }
);
export type Intent = Pick<Acceptance, "continuation" | "requested_model" | "prompt" |
  "citations" | "inputs" | "report" | "deadline_ms"> & {
    binding: Omit<Binding, "assignment_id">;
  } & ({ operation: "submit"; assignment_id?: never } | { operation: "continue"; assignment_id: string });
export interface Request { credential: Credential; intent: Intent }
/** Retain before submitting. The launch workspace supplies the remaining scope. */
export interface AttemptReference { operation: Intent["operation"]; credential: Credential }

export function attemptReference(request: Request): AttemptReference {
  return { operation: request.intent.operation, credential: { ...request.credential } };
}
export interface Prepared { lookup: string; retry: Acceptance["retry"]; intent: Intent }
export interface Receipt {
  exchange_id: string;
  assignment_id: string;
  status: "pending" | Terminal["status"];
  failure_code?: string;
  native_stop_confirmed: boolean | null;
}
export interface Adapter {
  ready(intent: Intent): Promise<void>;
  // Only profiles with a fenced, workspace-exclusive native origin may opt in.
  // Synchronous, under the writer, after readiness and before publication.
  reserveNative?(acceptance: Acceptance, ledger: LedgerReader): void;
  run(acceptance: Acceptance, signal: AbortSignal): Promise<Observation>;
}

export function prepareCapability() {
  return { key: randomBytes(32).toString("hex"), secret: randomBytes(32).toString("hex") };
}

function authorize(allowed: unknown): asserts allowed {
  check(allowed, "FORBIDDEN", "Missing or invalid recovery authority");
}

type Proof = Pick<Acceptance["retry"], "key_sha256" | "authorization">;

function proof(workspace: string, operation: Intent["operation"], c: Credential): Proof | null {
  if (!c || typeof c.key !== "string" || !c.key.trim() || !c.key.isWellFormed()) return null;
  const key_sha256 = semanticSha256(["attempt-v1", workspace, operation, c.key]);
  let authorization: Acceptance["retry"]["authorization"];
  if (c.principal !== undefined) {
    if (c.secret !== undefined || typeof c.principal !== "string" ||
      !c.principal.trim() || !c.principal.isWellFormed()) return null;
    authorization = { kind: "host", principal_id: c.principal };
  } else {
    if (!/^[a-f0-9]{64}$/.test(c.key) || typeof c.secret !== "string" ||
      !/^[a-f0-9]{64}$/.test(c.secret) || c.key === c.secret) return null;
    authorization = { kind: "capability",
      verifier_sha256: semanticSha256(["recovery-v1", key_sha256, c.secret]) };
  }
  return { key_sha256, authorization };
}

function matchesProof(prior: Proof, other: Proof | null) {
  if (!other) return false;
  const a = prior.authorization, b = other.authorization;
  return prior.key_sha256 === other.key_sha256 && (a.kind === "host"
    ? b.kind === "host" && a.principal_id === b.principal_id
    : b.kind === "capability" && timingSafeEqual(Buffer.from(a.verifier_sha256), Buffer.from(b.verifier_sha256)));
}

export function checkRetry(prior: Acceptance["retry"], expected: Acceptance["retry"]) {
  authorize(matchesProof(prior, expected));
  check(prior.intent_version === expected.intent_version && prior.intent_sha256 === expected.intent_sha256,
    "IDEMPOTENCY_CONFLICT", "This attempt already names a different intent");
}

export function prepare(root: string, request: Request, verifiedSender?: Endpoint): Prepared {
  const { intent, credential } = request;
  const { workspace_id, ledger_id } = route(root);
  const auth = proof(workspace_id, intent.operation, credential);
  authorize(auth);
  const retry = { ...auth, intent_version: 1 as const, intent_sha256: semanticSha256(intent) };
  const p = { intent: structuredClone(intent), retry, lookup: retry.key_sha256 };
  const i = p.intent;
  check(i.operation === "submit" ? i.assignment_id === undefined : !!i.assignment_id,
    "INVALID_ASSIGNMENT", "Submit creates an assignment, continue requires its ID");
  check(i.deadline_ms === null || i.deadline_ms <= 2_147_483_647, "INVALID_DEADLINE", "Deadline exceeds timer range");
  check(!("assignment_id" in i.binding) && ![
    "record_type", "schema_version", "ledger_id", "exchange_id", "accepted_at",
    "retry", "writer_generation", "native_lease_generation",
  ].some(field => Object.hasOwn(i, field)),
    "INVALID_INTENT", "The service supplies acceptance metadata");
  assertSender(i.binding.sender, auth.authorization.kind === "host" ? verifiedSender : undefined);
  // Validate the wire shape before passing anything to readiness.
  assertRow(makeAcceptance(p, { ledger_id }, "preflight"));
  return p;
}

export function makeAcceptance(p: Prepared, header: Pick<Header, "ledger_id">, generation: string): Acceptance {
  const { assignment_id, binding, ...intent } = p.intent;
  return {
    ...intent, binding: { ...binding, assignment_id: assignment_id ?? randomUUID() },
    record_type: "exchange_acceptance", schema_version: 3, ledger_id: header.ledger_id,
    exchange_id: randomUUID(), accepted_at: new Date().toISOString(), writer_generation: generation,
    retry: p.retry,
  };
}

export function receipt(ledger: LedgerReader, id: string): Receipt {
  const summary = ledger.summary(id);
  authorize(summary);
  return {
    exchange_id: id, assignment_id: summary.binding.assignment_id, status: summary.status,
    native_stop_confirmed: summary.native_stop_confirmed,
    ...(summary.failure_code && { failure_code: summary.failure_code }),
  };
}

export function lookup(ledger: LedgerReader | null, p: Prepared): Receipt | null {
  if (!ledger) return null;
  const id = ledger.findAttempt(p.intent.operation, p.retry.key_sha256);
  if (!id) return null;
  const prior = ledger.authority(id);
  authorize(prior);
  checkRetry(prior.retry, p.retry);
  return receipt(ledger, id);
}

export function inspect(ledger: LedgerReader | null, id: string, credential: Credential): Receipt {
  authorize(ledger);
  const a = ledger.authority(id);
  authorize(a);
  authorize(matchesProof(a.retry, proof(a.workspace_id, a.operation, credential)));
  return receipt(ledger, id);
}

/** Lookup only. A publication miss cannot establish that a submission was refused. */
export function recover(ledger: LedgerReader | null, ref: AttemptReference): Receipt {
  const operation = ref?.operation;
  if (ledger && (operation === "submit" || operation === "continue")) {
    const auth = proof(ledger.workspace_id, operation, ref.credential);
    if (auth) {
      const id = ledger.findAttempt(operation, auth.key_sha256);
      const prior = id && ledger.authority(id);
      if (id && prior && matchesProof(prior.retry, auth)) return receipt(ledger, id);
    }
  }
  throw Object.assign(new Error("No authorized published receipt for this attempt. Acceptance is unknown."), {
    code: "ATTEMPT_UNAVAILABLE",
  });
}

export function failure(a: Acceptance, code: string, status: "failed" | "timeout" | "interrupted" = "failed"): Observation {
  return {
    exchange_end: new Date(Math.max(Date.now(), Date.parse(a.accepted_at))).toISOString(),
    status, failure_code: code, execution_generation: null, native_stop_confirmed: false,
    session_relation: "unverified", records: [], claims: [], report: null,
    trace: { complete: false, omissions: [{ code: "TRACE_UNAVAILABLE", detail: "Native completion was not confirmed." }] },
    delivery: { events: [] }, evidence: { before: { kind: "unknown" }, after: { kind: "unknown" }, tools: "unavailable" },
  };
}
