import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { AdapterEngine } from "../src/adapters.js";
import { WorkspaceTranscript } from "../src/v3/assembler.ts";
import { reconstruct } from "../src/v3/reconstruction.ts";
import { completion, request } from "./support/assignment-fixture.js";

const engine = await new AdapterEngine().init();
const [header, template] = JSON.parse(readFileSync(new URL("./fixtures/transcript-v3/interleaved.json", import.meta.url)));

// The envelope, acceptance, emission and timing are synthetic. The conversation
// observation and terminal reply must come from the real captured CLI frames.
// These tests neither dispatch a client nor import a resumable history.
for (const [app, profile, file, expected] of [
  ["agy", "agy/1.5.24", "stdout.reduced.jsonl", "PARA_AGY_OK\n"],
  ["codex", "codex/0.147.0", "stdout.jsonl", "PARA_CONFORMANCE_OK"],
]) {
  test(`${profile}: reconstruct a captured answer without inventing a native turn or granting resume`, () => {
    const bytes = readFileSync(new URL(`./fixtures/adapters/${profile}/${file}`, import.meta.url));
    const frames = bytes.toString("utf8").trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
    const id = frames[0].conversation_id ?? frames[0].thread_id;
    assert.ok(id);
    const ref = (frame_index) => ({ kind: "receiver_native", trace_ref: "traces/" + file, frame_index });
    const a = structuredClone(template);
    const { binding, prompt } = request(app, "Synthetic replay envelope").intent;
    a.binding = { ...binding, assignment_id: "capture", application_id: app, profile_id: profile };
    a.prompt = prompt;
    const o = completion(a);
    const events = frames.map((frame, i) => engine.projectEvent(app, frame, {
      exchangeId: a.exchange_id, nativeConversationId: id, conversationKey: "fixture:" + app,
      observedAt: o.exchange_end, rawRef: ref(i),
    }));
    assert.equal(events[0].native_correlation.conversation_id, id);
    assert.ok(events.every(event => !event.native_correlation.turn_id && !event.provenance.model));
    const result = engine.resolveTerminal(app, events.at(-1), events);
    assert.equal(result.outcome, "completed");
    assert.equal(result.reply, expected);
    const index = events.findIndex(event => event.record?.text === result.reply);
    assert.ok(index >= 0);
    o.native = { conversation_id: id, source: ref(0), store_id: null, turn_id: null };
    o.trace = { complete: false, raw: { relative_ref: ref(0).trace_ref, bytes: bytes.length,
      frame_count: frames.length, sha256: createHash("sha256").update(bytes).digest("hex") },
      omissions: [{ code: "CAPTURE_FIXTURE", detail: "Offline capture with synthetic timing and ingress." }] };
    const { sha256, bytes: size } = request(app, result.reply).intent.prompt;
    Object.assign(o.records[0], { source: ref(index), text: result.reply, content_sha256: sha256 });
    Object.assign(o.report, { bytes: size, sha256 });
    const ledger = new WorkspaceTranscript(header);
    ledger.accept(a);
    assert.throws(() => ledger.commit(a.exchange_id, o), { code: "NATIVE_INCOMPLETE" });
    o.session_relation = "unverified";
    ledger.commit(a.exchange_id, o);
    const rows = ledger.rows();
    const view = reconstruct(rows);
    const [entry] = view.query({ op: "list" }).items;
    assert.equal(entry.session_relation, "unverified");
    assert.equal(entry.observed_model, null);
    assert.deepEqual(entry.native_session, { conversation_id: id, store_id: null, turn_id: null });
    assert.equal(view.query({ op: "read", address: { workspace_id: header.workspace_id,
      ledger_id: header.ledger_id, exchange_id: a.exchange_id, selector: "reply" }, sha256 }).text, expected);
    const retry = structuredClone(a);
    retry.exchange_id = "resume";
    retry.retry.key_sha256 = "f".repeat(64);
    retry.operation = "continue";
    retry.continuation = { mode: "native_resume", store_id: "unproven", conversation_id: id };
    assert.throws(() => WorkspaceTranscript.replay(rows).accept(retry), { code: "RESUME_UNKNOWN" });
  });
}
