import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { WorkspaceTranscript } from "../src/v3/assembler.ts";
import { assertRow } from "../src/v3/validation.ts";
import { semanticSha256 } from "../src/client-integration/semantic-json.js";
import { assertHeader, sha256Utf8 } from "../src/schema-validation.js";
import { validHeader } from "./support/fixtures.js";

const fixtureRoot = new URL("./fixtures/transcript-v3/", import.meta.url);
const fixture = JSON.parse(readFileSync(new URL("interleaved.json", fixtureRoot)));
const [header, outer, inner, answer, marker, interrupted] = fixture;
const address = (exchange_id, selector) => ({
  workspace_id: header.workspace_id, ledger_id: header.ledger_id, exchange_id, selector,
});
const clone = structuredClone;

function observation(terminal) {
  const { record_type, schema_version, ledger_id, exchange_id, exchange_index, binding, acceptance_sha256, ...rest } = terminal;
  return clone(rest);
}

function nextAttempt(source, id = "X3") {
  const row = clone(source);
  row.exchange_id = id;
  row.retry.key_sha256 = sha256Utf8(id);
  return row;
}

test("v3: nested B→C commits first, A→B stays citable through interruption and replay", () => {
  const writer = new WorkspaceTranscript(header);
  writer.accept(outer);
  assert.equal(writer.summary("X1").status, "pending");
  assert.equal(writer.read(address("X1", "prompt")).text, outer.prompt.text);
  assert.equal(writer.read(address("X1", "reply")), null);

  const challenge = nextAttempt(outer);
  challenge.binding.sender = { strength: "asserted", participant_id: "C" };
  assert.throws(() => writer.accept(challenge), { code: "CONVERSATION_BUSY" });
  writer.accept(inner);
  assert.equal(writer.summary("X2").binding.sender.session_id, outer.binding.receiver.session_id);
  assert.equal(writer.summary("X2").citations[0].excerpt.sha256, sha256Utf8("finding 11"));
  assert.equal(JSON.stringify(writer.summary("X2")).includes("finding 11"), false);
  writer.commit("X2", observation(answer));
  assert.equal(writer.summary("X2").exchange_index, 0);
  assert.equal(writer.summary("X1").exchange_index, null);
  const resumed = WorkspaceTranscript.replay(JSON.parse(JSON.stringify(writer.rows())));
  assert.throws(() => resumed.accept(challenge), { code: "CONVERSATION_BUSY" });
  resumed.commit("X1", observation(interrupted));
  assert.deepEqual(resumed.rows(), fixture);
  const view = WorkspaceTranscript.replay(fixture);
  assert.equal(view.summary("X1").status, "interrupted");
  assert.equal(view.summary("X1").exchange_index, 1);
  assert.equal(view.summary("X1").reply_sha256, null);
  assert.equal(view.read(address("X1", 0)).text, outer.prompt.text);
  assert.equal(view.read(address("X1", "reply")), null);
  assert.equal(view.read(address("X2", "reply")).sha256, answer.report.sha256);
  assert.throws(() => view.accept(challenge), { code: "CONVERSATION_QUARANTINED" });
});

test("v3: the inner report and native observation resolve to the exact synthetic trace", () => {
  const raw = answer.trace.raw;
  const body = readFileSync(new URL(raw.relative_ref, fixtureRoot), "utf8");
  assert.equal(Buffer.byteLength(body), raw.bytes);
  assert.equal(sha256Utf8(body), raw.sha256);
  const frame = JSON.parse(body);
  assert.equal(frame.conversation, answer.native.conversation_id);
  assert.equal(frame.turn, answer.native.turn_id);
  assert.equal(frame.text, WorkspaceTranscript.replay(fixture).read(address("X2", "reply")).text);
});

