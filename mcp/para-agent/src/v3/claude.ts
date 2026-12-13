import type { Observation } from "./assembler.ts";
import { isFrame, onlyFrame, parseFrames, packetObservation, type PacketRun, type Frame } from "./packet-frames.ts";
import type { Acceptance } from "./records.ts";
import { check } from "./validation.ts";

export const MODEL = "claude-opus-5-5";
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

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
  run: PacketRun & { expectedSession: string; storeId: string },
): Observation {
  const frames = parseFrames(run.stdout, "CLAUDE");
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

  const usage = result.frame.model_usage_since_last_result;
  const counts = isFrame(usage) ? usage[MODEL] : null;
  return packetObservation(a, run, {
    provider: "CLAUDE", frames: frames.length, init: init.index, result: result.index,
    model: MODEL, text: result.frame.result, relation: sessionRelation(a, session, run),
    native: { store_id: run.storeId, conversation_id: session, turn_id: turnId },
    counts: isFrame(counts) ? {
      input: counts.inputTokens, output: counts.outputTokens, thinking: counts.thinkingTokens,
      cache_read: counts.cacheReadInputTokens, cache_creation: counts.cacheCreationInputTokens,
    } : {},
  });
}
