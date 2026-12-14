import type { Observation } from "./assembler.ts";
import { isFrame, onlyFrame, parseFrames, packetObservation, type PacketRun, type Frame } from "./packet-frames.ts";
import type { Acceptance } from "./records.ts";
import { check } from "./validation.ts";

export const AGY_MODEL = "gemini-4-neon-high";
export const AGY_VERSION = "1.5.30";
export const AGY_PROFILE = `agy/${AGY_VERSION}/${AGY_MODEL}/high/packet-v1`;

const ALLOWED_EVENTS = new Set(["init", "step_update", "result"]);
const NON_TOOL_STEP_TYPES = new Set([
  "user_input",
  "system_message",
  "agent_response",
  "thinking",
  "thought",
  "agent_thought",
  "planner_thought",
  "reasoning",
  "planner_response",
]);
const TOOL_VALUE_KEYS = [
  "tool_call",
  "tool_use",
  "tool_result",
  "tool_name",
  "function_call",
  "functionCall",
  "functionResponse",
] as const;
const TOOL_LIST_KEYS = [
  "tool_calls",
  "tool_uses",
  "tool_results",
  "function_calls",
] as const;

function isToolName(value: unknown): boolean {
  return typeof value === "string" && value.toLowerCase().includes("tool");
}

function hasExplicitToolPayload(value: unknown): boolean {
  if (!isFrame(value)) return false;
  if (isToolName(value.type)) return true;
  if (typeof value.parent_tool_use_id === "string" && value.parent_tool_use_id.length > 0) return true;
  for (const key of TOOL_VALUE_KEYS) {
    const field = value[key];
    if (field !== undefined && field !== null && field !== "" && field !== false) return true;
  }
  for (const key of TOOL_LIST_KEYS) {
    const field = value[key];
    if (Array.isArray(field) && field.length > 0) return true;
  }
  for (const key of ["content", "parts", "items"] as const) {
    const list = value[key];
    if (Array.isArray(list) && list.some(hasExplicitToolPayload)) return true;
  }
  return false;
}

function isToolFrame(frame: Frame): boolean {
  if (isToolName(frame.event) || hasExplicitToolPayload(frame)) return true;
  if (typeof frame.event === "string") {
    const payload = frame[frame.event];
    if (isFrame(payload) && (isToolName(payload.step_type) || hasExplicitToolPayload(payload))) return true;
  }
  return false;
}

function isAllowedFrame(frame: Frame): boolean {
  if (typeof frame.event !== "string" || !ALLOWED_EVENTS.has(frame.event)) return false;
  if (frame.event !== "step_update") return true;
  const payload = frame.step_update;
  return isFrame(payload) && typeof payload.step_type === "string" && NON_TOOL_STEP_TYPES.has(payload.step_type);
}

export const AGY_CONVERSATION = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

/** There is no "most recent" fallback. Address only the writer-approved UUID. */
export function agyArgs(a?: Acceptance): string[] {
  const c = a?.continuation;
  const resume = c?.mode === "native_resume" ? c : undefined;
  check(!resume || (AGY_CONVERSATION.test(resume.conversation_id) && resume.expected_head &&
    resume.expected_input_step && a?.native_lease_generation && a.native_lease_generation === a.writer_generation),
    "RESUME_UNKNOWN", "AGY requires a leased conversation and expected next input");
  return [
    "--model", AGY_MODEL,
    "--effort", "high",
    "--output-format", "stream-json",
    "--sandbox",
    "--disable-slash-commands",
    '--settings={"toolPermission":"strict","agentMode":""}',
    ...(resume ? ["--conversation", resume.conversation_id] : []),
  ];
}

// Deltas may repeat the same step. A gap, type change or second input means the
// stream cannot establish that this was the very next turn of the selected history.
function stepRange(frames: Frame[], conversation: string) {
  let input = -1, index = -1;
  let type: unknown;
  for (let i = 1; i < frames.length - 1; i++) {
    const step = frames[i]?.step_update;
    if (!isFrame(step) || step.conversation_id !== conversation) return;
    const n = step.step_index;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) return;
    if (i === 1) {
      if (step.step_type !== "user_input") return;
      input = n;
    } else if (n === index) {
      if (type !== step.step_type) return;
    } else if (n !== index + 1 || step.step_type === "user_input") return;
    index = n;
    type = step.step_type;
  }
  const finalFrame = frames.length - 2;
  const last = frames[finalFrame]?.step_update;
  if (type === "agent_response" && isFrame(last) && last.state === "DONE") {
    return { input, response: index, input_frame: 1, response_frame: finalFrame };
  }
  return undefined;
}

