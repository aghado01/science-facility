import { createHash } from "node:crypto";
import type { Observation } from "./assembler.ts";
import type { Acceptance } from "./records.ts";
import { check } from "./validation.ts";

export const MODEL = "claude-opus-5-5";
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type Frame = Record<string, unknown>;

function isFrame(value: unknown): value is Frame {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Fixed tool-free profile. The prompt travels on stdin, never in argv. */
export function claudeArgs(a: Acceptance, expectedSession: string): string[] {
  // Also stops an option-like value from being read as another flag.
  check(UUID.test(expectedSession), "CLAUDE_SESSION_ID_INVALID", "expected Claude session must be a UUID");
  return [
    "--print",
    "--model", MODEL,
    "--effort", "xhigh",
    "--output-format", "stream-json",
    "--verbose",
    "--permission-mode", "plan",
    "--tools=",
    "--safe-mode",
    a.continuation.mode === "native_resume" ? "--resume" : "--session-id", expectedSession,
  ];
}

function parseFrames(stdout: Buffer): Frame[] {
  let text: string | undefined;
  try {
    // ignoreBOM keeps a BOM in the text, so JSON parsing rejects it instead of hiding it.
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(stdout);
  } catch {
    // Rejected below.
  }
  check(text !== undefined, "CLAUDE_OUTPUT_ENCODING", "Claude stdout is not valid UTF-8");

  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines.map((line, index) => {
    let frame: unknown;
    try {
      frame = JSON.parse(line);
    } catch {
      // Rejected below.
    }
    check(isFrame(frame), "CLAUDE_FRAME_INVALID", `Claude stdout frame ${index} is not a JSON object`);
    return frame;
  });
}

function onlyFrame(
  frames: Frame[],
  match: (frame: Frame) => boolean,
  code: string,
  name: string,
): { frame: Frame; index: number } {
  const found = frames.flatMap((frame, index) => (match(frame) ? [{ frame, index }] : []));
  const first = found[0];
  check(first !== undefined && found.length === 1, code, `Claude stdout must contain exactly one ${name} frame`);
  return first;
}

/** Covers client and server tool calls, their results, and frames produced inside a tool call. */
function isToolEvent(frame: Frame): boolean {
  const namesTool = (value: unknown): boolean =>
    isFrame(value) && typeof value.type === "string" && value.type.includes("tool");
  const content = isFrame(frame.message) ? frame.message.content : undefined;
  return namesTool(frame)
    || typeof frame.parent_tool_use_id === "string"
    || (Array.isArray(content) && content.some(namesTool))
    || (isFrame(frame.event) && namesTool(frame.event.content_block));
}

function sessionRelation(
  a: Acceptance,
  session: string,
  run: { expectedSession: string; storeId: string },
): Observation["session_relation"] {
  if (session !== run.expectedSession) return "unverified";
  const { continuation } = a;
  if (continuation.mode !== "native_resume") return continuation.mode;
  return continuation.conversation_id === session && continuation.store_id === run.storeId
    ? "resume_observed"
    : "unverified";
}

/**
 * Projects the saved stdout of a run that exited 0 and is confirmed closed.
 * Thinking stays in the raw trace and is never copied into normalized records.
 */
export function claudeObservation(
  a: Acceptance,
  run: {
    stdout: Buffer;
    relativeRef: string;
    expectedSession: string;
    storeId: string;
    emittedAt: string;
    endedAt: string;
    executionId: string;
  },
): Observation {
  const frames = parseFrames(run.stdout);
  check(!frames.some(isToolEvent), "CLAUDE_TOOL_EVENT", "tool-free Claude profile emitted a tool event");

  const init = onlyFrame(
    frames,
    (frame) => frame.type === "system" && frame.subtype === "init",
    "CLAUDE_INIT_COUNT",
    "init",
  );
  check(init.frame.model === MODEL, "CLAUDE_MODEL_MISMATCH", "Claude init does not report the expected model");
  const tools = init.frame.tools;
  check(Array.isArray(tools) && tools.length === 0, "CLAUDE_TOOLS_ENABLED", "Claude init does not report an empty tool list");

  const result = onlyFrame(frames, (frame) => frame.type === "result", "CLAUDE_RESULT_COUNT", "result");
  check(
    init.index < result.index
      && !frames.slice(result.index + 1).some((frame) => frame.type === "assistant" || frame.type === "user"),
    "CLAUDE_RESULT_ORDER",
    "Claude result must follow init and end the conversation",
  );
  check(
    result.frame.subtype === "success" && result.frame.is_error === false,
    "CLAUDE_RESULT_ERROR",
    "Claude result does not report success",
  );

  const session = init.frame.session_id;
  check(typeof session === "string" && UUID.test(session), "CLAUDE_SESSION_MISSING", "Claude init has no usable session_id");
  check(
    result.frame.session_id === session
      && frames.every((frame) => typeof frame.session_id !== "string" || frame.session_id === session),
    "CLAUDE_SESSION_MISMATCH",
    "Claude frames do not share one session_id",
  );

  const turnId = result.frame.uuid;
  check(typeof turnId === "string" && UUID.test(turnId), "CLAUDE_TURN_ID_INVALID", "Claude result uuid is not a UUID");

  const text = result.frame.result;
  check(typeof text === "string" && text.length > 0, "CLAUDE_RESULT_EMPTY", "Claude result has no reply text");
  const reply = Buffer.from(text, "utf8");
  // JSON escapes can smuggle in lone surrogates, which have no exact UTF-8 digest.
  check(reply.toString("utf8") === text, "CLAUDE_RESULT_TEXT", "Claude reply is not well-formed Unicode");
  const replySha256 = sha256(reply);

  const source = (frame_index: number) => ({
    kind: "receiver_native" as const,
    trace_ref: run.relativeRef,
    frame_index,
  });

  return {
    exchange_end: run.endedAt,
    status: "completed",
    execution_generation: run.executionId,
    native_stop_confirmed: true,
    session_relation: sessionRelation(a, session, run),
    native: {
      store_id: run.storeId,
      conversation_id: session,
      turn_id: turnId,
      source: source(result.index),
    },
    model: { id: MODEL, source: source(init.index) },
    evidence: { before: { kind: "unknown" }, after: { kind: "unknown" }, tools: "unavailable" },
    delivery: {
      events: [{
        stage: "adapter_emitted",
        observed_at: run.emittedAt,
        evidence: { kind: "adapter_receipt", ref: a.prompt.sha256 },
      }],
    },
    trace: {
      complete: true,
      raw: {
        relative_ref: run.relativeRef,
        bytes: run.stdout.length,
        sha256: sha256(run.stdout),
        frame_count: frames.length,
      },
      omissions: [],
    },
    records: [{
      _type: "response",
      record_id: `rec-${turnId}`,
      // The result frame carries no timestamp. Confirmed close is the earliest time the service can vouch for.
      observed_at: run.endedAt,
      source: source(result.index),
      phase: "final",
      text,
      content_sha256: replySha256,
    }],
    report: a.report === "terminal_answer"
      ? { selector: "reply", sha256: replySha256, bytes: reply.length, media_type: "text/markdown" }
      : null,
    claims: [],
  };
}