test("v3: header pins the dialect and closed schemas reject structural drift and raw credentials", () => {
  fixture.forEach(assertRow);
  assert.throws(() => assertHeader(header));
  assertHeader(validHeader());
  for (const bad of [
    validHeader(), { ...header, participants: [] }, { ...inner, schema_version: 2 },
    { ...inner, retry: { ...inner.retry, secret: "not-persistable" } },
    { ...inner, binding: { ...inner.binding, sender: { strength: "unknown", participant_id: "C" } } },
    { ...answer, records: [{ _type: "prompt", text: "injected" }] },
    { ...marker, terminal_sha256: "wrong" },
  ]) assert.throws(() => assertRow(bad), { code: "TRANSCRIPT_V3_SCHEMA_INVALID" });
  assert.throws(() => assertRow({ ...header, workspace_id: "bad\ud800" }), /well-formed Unicode/);
});

test("v3: only exact ingress, prior targets and UTF-8 excerpt bytes can be attested", () => {
  const view = WorkspaceTranscript.replay([header, outer]);
  for (const [change, code] of [
    [a => a.prompt.bytes++, "CONTENT_MISMATCH"],
    [a => a.citations[0].target.workspace_id = "foreign", "CITATION_MISMATCH"],
    [a => a.citations[0].target.selector = "reply", "CITATION_MISMATCH"],
    [a => a.citations[0].target_sha256 = sha256Utf8("stale"), "CITATION_MISMATCH"],
    [a => a.citations[0].target_sha256 = null, "UNRESOLVED_EXCERPT"],
    [a => a.citations[0].excerpt.start++, "EXCERPT_MISMATCH"],
    [a => a.citations[0].excerpt.content.text = "wrong text", "CONTENT_MISMATCH"],
    [a => a.binding.collaboration_id = "another", "ASSIGNMENT_MISMATCH"],
    [a => a.binding.sender.participant_id = "impostor", "SESSION_OWNER_MISMATCH"],
    [a => a.binding.sender.session_id = a.binding.receiver.session_id, "SESSION_OWNER_MISMATCH"],
  ]) {
    const attempt = clone(inner);
    change(attempt);
    assert.throws(() => view.accept(attempt), { code });
  }
  assert.deepEqual(view.rows(), [header, outer]);
  view.accept(inner);
  assert.throws(() => view.accept(nextAttempt(inner, inner.exchange_id)), { code: "DUPLICATE_ACCEPTANCE" });
  assert.throws(() => view.accept({ ...inner, exchange_id: "different" }), { code: "DUPLICATE_ACCEPTANCE" });
});

test("v3: unresolved claims and weak origins remain explicit even when a target arrives later", () => {
  const first = clone(outer);
  first.binding.sender = { strength: "unknown" };
  first.retry.authorization = { kind: "capability", verifier_sha256: sha256Utf8("verifier") };
  first.citations = [{ relation: "cites", target: address("X2", "reply"), target_sha256: null }];
  const view = WorkspaceTranscript.replay([header, first, inner, answer, marker]);
  const summary = view.summary("X1");
  assert.equal(summary.citations[0].unresolved, true);
  assert.deepEqual(summary.binding.sender, { strength: "unknown" });
  assert.equal(JSON.stringify(summary).includes(first.retry.authorization.verifier_sha256), false);
  assert.ok(view.read(address("X2", "reply")));
});

test("v3: direct contributions are bounded, digest-checked and addressed by original step", () => {
  const view = WorkspaceTranscript.replay(fixture);
  const prompt = address("X1", "prompt");
  const page = view.read(prompt, { maxBytes: 4, sha256: outer.prompt.sha256 });
  assert.equal(page.text, "🧪");
  assert.equal(page.bytes, 4);
  const rest = view.read(prompt, { offset: page.next_offset });
  assert.equal(page.text + rest.text, outer.prompt.text);
  assert.equal(rest.next_offset, null);
  assert.equal(rest.sha256, page.sha256);
  assert.equal(view.read(address("X2", 1)).text, view.read(address("X2", "reply")).text);
  assert.equal(view.read(address("X2", 2)), null);
  assert.throws(() => view.read(prompt, { sha256: inner.prompt.sha256 }), { code: "DIGEST_MISMATCH" });
  assert.throws(() => view.read(prompt, { offset: 1 }), { code: "INVALID_OFFSET" });
  assert.throws(() => view.read(prompt, { maxBytes: 3 }), { code: "INVALID_BUDGET" });
  assert.throws(() => view.read({ ...prompt, workspace_id: "other" }), { code: "WORKSPACE_MISMATCH" });
  assert.throws(() => view.read({ ...prompt, ledger_id: "elsewhere" }), { code: "LEDGER_MISMATCH" });
  assert.throws(() => view.read(address("X2", -1)), { code: "INVALID_SELECTOR" });
});

