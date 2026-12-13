import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import type { infer as Infer } from "zod";
import { type McpServer, z } from "./deps.ts";
import { assignmentReadInput, readAssignment } from "./assignment-read.ts";
import { exportWorkspaceTranscript } from "./transcript-export.ts";
import type { Adapter, AttemptReference } from "./v3/protocol.ts";
import { reviewRequest } from "./v3/review.ts";
import { AssignmentService } from "./v3/service.ts";
import { route } from "./v3/snapshot.ts";
import { check } from "./v3/validation.ts";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const operation = z.enum(["submit", "continue"]);
const attempt = z.object({ operation, key: digest, workspace_id: digest }).strict();
const challenge = z.object({
  exchange_id: z.string().min(1).max(256), sha256: digest,
  start: z.number().int().nonnegative(), end: z.number().int().positive(),
}).strict().describe("Required only for continue. Use the whole reply digest and a nonempty half-open UTF-8 byte range.");
const submitInput = z.object({
  attempt,
  question: z.string().min(1).max(65536),
  evidence: z.string().max(65536),
  challenge: challenge.optional(),
}).strict();
export const assignmentReceipt = z.object({
  exchange_id: z.string(), assignment_id: z.string(),
  status: z.enum(["pending", "completed", "failed", "interrupted", "timeout"]),
  native_stop_confirmed: z.boolean().nullable(), failure_code: z.string().optional(),
}).strict();
const readOutput = z.object({
  workspace_id: digest, ledger_id: digest, snapshot_id: digest, next_cursor: z.string().nullable(),
  result: z.union([
    z.object({ offset: z.number(), total: z.number(), next_offset: z.number().nullable(),
      items: z.array(z.unknown()) }).strict(),
    z.object({ offset: z.number(), bytes: z.number(), total_bytes: z.number(), next_offset: z.number().nullable(),
      sha256: digest, text: z.string() }).passthrough(),
    z.object({ earlier_exchange_id: z.string(), later_exchange_id: z.string(),
      same_assignment: z.boolean() }).passthrough(),
  ]),
}).strict();

// Only protocol diagnostics cross the boundary. Filesystem details, provider
// output and request bytes do not belong in an error response.
const messages = new Map<string, string>([
  ["EXPORT_EXISTS", "The destination has been edited. Use the local exporter with a different output path."],
  ["ATTEMPT_UNAVAILABLE", "No matching published receipt. Acceptance is unknown. Keep the same attempt."],
  ["OWNER_BUSY", "Another writer is active. Check status or retry the same attempt and input."],
  ["IDEMPOTENCY_CONFLICT", "The attempt already names different input."],
  ["INVALID_PACKET", "Supply a nonblank question and well-formed Unicode. Each field is limited to 65536 UTF-8 bytes."],
  ["INVALID_CHALLENGE", "Use a challenge only for continue. Select a nonempty UTF-8 range of at most 65536 bytes."],
  ["REPORT_UNAVAILABLE", "Select a published Claude packet report by exchange ID and whole reply digest."],
  ["CLAUDE_VERSION", "The configured Claude CLI does not match the qualified profile."],
  ["UNSUPPORTED_PROFILE", "The host does not support the Claude packet profile."],
  ["NO_PUBLICATION", "There is no published assignment transcript yet."],
  ["SNAPSHOT_BUSY", "The publication is changing. Retry this read."],
  ["INVALID_CURSOR", "Use the returned cursor with the unchanged query."],
  ["CURSOR_MISMATCH", "Repeat the original query with its cursor."],
  ["STALE_SNAPSHOT", "The original publication is unavailable. Restart the query without a cursor."],
  ["RESULT_TOO_LARGE", "This item exceeds the serialized result limit."],
  ["SOURCE_UNAVAILABLE", "No published contribution at this address."],
  ["INVALID_ORDER", "Compare two exchanges in acceptance order."],
  ["INVALID_INDEX", "The selected index is unavailable."],
  ["INVALID_OFFSET", "Select a valid UTF-8 byte boundary."],
  ["DIGEST_MISMATCH", "The supplied digest does not match the published body."],
  ["PUBLISHED_DIGEST_MISMATCH", "The published transcript failed integrity verification."],
]);

