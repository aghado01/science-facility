import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { WorkspaceTranscript } from "../src/v3/assembler.ts";
import { openInvestigation, reconstruct } from "../src/v3/reconstruction.ts";
import { makeAcceptance, prepare } from "../src/v3/protocol.ts";
import { route } from "../src/v3/snapshot.ts";
import { WorkspaceWriter } from "../src/v3/store.ts";
import { completion, request, workspace } from "./support/assignment-fixture.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/transcript-v3/interleaved.json", import.meta.url)));
const [header, outer, inner] = fixture;
const address = (exchange_id, selector, h = header) => ({
  workspace_id: h.workspace_id, ledger_id: h.ledger_id, exchange_id, selector,
});
const body = text => request("test", text).intent.prompt;
const list = { op: "list" };
const references = { op: "references", exchange_id: "X2" };
const compare = { op: "compare", earlier: "X1", later: "X2" };

test("row order preserves pending, unresolved and later-available citations without a retry index", t => {
  const ledger = new WorkspaceTranscript(header);
  ledger.accept(outer);
  const follow = structuredClone(inner);
  for (const target of [address("X1", "reply"), address("X2", 0), address("missing", 1),
    { ...address("X1", "prompt"), workspace_id: "elsewhere" }]) {
    follow.citations.push({ relation: "cites", target, target_sha256: null });
  }
  ledger.accept(follow);
  const pending = reconstruct(ledger.rows());
  const [prompt, reply, self, missing, foreign] = pending.query(references).items;
  assert.deepEqual(prompt.at_publication, { resolution: "verified", exchange: "pending" });
  assert.equal(prompt.now.state, "available");
  assert.equal(prompt.now.role, "sender");
  assert.equal(prompt.now.exchange_status, "pending");
  assert.equal(reply.now.state, "pending");
  assert.equal(self.at_publication.exchange, "absent");
  assert.equal(self.now.state, "available");
  assert.equal(missing.now.state, "absent");
  assert.equal(foreign.now.state, "inaccessible");
  assert.equal(pending.query(list).items[0].delivery.availability, "pending");
  const answer = completion(outer);
  ledger.commit("X1", answer);
  const revision = completion(follow);
  revision.claims = [
    { relation: "supersedes", target: address("X1", 1), target_sha256: answer.report.sha256 },
    { relation: "answers", target: address("X2", "prompt"), target_sha256: follow.prompt.sha256 },
  ];
  ledger.commit("X2", revision);
  const exported = JSON.parse(JSON.stringify(ledger.rows()));
  for (const name of ["findAttempt", "authority", "read", "summary"])
    t.mock.method(WorkspaceTranscript.prototype, name, () => assert.fail("consulted writer " + name));
  const view = reconstruct(exported);
  const edges = view.query(references).items;
  assert.deepEqual(edges[1].at_publication, { resolution: "unresolved", exchange: "pending" });
  assert.equal(edges[1].target_sha256, null);
  assert.equal(edges[1].now.sha256, answer.report.sha256);
  assert.equal(edges[1].now.digest_match, undefined);
  assert.equal(edges[5].phase, "terminal");
  assert.equal(edges[5].index, 0);
  assert.equal(edges[5].at_publication.exchange, "terminal");
  assert.equal(edges[5].now.digest_match, true);
  assert.equal(edges[5].now.role, "receiver");
  assert.equal(edges[6].at_publication.exchange, "pending");
  assert.equal(pending.query(references).items[1].now.state, "pending");
  assert.throws(() => view.query({ ...references, offset: 1, snapshot_id: pending.snapshot_id }),
    { code: "STALE_SNAPSHOT" });
  assert.equal(view.query({ ...references, limit: 1 }).next_offset, 1);
  assert.deepEqual(view.query({ ...references, offset: 5, snapshot_id: view.snapshot_id }).items, edges.slice(5));
});