test("v3: cross-row validation rejects tampering, orphans and terminal reordering", () => {
  for (const [change, code] of [
    [rows => rows[3].binding.receiver.session_id = "wrong", "ACCEPTANCE_MISMATCH"],
    [rows => rows[2].retry.intent_sha256 = sha256Utf8("other"), "ACCEPTANCE_MISMATCH"],
    [rows => rows[3].exchange_index = 1, "COMMIT_ORDER"],
    [rows => rows[3].records[0].text = "changed", "EXCHANGE_RESPONSE_DIGEST"],
    [rows => rows[3].native.source.frame_index = 2, "EXCHANGE_SOURCE_COORDINATE_INVALID"],
    [rows => rows[3].delivery.events = [], "EXCHANGE_DELIVERY_INCOMPLETE"],
    [rows => rows[3].report.bytes++, "REPORT_MISMATCH"],
    [rows => rows[4].status = "interrupted", "MARKER_MISMATCH"],
    [rows => rows[4].terminal_sha256 = sha256Utf8("other"), "MARKER_MISMATCH"],
    [rows => rows.splice(4, 1), "MARKER_REQUIRED"],
    [rows => rows.splice(2, 1), "NO_PENDING_EXCHANGE"],
    [rows => rows.push(answer, marker), "NO_PENDING_EXCHANGE"],
  ]) {
    const rows = clone(fixture);
    change(rows);
    assert.throws(() => WorkspaceTranscript.replay(rows), { code });
  }
  assert.throws(() => WorkspaceTranscript.replay(fixture.slice(0, -1)));
});

test("v3: an invalid terminal publishes nothing and cannot free a busy lane", () => {
  const ledger = WorkspaceTranscript.replay([header, outer, inner]);
  const bad = observation(interrupted);
  bad.records = answer.records;
  assert.throws(() => ledger.commit("X1", bad), { code: "EXCHANGE_FAILED_REPLY" });
  assert.throws(() => ledger.accept(nextAttempt(outer)), { code: "CONVERSATION_BUSY" });
  assert.equal(ledger.rows().length, 3);
  const { terminal, marker: evidence } = ledger.commit("X2", observation(answer));
  assert.equal(evidence.terminal_sha256, semanticSha256(terminal));
  assert.equal(terminal.exchange_index, 0);
  assert.throws(() => ledger.commit("X2", observation(answer)), { code: "NO_PENDING_EXCHANGE" });
});