/**
 * Projects the saved stdout of a closed AGY 1.5.30 run into a v3 observation.
 * Native thoughts, deltas, and private payloads stay in the raw trace only.
 */
export function agyObservation(
  a: Acceptance,
  run: PacketRun,
  storeId?: string,
): Observation {
  const c = a.continuation;
  const resume = c.mode === "native_resume" ? c : undefined;
  check(!resume || (storeId && storeId === resume.store_id && resume.expected_head && resume.expected_input_step),
    "RESUME_UNKNOWN", "AGY resume requires the selected native store and an expected head");

  const frames = parseFrames(run.stdout, "AGY");
  check(!frames.some(isToolFrame), "AGY_TOOL_EVENT", "strict AGY profile emitted a tool event");
  check(frames.every(isAllowedFrame), "AGY_UNSUPPORTED_EVENT", "AGY stdout contains an unrecognized event or step type");

  const init = onlyFrame(frames, (frame) => frame.event === "init", "AGY_INIT_COUNT", "init");
  check(init.index === 0, "AGY_INIT_ORDER", "AGY init must be the first frame");
  const initPayload = init.frame.init;
  check(isFrame(initPayload), "AGY_INIT_INVALID", "AGY init payload must be an object");
  check(initPayload.model === AGY_MODEL, "AGY_MODEL_MISMATCH", "AGY init does not report the expected model");

  const result = onlyFrame(frames, (frame) => frame.event === "result", "AGY_RESULT_COUNT", "result");
  check(
    result.index === frames.length - 1 && init.index < result.index,
    "AGY_RESULT_ORDER",
    "AGY result must be the final frame",
  );
  const resultPayload = result.frame.result;
  check(isFrame(resultPayload), "AGY_RESULT_INVALID", "AGY result payload must be an object");
  check(resultPayload.status === "SUCCESS", "AGY_RESULT_ERROR", "AGY result does not report SUCCESS");

  const conversationId = init.frame.conversation_id ?? initPayload.conversation_id;
  check(
    typeof conversationId === "string" && conversationId.trim().length > 0,
    "AGY_CONVERSATION_MISSING",
    "AGY init has no usable conversation_id",
  );
  const resultConversationId = resultPayload.conversation_id ?? result.frame.conversation_id;
  check(
    resultConversationId === conversationId,
    "AGY_CONVERSATION_MISMATCH",
    "AGY result conversation_id does not match init",
  );
  check(
    frames.every((frame) => {
      if (frame.conversation_id !== undefined && frame.conversation_id !== conversationId) return false;
      const payload = typeof frame.event === "string" ? frame[frame.event] : undefined;
      return !isFrame(payload) || payload.conversation_id === undefined || payload.conversation_id === conversationId;
    }),
    "AGY_CONVERSATION_MISMATCH",
    "AGY frames do not share one conversation_id",
  );

  const steps = stepRange(frames, conversationId);
  const scoped = storeId && a.native_lease_generation && a.native_lease_generation === a.writer_generation;
  const matches = scoped && AGY_CONVERSATION.test(conversationId) && steps &&
    (resume ? conversationId === resume.conversation_id && steps.input === resume.expected_input_step : steps.input === 0);
  const counts = resultPayload.usage;
  const observation = packetObservation(a, run, {
    provider: "AGY", frames: frames.length, init: init.index, result: result.index,
    model: AGY_MODEL, text: resultPayload.response,
    relation: matches ? (c.mode === "native_resume" ? "resume_observed" : c.mode) : "unverified",
    native: { store_id: scoped ? storeId : null, conversation_id: conversationId, turn_id: null,
      ...(scoped && steps && { steps }) },
    counts: isFrame(counts) ? {
      input: counts.input_tokens, output: counts.output_tokens, thinking: counts.thinking_tokens,
      cache_read: counts.cache_read_tokens, total: counts.total_tokens,
    } : {},
  });
  if (storeId && !matches) observation.diagnostics = [{ code: "AGY_CONTINUITY_UNVERIFIED" }];
  return observation;
}
