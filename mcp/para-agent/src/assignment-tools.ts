import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import type { infer as Infer } from "zod";
import { type McpServer, z } from "./deps.ts";
import { assignmentReadInput, readAssignment } from "./assignment-read.ts";
import { exportWorkspaceTranscript } from "./transcript-export.ts";
import type { Adapter, AttemptReference } from "./v3/protocol.ts";
import { peerRequest, reviewRequest } from "./v3/review.ts";
import type { Endpoint } from "./v3/records.ts";
import { AssignmentService } from "./v3/service.ts";
import { route } from "./v3/snapshot.ts";
import { check } from "./v3/validation.ts";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const operation = z.enum(["submit", "continue"]);
const attempt = z.object({ operation, key: digest, workspace_id: digest }).strict();
const challenge = z.object({
  exchange_id: z.string().min(1).max(256), sha256: digest,
  start: z.number().int().nonnegative(), end: z.number().int().positive(),
  relation: z.enum(["challenges", "answers"]).optional(),
  context_from: z.string().min(1).max(256).optional().describe("Also include this reviewer's earlier report from the same assignment."),
}).strict().describe("Use a whole reply digest and nonempty half-open UTF-8 byte range to challenge or answer.");
const submitInput = z.object({
  attempt,
  reviewer: z.enum(["claude", "agy", "codex"]).optional(),
  deadline_ms: z.number().int().positive().max(2_147_483_647).optional()
    .describe("Optional execution limit in milliseconds. Omit for no time limit. Keep unchanged on exact retry."),
  question: z.string().min(1).max(65536).optional(),
  evidence: z.string().max(65536).optional(),
  peer_of: z.string().min(1).max(256).optional().describe("Continue with the other reviewer on this original exchange's exact packet. Omit question, evidence and challenge."),
  resume_from: z.string().min(1).max(256).optional().describe("When enabled, continue this reviewer's session from its latest exchange ID. A quote is optional."),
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
  ["INVALID_CONTEXT", "Choose this reviewer's report in the same assignment of at most 65536 UTF-8 bytes."],
  ["INVALID_CHALLENGE", "Use a challenge only for continue. Select a nonempty UTF-8 range of at most 65536 bytes."],
  ["INVALID_PEER", "For an independent review, supply only a continue attempt, the other reviewer and peer_of with the original exchange ID."],
  ["REPORT_UNAVAILABLE", "Select a published packet report by exchange ID and whole reply digest."],
  ["HEAD_ADVANCED", "The selected session has new work. Read it before choosing a new head."],
  ["UNSUPPORTED_RESUME", "The launcher has not enabled native continuation for this reviewer."],
  ["RESUME_UNKNOWN", "Use a verified exchange from this reviewer in this assignment."],
  ["AGY_VERSION", "The configured AGY CLI does not match the qualified profile."],
  ["CODEX_VERSION", "The configured Codex CLI does not match the qualified profile."],
  ["CLAUDE_VERSION", "The configured Claude CLI does not match the qualified profile."],
  ["UNSUPPORTED_PROFILE", "The host does not support this packet profile."],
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
export function registerAssignments(server: InstanceType<typeof McpServer>, workspace: string, adapter: Adapter,
  options: { agy?: Adapter; codex?: Adapter; sender?: string; resume?: string } = {}) {
  const root = realpathSync.native(workspace);
  const grants = new Set(options.resume?.split(",").map(name => name.trim()));
  const profiles = new Map<string, Adapter>([["claude", adapter]]);
  if (options.agy) profiles.set("agy", options.agy);
  if (options.codex) profiles.set("codex", options.codex);
  const resumable = [...profiles.keys()].filter(name => grants.has(name));
  const sender: Endpoint = options.sender ? { strength: "asserted", participant_id: options.sender } : { strength: "unknown" };
  const service = new AssignmentService(root, application => {
    const target = profiles.get(application);
    check(target, "UNSUPPORTED_PROFILE", "Reviewer is not configured");
    return target;
  });
  function reference(input: Infer<typeof attempt>): AttemptReference {
    const { workspace_id } = route(root);
    check(input.workspace_id === workspace_id, "ATTEMPT_UNAVAILABLE", "Wrong workspace");
    return { operation: input.operation, credential: { key: input.key, principal: "assignment-workspace-v1/" + workspace_id } };
  }

  server.registerTool("assignment_prepare", {
    description: "Create an attempt before dispatch. Keep it for submit and status. Choose submit for a fresh assignment or continue for a peer review or challenge. No model call.",
    inputSchema: z.object({ operation }).strict(),
    outputSchema: z.object({ attempt }).strict(),
    annotations: { readOnlyHint: true },
  }, ({ operation }) => respond(() => ({
    attempt: { operation, key: randomBytes(32).toString("hex"), workspace_id: route(root).workspace_id },
  })));

  server.registerTool("assignment_submit", {
    description: "Send question and evidence (65536 UTF-8 bytes each) to Claude Opus by default. " +
      (options.agy ? "Use reviewer agy for Gemini Neon. " : "") +
      (options.codex ? "Use reviewer codex for an independent Codex CLI Astra thread. " : "") +
      (profiles.size > 1 ? "For an independent review use a continue attempt with peer_of and reviewer, omitting question and evidence. " : "") +
      "To challenge or answer, continue with a reviewer, question, evidence and a challenge range. " +
      (resumable.length ? "For a native follow-up use continue with resume_from, question and evidence. Enabled for " +
        resumable.join(", ") + ". " : "Fresh sessions only. ") +
      "For an uncertain outcome, check status before retrying identical input.",
    inputSchema: submitInput,
    outputSchema: assignmentReceipt,
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, ({ attempt, question, evidence, challenge, reviewer, peer_of, resume_from, deadline_ms }, { signal }) => respond(() => {
    const ref = reference(attempt);
    if (peer_of) {
      check(ref.operation === "continue" && reviewer && question === undefined && evidence === undefined &&
        !challenge && !resume_from, "INVALID_PEER", "Expected only a peer review target");
      return service.submit(peerRequest(root, sender, ref.credential, reviewer, peer_of, deadline_ms), signal);
    }
    check(question && question.trim() && evidence !== undefined &&
      [question, evidence].every(text => text.isWellFormed() && Buffer.byteLength(text) <= 65536),
      "INVALID_PACKET", "Invalid question or evidence");
    check(ref.operation === "continue" ? (challenge ? challenge.end > challenge.start &&
      challenge.end - challenge.start <= 65536 : resume_from) : !challenge && !resume_from,
      "INVALID_CHALLENGE", "Invalid challenge");
    check(!resume_from || resumable.includes(reviewer ?? "claude"),
      "UNSUPPORTED_RESUME", "Native continuation unavailable");
    const request = reviewRequest(root, sender, {
      credential: ref.credential, question, evidence, ...(reviewer && { reviewer }),
      ...(deadline_ms !== undefined && { deadline_ms }),
      ...(resume_from && { resume_from }),
      ...(challenge && { challenge: { exchange_id: challenge.exchange_id, sha256: challenge.sha256,
        start: challenge.start, end: challenge.end, relation: challenge.relation ?? "challenges",
        ...(challenge.context_from && { context_from: challenge.context_from }),
        mode: resume_from ? "native_resume" : "reconstruction",
      } }),
    });
    return service.submit(request, signal);
  }));

  server.registerTool("assignment_status", {
    description: "Recover the receipt using the saved attempt. Waiting up to 30000 ms only limits this poll. While pending, poll again with the same attempt. A miss means acceptance is unknown.",
    inputSchema: z.object({ attempt, wait_ms: z.number().int().min(0).max(30000).optional() }).strict(),
    outputSchema: assignmentReceipt,
    annotations: { readOnlyHint: true },
  }, ({ attempt, wait_ms }, { signal }) => respond(() => {
    const ref = reference(attempt);
    const current = service.recover(ref);
    return wait_ms && current.status === "pending"
      ? service.wait(current.exchange_id, ref.credential, wait_ms, signal) : current;
  }));

  server.registerTool("assignment_cancel", {
    description: "Request a stop on the MCP server running the saved attempt. Only use for an intentional stop. Check assignment_status for the outcome and native_stop_confirmed. Other hosts cannot stop the turn.",
    inputSchema: z.object({ attempt }).strict(),
    outputSchema: z.object({ exchange_id: z.string(), stop_requested: z.boolean() }).strict(),
    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: true },
  }, ({ attempt }) => respond(() => {
    const ref = reference(attempt);
    const current = service.recover(ref);
    const stop_requested = current.status === "pending" && service.cancel(current.exchange_id, ref.credential);
    return { exchange_id: current.exchange_id, stop_requested };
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