test("v3: native observations, session binding and document revision are separate facts", () => {
  const view = WorkspaceTranscript.replay(fixture);
  const follow = nextAttempt(inner);
  follow.binding.sender = { strength: "asserted", participant_id: "A" };
  follow.continuation = { mode: "native_resume", store_id: "app-demo", conversation_id: "history-C" };
  assert.throws(() => view.accept({ ...follow, binding: { ...follow.binding, profile_id: "wider" } }),
    { code: "LANE_MISMATCH" });
  assert.throws(() => view.accept({ ...follow, continuation: { ...follow.continuation, store_id: "other" } }),
    { code: "RESUME_UNKNOWN" });
  view.accept(follow);
  const revision = observation(answer);
  revision.session_relation = "resume_observed";
  revision.native.conversation_id = "unrelated";
  assert.throws(() => view.commit("X3", revision), { code: "RESUME_MISMATCH" });
  revision.native.conversation_id = "history-C";
  revision.native.turn_id = "turn-3";
  view.commit("X3", revision);
  assert.equal(view.summary("X3").session_relation, "resume_observed");

  const fresh = nextAttempt(follow, "X4");
  fresh.binding.receiver.session_id = "new-C";
  fresh.binding.lane_id = "new-lane-C";
  fresh.continuation = { mode: "reconstruction", predecessor_session_id: "session-C" };
  fresh.citations = [{ relation: "cites", target: address("X2", "reply"), target_sha256: answer.report.sha256 }];
  assert.throws(() => view.accept(fresh), { code: "RECONSTRUCTION_INVALID" });
  fresh.inputs = [{ text: answer.records[0].text, sha256: answer.report.sha256, bytes: answer.report.bytes }];
  view.accept(fresh);
  revision.session_relation = "reconstruction";
  revision.claims = [{ ...fresh.citations[0], relation: "supersedes" }];
  assert.throws(() => view.commit("X4", revision), { code: "NATIVE_ALIAS" });
  revision.native.conversation_id = "new-history";
  revision.native.turn_id = "turn-4";
  view.commit("X4", revision);
  const summary = WorkspaceTranscript.replay(view.rows()).summary("X4");
  assert.equal(summary.binding.sender.strength, "asserted");
  assert.equal(summary.session_relation, "reconstruction");
  assert.equal(summary.claims[0].relation, "supersedes");
  assert.equal(summary.tool_coverage, "unavailable");
});

test("v3: ingress, published records and returned views are isolated from caller mutation", () => {
  const first = clone(outer);
  const writer = new WorkspaceTranscript(header);
  writer.accept(first);
  first.binding.sender.participant_id = "tampered";
  writer.summary("X1").binding.receiver.session_id = "tampered";
  writer.rows()[1].prompt.text = "tampered";
  writer.accept(inner);
  const output = writer.commit("X2", observation(answer));
  output.terminal.binding.receiver.session_id = "tampered";
  writer.summary("X2").citations[0].target.selector = "reply";
  assert.deepEqual(writer.rows(), fixture.slice(0, 5));
});

test("v3: a claimed identity cannot rebind a session and an unverified resume closes the lane", () => {
  const writer = WorkspaceTranscript.replay(fixture);
  const resume = nextAttempt(inner);
  resume.continuation = { mode: "native_resume", store_id: "app-demo", conversation_id: "history-C" };
  resume.binding.sender = { strength: "asserted", participant_id: "A", session_id: "session-B" };
  writer.accept(resume);
  const observed = observation(answer);
  observed.native.conversation_id = "unexpected";
  observed.session_relation = "unverified";
  writer.commit("X3", observed);
  const replay = WorkspaceTranscript.replay(writer.rows());
  const summary = replay.summary("X3");
  assert.equal(summary.binding.sender.strength, "asserted");
  assert.equal(summary.native.conversation_id, "unexpected");
  assert.equal(summary.session_relation, "unverified");
  const next = nextAttempt(resume, "X4");
  next.binding.sender = inner.binding.sender;
  assert.throws(() => replay.accept(next), { code: "CONVERSATION_QUARANTINED" });
});

test("v3: tool steps retain their indices while the reply selector follows the final answer", () => {
  const writer = WorkspaceTranscript.replay([header, outer, inner]);
  const result = observation(answer);
  const { source, observed_at } = result.records[0];
  const tool = { source, observed_at, tool_use_id: "t1", status: "completed" };
  result.records.unshift(
    { ...tool, _type: "tool_call", record_id: "call", tool_name: "lookup", input: { id: 11 } },
    { ...tool, _type: "tool_result", record_id: "result", result: ["no path"] },
  );
  result.evidence.tools = "observed";
  writer.commit("X2", result);
  const view = WorkspaceTranscript.replay(writer.rows());
  assert.equal(view.read(address("X2", "reply")).step, 3);
  assert.equal(view.summary("X2").tool_coverage, "observed");
  assert.deepEqual(view.summary("X2").delivery_stages, ["adapter_emitted", "receiver_observed"]);
  assert.deepEqual(JSON.parse(view.read(address("X2", 1)).text), { id: 11 });
  assert.deepEqual(JSON.parse(view.read(address("X2", 2)).text), ["no path"]);
});