test("a granted quotation is readable without granting the source or disclosing recovery material", () => {
  const allow = ["X2"];
  const view = reconstruct(fixture, allow);
  allow.push("X1");
  const { items } = view.query(list);
  assert.equal(items.length, 1);
  assert.equal(items[0].sender_strength, "host_bound");
  assert.equal(items[0].exchange_id, "X2");
  const edge = view.query(references).items[0];
  assert.deepEqual(edge.now, { state: "inaccessible" });
  assert.equal(edge.at_publication.exchange, "inaccessible");
  assert.equal(edge.at_publication.resolution, "verified");
  const summary = JSON.stringify([items, edge]);
  for (const key of ["retry", "authorization", "key_sha256", "verifier_sha256", "source", "text"])
    assert.ok(!summary.includes('"' + key + '"'));
  assert.ok(!summary.includes(outer.prompt.text));
  assert.equal(view.query({ op: "quote", exchange_id: "X2", phase: "acceptance", index: 0 }).text, "finding 11");
  for (const op of [compare, { op: "inputs", exchange_id: "X1" }, { op: "references", exchange_id: "X1" },
    { op: "read", address: edge.target }, { op: "read", address: address("absent", "reply") }]) {
    assert.throws(() => view.query(op), { code: "SOURCE_UNAVAILABLE" });
  }
  edge.target.exchange_id = "corrupt";
  items[0].binding.sender.participant_id = "corrupt";
  assert.equal(view.query(references).items[0].target.exchange_id, "X1");
  assert.equal(view.query(list).items[0].binding.sender.participant_id, "B");
  assert.equal(reconstruct(fixture, []).query(list).total, 0);
});

test("unavailable delivery and absent replies remain unknown even after an inner report commits", () => {
  const v = reconstruct(fixture);
  const [x1, x2] = v.query(list).items;
  assert.equal(x1.exchange_index, 1);
  assert.equal(x2.exchange_index, 0);
  assert.equal(x1.status, "interrupted");
  assert.equal(x2.delivery.availability, "observed");
  assert.equal(x1.reply_sha256, null);
  assert.equal(v.query(compare).reply_change, "unknown");
  assert.equal(v.query(compare).report_change, "unknown");
  assert.equal(v.query(compare).earlier_published_before_later_acceptance, false);
  assert.equal(v.query(compare).basis_change.between_turns.status, "unavailable");
  const ledger = new WorkspaceTranscript(header);
  ledger.accept(outer);
  const { record_type, schema_version, ledger_id, exchange_id, exchange_index, binding,
    acceptance_sha256, ...interrupted } = fixture[5];
  ledger.commit("X1", { ...interrupted, delivery: { events: [] } }, { recovered: true });
  const recoveredView = reconstruct(ledger.rows());
  const [recovered] = recoveredView.query(list).items;
  assert.equal(recovered.delivery.availability, "unavailable");
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.session_relation, "unverified");
  const gap = recoveredView.query({ op: "omissions", exchange_id: "X1" }).items[0];
  assert.equal(gap.code, "TRACE_UNAVAILABLE");
  assert.equal(recoveredView.query({ op: "omission", exchange_id: "X1", index: 0, sha256: gap.sha256 }).text,
    interrupted.trace.omissions[0].detail);
});

function twoPass() {
  const ledger = new WorkspaceTranscript(header);
  ledger.accept(outer);
  const first = completion(outer);
  const before = { kind: "observed", revision: "r1", changes_sha256: "1".repeat(64) };
  first.evidence = { before, after: before, tools: "unavailable" };
  ledger.commit("X1", first);
  const follow = structuredClone(inner);
  follow.binding.sender = { strength: "asserted", participant_id: "C" };
  follow.binding.receiver.participant_id = outer.binding.receiver.participant_id;
  follow.continuation = { mode: "reconstruction", predecessor_session_id: outer.binding.receiver.session_id };
  const passage = body("Observed");
  follow.citations = [{ relation: "challenges", target: address("X1", "reply"),
    target_sha256: first.report.sha256, excerpt: { start: 0, end: 8, content: passage } }];
  follow.inputs = [body("r2 🧪 graph"), body("count=4")];
  follow.prompt = body("Challenge: Observed\nr2 🧪 graph\ncount=4");
  ledger.accept(follow);
  const second = completion(follow);
  second.session_relation = "reconstruction";
  second.evidence = { before: { ...before, revision: "r2", kind: "asserted" },
    after: { ...before, revision: "r2", changes_sha256: "2".repeat(64) }, tools: "unavailable" };
  const rejected = structuredClone(follow.citations);
  rejected[0].excerpt.end--;
  rejected[0].excerpt.content.sha256 = "0".repeat(64);
  second.diagnostics = [{ code: "CONTENT_MISMATCH", rejected_claims: rejected }];
  ledger.commit("X2", second);
  return ledger.rows();
}