async function respond<T extends object>(action: () => T | Promise<T>) {
  try {
    const result = await action();
    const structuredContent: { [K in keyof T]: T[K] } = { ...result };
    return { content: [{ type: "text" as const, text: JSON.stringify(result) }], structuredContent };
  } catch (error) {
    const key = error instanceof Error && "code" in error ? error.code : undefined;
    const code = typeof key === "string" && messages.has(key) ? key : "ASSIGNMENT_ERROR";
    const message = messages.get(code) ?? "Could not verify the assignment operation. Check host configuration and published status.";
    return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ code, message }) }] };
  }
}

/** The trusted launcher grants workspace reads and review dispatch together.
 * The principal identifies that grant, never the sender of an individual turn. */
export function registerAssignments(server: InstanceType<typeof McpServer>, workspace: string, adapter: Adapter) {
  const root = realpathSync.native(workspace);
  const service = new AssignmentService(root, adapter);
  function reference(input: Infer<typeof attempt>): AttemptReference {
    const { workspace_id } = route(root);
    check(input.workspace_id === workspace_id, "ATTEMPT_UNAVAILABLE", "Wrong workspace");
    return { operation: input.operation, credential: { key: input.key, principal: "assignment-workspace-v1/" + workspace_id } };
  }

  server.registerTool("assignment_prepare", {
    description: "Create an attempt before dispatch. Keep the returned attempt for submit and status. Choose submit for a fresh review or continue for a reconstructed challenge. No model call.",
    inputSchema: z.object({ operation }).strict(),
    outputSchema: z.object({ attempt }).strict(),
    annotations: { readOnlyHint: true },
  }, ({ operation }) => respond(() => ({
    attempt: { operation, key: randomBytes(32).toString("hex"), workspace_id: route(root).workspace_id },
  })));

  server.registerTool("assignment_submit", {
    description: "Send question and evidence to the host's tool-free Claude Opus reviewer. Each field allows 65536 UTF-8 bytes. A continuation quotes a report into a fresh session. For an uncertain outcome, check status before retrying identical input.",
    inputSchema: submitInput,
    outputSchema: assignmentReceipt,
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, ({ attempt, question, evidence, challenge }, { signal }) => respond(() => {
    const ref = reference(attempt);
    check(question.trim() && [question, evidence].every(text => text.isWellFormed() && Buffer.byteLength(text) <= 65536),
      "INVALID_PACKET", "Invalid question or evidence");
    check(ref.operation === "continue" ? challenge && challenge.end > challenge.start &&
      challenge.end - challenge.start <= 65536 : !challenge, "INVALID_CHALLENGE", "Invalid challenge");
    const request = reviewRequest(root, { strength: "unknown" }, {
      credential: ref.credential, question, evidence,
      ...(challenge && { challenge: { ...challenge, mode: "reconstruction" } }),
    });
    return service.submit(request, signal);
  }));

  server.registerTool("assignment_status", {
    description: "Recover the current receipt with the saved attempt, optionally waiting up to 30000 ms. A miss means acceptance is unknown. Never dispatches or repairs.",
    inputSchema: z.object({ attempt, wait_ms: z.number().int().min(0).max(30000).optional() }).strict(),
    outputSchema: assignmentReceipt,
    annotations: { readOnlyHint: true },
  }, ({ attempt, wait_ms }, { signal }) => respond(() => {
    const ref = reference(attempt);
    const current = service.recover(ref);
    return wait_ms && current.status === "pending"
      ? service.wait(current.exchange_id, ref.credential, wait_ms, signal) : current;
  }));

  server.registerTool("assignment_read", {
    description: "Read published workspace assignments. Start with query {op:'list'}. Use read for prompt, reply or numbered step, compare in acceptance order. Repeat the same query with next_cursor as cursor for the original snapshot. Omit cursor for current data.",
    inputSchema: assignmentReadInput,
    outputSchema: readOutput,
    annotations: { readOnlyHint: true },
  }, args => respond(() => readAssignment(root, args)));

  server.registerTool("assignment_export", {
    description: "Write a Markdown transcript of all published v3 exchanges or one assignment. Includes a timeline, speaker handles, prompts and final replies. Returns the local .md path and digest.",
    inputSchema: z.object({ assignment_id: z.string().min(1).optional() }).strict(),
    outputSchema: z.object({ path: z.string(), turns: z.number().int(), replies: z.number().int(),
      bytes: z.number().int(), sha256: digest, snapshot_id: digest }).strict(),
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, ({ assignment_id }) => respond(() => exportWorkspaceTranscript(root, assignment_id)));
}
