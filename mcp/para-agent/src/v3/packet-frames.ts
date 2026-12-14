import { createHash } from "node:crypto";
import type { Observation } from "./assembler.ts";
import type { Acceptance, Terminal } from "./records.ts";
import { check } from "./validation.ts";

export type Frame = Record<string, unknown>;

type Usage = NonNullable<Terminal["usage"]>;

// Provider categories may overlap. Only retain reported counts, never infer a total.
function tokenUsage(scope: Usage["scope"], source: Usage["source"],
  values: Partial<Record<keyof Usage["tokens"], unknown>>): Pick<Terminal, "usage"> {
  const tokens: Usage["tokens"] = {};
  for (const key of Object.keys(values) as (keyof Usage["tokens"])[]) {
    const n = values[key];
    if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) tokens[key] = n;
  }
  return Object.keys(tokens).length ? { usage: { scope, source, tokens } } : {};
}

export function isFrame(value: unknown): value is Frame {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseFrames(stdout: Buffer, provider: "CLAUDE" | "AGY"): Frame[] {
  let text: string | undefined;
  try {
    // ignoreBOM keeps a BOM in the text, so JSON parsing rejects it instead of hiding it.
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(stdout);
  } catch {
    // Rejected below.
  }
  check(text !== undefined, provider + "_OUTPUT_ENCODING", "Packet stdout is not valid UTF-8");

  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines.map((line, index) => {
    let frame: unknown;
    try {
      frame = JSON.parse(line);
    } catch {
      // Rejected below.
    }
    check(isFrame(frame), provider + "_FRAME_INVALID", `Packet stdout frame ${index} is not a JSON object`);
    return frame;
  });
}

export function onlyFrame(
  frames: Frame[],
  match: (frame: Frame) => boolean,
  code: string,
  name: string,
): { frame: Frame; index: number } {
  const found = frames.flatMap((frame, index) => (match(frame) ? [{ frame, index }] : []));
  const first = found[0];
  check(first !== undefined && found.length === 1, code, `Packet stdout must contain exactly one ${name} frame`);
  return first;
}

export interface PacketRun {
  stdout: Buffer;
  relativeRef: string;
  emittedAt: string;
  endedAt: string;
  executionId: string;
}

interface PacketResult {
  provider: "CLAUDE" | "AGY" | "CODEX";
  frames: number;
  init: number;
  result: number;
  usageFrame?: number;
  text: unknown;
  model: string;
  relation: Observation["session_relation"];
  native: Omit<NonNullable<Observation["native"]>, "source">;
  counts: Partial<Record<keyof Usage["tokens"], unknown>>;
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Only a provider-verified final answer may cross into the shared record. */
export function packetObservation(a: Acceptance, run: PacketRun, packet: PacketResult): Observation {
  const { text, provider } = packet;
  check(typeof text === "string" && text.length > 0, provider + "_RESULT_EMPTY", "Missing reply text");
  check(text.isWellFormed(), provider + "_RESULT_TEXT", "Reply is not well-formed Unicode");
  const reply = Buffer.from(text, "utf8");
  const replySha256 = sha256(reply);
  const source = (frame_index: number) => ({ kind: "receiver_native" as const, trace_ref: run.relativeRef, frame_index });
  const scope = ({ CLAUDE: "claude_model_since_last_result", AGY: "agy_result", CODEX: "codex_turn" } as const)[provider];
  return {
    ...tokenUsage(scope, source(packet.usageFrame ?? packet.result), packet.counts),
    exchange_end: run.endedAt,
    status: "completed",
    execution_generation: run.executionId,
    native_stop_confirmed: true,
    session_relation: packet.relation,
    native: { ...packet.native, source: source(packet.result) },
    model: { id: packet.model, source: source(packet.init) },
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
        frame_count: packet.frames,
      },
      omissions: [],
    },
    records: [{
      _type: "response",
      record_id: `rec-${packet.native.turn_id ?? run.executionId}`,
      // The result frame carries no timestamp. Confirmed close is the earliest time the service can vouch for.
      observed_at: run.endedAt,
      source: source(packet.result),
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
