import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareCapability } from "../../src/v3/protocol.ts";

const digest = text => createHash("sha256").update(text).digest("hex");

export function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), "para-v3-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

export function request(name = "B", text = "Check finding 🧪 11.\n") {
  return {
    credential: prepareCapability(),
    intent: {
      operation: "submit", report: "terminal_answer", deadline_ms: null,
      binding: { collaboration_id: "study", sender: { strength: "unknown" },
        receiver: { participant_id: name, session_id: "session-" + name },
        application_id: "fixture", profile_id: "packet", lane_id: "lane-" + name },
      prompt: { text, bytes: Buffer.byteLength(text), sha256: digest(text) },
      continuation: { mode: "fresh" }, citations: [], inputs: [],
    },
  };
}

export function completion(a) {
  const now = new Date().toISOString();
  const text = "Observed " + a.prompt.text;
  const conversation_id = a.binding.receiver.session_id;
  const raw = JSON.stringify({ id: a.exchange_id, conversation_id, text });
  const source = { kind: "receiver_native", trace_ref: "traces/" + a.exchange_id, frame_index: 0 };
  return {
    status: "completed", exchange_end: now, execution_generation: a.exchange_id, native_stop_confirmed: true,
    session_relation: "fresh",
    native: { store_id: "fake", conversation_id, turn_id: a.exchange_id, source },
    evidence: { before: { kind: "unknown" }, after: { kind: "unknown" }, tools: "unavailable" },
    delivery: { events: [{ stage: "adapter_emitted", observed_at: now,
      evidence: { kind: "adapter_receipt", ref: a.exchange_id } }] },
    trace: { complete: true, raw: { relative_ref: source.trace_ref, bytes: Buffer.byteLength(raw),
      sha256: digest(raw), frame_count: 1 }, omissions: [] },
    records: [{ _type: "response", phase: "final", record_id: "reply", observed_at: now,
      text, content_sha256: digest(text), source }],
    report: a.report === "terminal_answer" ? { selector: "reply", sha256: digest(text),
      bytes: Buffer.byteLength(text), media_type: "text/plain" } : null,
    claims: [],
  };
}