test("one independent view separates report revision, supplied evidence, basis drift and session identity", () => {
  const rows = twoPass();
  const view = reconstruct(rows);
  const changes = view.query(compare);
  assert.equal(changes.earlier_published_before_later_acceptance, true);
  assert.equal(changes.report_change, "different");
  assert.equal(changes.reply_change, "different");
  assert.equal(changes.input_change.status, "different");
  assert.equal(changes.session_change.identity, "different_session_same_participant");
  assert.equal(changes.session_change.later_relation, "reconstruction");
  assert.equal(changes.basis_change.within_earlier.status, "same");
  assert.equal(changes.basis_change.within_later.working_changes_differ, true);
  assert.equal(changes.basis_change.between_turns.revision_changed, true);
  assert.equal(changes.basis_change.between_turns.authority, "mixed");
  const cards = view.query({ ...list, assignment_id: "review" }).items;
  assert.equal(cards[1].sender_strength, "asserted");
  assert.equal(cards[1].predecessor_session_id, "session-B");
  assert.equal(view.query(references).total, 1);
  assert.deepEqual(view.query({ op: "diagnostics", exchange_id: "X2" }).items,
    [{ code: "CONTENT_MISMATCH", rejected_count: 1 }]);
  const [bad] = view.query({ op: "rejected", exchange_id: "X2", diagnostic: 0 }).items;
  assert.equal(bad.status, "rejected");
  assert.equal(bad.excerpt.end, 7);
  assert.notEqual(bad.excerpt.sha256, bad.excerpt.claimed_sha256);
  assert.equal("at_publication" in bad || "now" in bad, false);
  const rejected = { op: "quote", exchange_id: "X2", phase: "diagnostic", diagnostic: 0, index: 0 };
  assert.equal(view.query({ ...rejected, sha256: bad.excerpt.sha256 }).text, "Observed");
  assert.throws(() => view.query({ ...rejected, sha256: bad.excerpt.claimed_sha256 }), { code: "DIGEST_MISMATCH" });
  assert.equal(view.query({ op: "quote", exchange_id: "X2", index: 0, phase: "acceptance" }).text, "Observed");
  for (const card of cards) {
    const report = view.query({ op: "read", address: address(card.exchange_id, "reply"), sha256: card.report.sha256 });
    assert.equal(report.bytes, card.report.bytes);
  }
  assert.match(view.query({ op: "read", address: address("X2", "prompt") }).text, /Challenge/);
  const [input] = view.query({ op: "inputs", exchange_id: "X2" }).items;
  const get = { op: "input", exchange_id: "X2", index: 0, maxBytes: 4, sha256: input.sha256 };
  const part = view.query(get);
  assert.equal(part.text, "r2 ");
  assert.equal(view.query({ ...get, offset: part.next_offset }).text, "🧪");
  assert.throws(() => view.query({ ...get, offset: 4 }), { code: "INVALID_OFFSET" });
  assert.throws(() => view.query({ ...get, sha256: "bad" }), { code: "DIGEST_MISMATCH" });
  assert.throws(() => view.query({ ...list, offset: 1 }), { code: "SNAPSHOT_REQUIRED" });
  assert.throws(() => view.query({ ...list, limit: 101 }), { code: "INVALID_PAGE" });
  assert.throws(() => view.query({ ...compare, earlier: "X2", later: "X1" }), { code: "INVALID_ORDER" });
  rows[4].inputs[0].text = "changed";
  assert.equal(view.query(get).text, "r2 ");
  assert.throws(() => reconstruct(rows), { code: "CONTENT_MISMATCH" });
  assert.throws(() => reconstruct(fixture.slice(0, -1)), { code: "MARKER_REQUIRED" });
});

