import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WorkspaceTranscript } from "../../src/v3/assembler.ts";
import { reconstruct } from "../../src/v3/reconstruction.ts";

// Read-back experiment only. Use the v2 public route's exact receiver records,
// prompt, delivery and trace evidence inside a synthetic v3 assignment. This
// grants no execution rights and writes no v3 journal or native store identity.
export function checkLiveReconstruction(app, exchange, frames, expected) {
  const [header, a] = JSON.parse(readFileSync(new URL("../fixtures/transcript-v3/interleaved.json", import.meta.url)));
  const [prompt, ...records] = exchange.records;
  const { exchange_start, exchange_end, model, trace, delivery } = exchange;
  const { relative_ref, sha256, bytes } = trace.raw;
  const frame_index = frames.findIndex(f => app === "agy" ? f.event === "init" : f.type === "thread.started");
  assert.ok(frame_index >= 0);
  const observed = frames[frame_index];
  const conversation_id = app === "agy" ? observed.conversation_id : observed.thread_id;
  assert.ok(conversation_id);
  const receiver = exchange.native?.receiver;
  if (receiver?.conversation_id) assert.equal(receiver.conversation_id, conversation_id);
  header.created_at = a.accepted_at = exchange_start;
  a.binding.sender = { strength: "unknown" };
  a.binding.application_id = app;
  a.binding.profile_id = exchange.adapter.profile_id ?? exchange.adapter.id;
  a.prompt = { text: prompt.text, bytes: Buffer.byteLength(prompt.text), sha256: prompt.content_sha256 };
  const last = records.at(-1);
  assert.equal(last.phase, "final");
  const ledger = new WorkspaceTranscript(header);
  ledger.accept(a);
  ledger.commit(a.exchange_id, {
    status: "completed", exchange_end, execution_generation: "live-test", native_stop_confirmed: true,
    session_relation: "unverified",
    native: { conversation_id, store_id: null, turn_id: receiver?.turn_id ?? null,
      source: receiver?.conversation_id ? receiver.source : { kind: "receiver_native", trace_ref: relative_ref, frame_index } },
    ...(model && { model: { id: model.id, source: model.source } }),
    trace: { complete: trace.complete, omissions: trace.omissions,
      raw: { relative_ref, sha256, bytes, frame_count: trace.raw.frame_count ?? frames.length } },
    delivery, evidence: { before: { kind: "unknown" }, after: { kind: "unknown" }, tools: "unavailable" },
    records, claims: [], report: { selector: "reply", media_type: "text/plain",
      sha256: last.content_sha256, bytes: Buffer.byteLength(last.text) },
  });
  const view = reconstruct(JSON.parse(JSON.stringify(ledger.rows())));
  const [summary] = view.query({ op: "list" }).items;
  assert.equal(summary.session_relation, "unverified");
  assert.equal(summary.native_session.conversation_id, conversation_id);
  const answer = view.query({ op: "read", address: { workspace_id: header.workspace_id,
    ledger_id: header.ledger_id, exchange_id: a.exchange_id, selector: "reply" }, sha256: summary.report.sha256 });
  assert.equal(answer.text, expected);
  console.log("PARA_RECONSTRUCTION_EVIDENCE", JSON.stringify({ app, relation: summary.session_relation,
    observed_model: summary.observed_model, has_turn_id: !!summary.native_session.turn_id,
    reply_sha256: answer.sha256, stages: summary.delivery.observed_stages }));
}