test("a changed quotation alone changes supplied evidence even if the input lists are empty", () => {
  const [h, first, response, marker, second] = twoPass();
  const ledger = WorkspaceTranscript.replay([h, first, response, marker]);
  for (const id of ["X2", "X3", "X4"]) {
    const a = structuredClone(second);
    a.exchange_id = id;
    a.retry.key_sha256 = body(id).sha256;
    a.binding.receiver.session_id = "session-" + id;
    a.binding.lane_id = "lane-" + id;
    a.inputs = [];
    if (id !== "X2") {
      a.citations[0].excerpt = { start: 0, end: 7, content: body("Observe") };
    }
    ledger.accept(a);
  }
  const v = reconstruct(ledger.rows());
  const diff = v.query({ op: "compare", earlier: "X2", later: "X3" }).input_change;
  assert.equal(diff.status, "different");
  assert.equal(diff.supplied_inputs, "none_supplied");
  assert.equal(diff.quoted_change, "different");
  assert.equal(v.query({ op: "compare", earlier: "X3", later: "X4" }).input_change.status, "same");
});

test("matching receiver bindings alone cannot prove a native resume", () => {
  const ledger = new WorkspaceTranscript(header);
  ledger.accept(outer);
  const initial = completion(outer);
  ledger.commit("X1", initial);
  const follow = structuredClone(outer);
  follow.exchange_id = "X2";
  follow.retry.key_sha256 = body("next").sha256;
  follow.operation = "continue";
  follow.continuation = { mode: "native_resume", store_id: initial.native.store_id,
    conversation_id: initial.native.conversation_id };
  ledger.accept(follow);
  const attempt = completion(follow);
  attempt.session_relation = "unverified";
  ledger.commit("X2", attempt);
  const diff = reconstruct(ledger.rows()).query(compare);
  assert.equal(diff.session_change.identity, "same_bound_session");
  assert.equal(diff.session_change.native_conversation, "unknown");
  assert.equal(diff.session_change.later_requested_mode, "native_resume");
  assert.equal(diff.session_change.later_relation, "unverified");
  assert.equal(diff.report_change, "same");
});

const script = fileURLToPath(new URL("../scripts/inspect-assignment.mjs", import.meta.url));
function external(root, query) {
  const child = spawnSync(process.execPath, [script, root, JSON.stringify(query)], { encoding: "utf8", timeout: 15000 });
  assert.equal(child.status, 0, child.stderr);
  return JSON.parse(child.stdout);
}

test("a new process reads a pending prompt and later report with no writer or sidecar dependency", t => {
  const root = workspace(t), r = route(root);
  assert.equal(openInvestigation(root), null);
  assert.equal(existsSync(r.dir), false);
  const writer = WorkspaceWriter.tryOpen(root);
  t.after(() => writer.close());
  const q = request();
  const a = makeAcceptance(prepare(root, q), writer.header, writer.generation);
  writer.accept(a);
  const start = openInvestigation(root);
  const addr = address(a.exchange_id, "prompt", writer.header);
  const pending = external(root, { op: "read", address: addr });
  assert.equal(pending.result.text, a.prompt.text);
  assert.equal(pending.snapshot_id, start.snapshot_id);
  writer.commit(a.exchange_id, completion(a));
  writer.close();
  assert.equal(start.query(list).items[0].status, "pending");
  const current = external(root, list);
  assert.notEqual(current.snapshot_id, pending.snapshot_id);
  assert.equal(current.result.items[0].status, "completed");
  const files = readdirSync(r.dir);
  const original = readFileSync(r.journal);
  appendFileSync(r.journal, "{unpublished-tail");
  const page = external(root, { op: "read", address: { ...addr, selector: "reply" } });
  assert.equal(page.result.sha256, current.result.items[0].report.sha256);
  assert.deepEqual(readdirSync(r.dir), files);
  assert.equal(readFileSync(r.journal).length, original.length + 17);
  const bad = Buffer.from(original);
  bad[0] ^= 1;
  writeFileSync(r.journal, bad);
  assert.throws(() => openInvestigation(root), { code: "PUBLISHED_DIGEST_MISMATCH" });
});
