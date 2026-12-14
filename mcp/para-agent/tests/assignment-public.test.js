import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { connectPublic } from "./support/assignment-public-peer.js";
import { exerciseTriad } from "./support/assignment-triad.js";
import { workspace } from "./support/assignment-fixture.js";
import { requireDependency } from "../src/node-modules.ts";
import { route } from "../src/v3/snapshot.ts";
import { openPublishedView } from "../src/v3/reconstruction.ts";

const HEX64 = /^[0-9a-f]{64}$/;
const TOOLS = ["assignment_prepare", "assignment_submit", "assignment_status", "assignment_cancel", "assignment_read", "assignment_export"];
const digest = s => createHash("sha256").update(s).digest("hex");
const flipHex = h => (h[0] === "0" ? "1" : "0") + h.slice(1);
const tamper = s => s.slice(0, s.length >> 1) + (s[s.length >> 1] === "a" ? "b" : "a") + s.slice((s.length >> 1) + 1);
const call = (c, name, args, signal) => c.callTool({ name, arguments: args }, undefined, { timeout: 20000, signal });
function readLaunches(root) {
  const file = join(root, "launches");
  return existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean) : [];
}

function compactJson(res) {
  assert.equal(res.content?.length, 1);
  assert.equal(res.content[0].type, "text");
  const data = JSON.parse(res.content[0].text);
  assert.equal(res.content[0].text, JSON.stringify(data));
  return data;
}

async function loadSchemas(client) {
  const Ajv = requireDependency("ajv");
  const ajv = new Ajv();
  const byName = new Map((await client.listTools()).tools.map(t => [t.name, t]));
  return Object.fromEntries(TOOLS.map(name => {
    const tool = byName.get(name);
    assert.ok(tool?.inputSchema && tool?.outputSchema, `missing schema for ${name}`);
    return [name, { in: ajv.compile(tool.inputSchema), out: ajv.compile(tool.outputSchema) }];
  }));
}

async function ok(client, schemas, name, args) {
  assert.equal(schemas[name].in(args), true, `${name} input schema failed`);
  const res = await call(client, name, args);
  assert.notEqual(res.isError, true, `${name} failed: ${res.content?.[0]?.text}`);
  assert.deepEqual(res.structuredContent, compactJson(res));
  assert.equal(schemas[name].out(res.structuredContent), true, `${name} output schema failed`);
  return res.structuredContent;
}

async function expectError(client, name, args, code) {
  const res = await call(client, name, args);
  assert.equal(res.isError, true, `${name} expected tool error`);
  const err = compactJson(res);
  assert.deepEqual(Object.keys(err).sort(), ["code", "message"]);
  assert.ok(typeof err.code === "string" && err.code && typeof err.message === "string" && err.message);
  if (code) assert.equal(err.code, code);
  return err;
}

async function assertRejected(client, name, args) {
  const res = await call(client, name, args);
  assert.equal(res.isError, true, `${name} expected rejection`);
}

async function complete(client, schemas, args) {
  const first = await ok(client, schemas, "assignment_submit", args);
  const done = await ok(client, schemas, "assignment_status", { attempt: args.attempt, wait_ms: 10000 });
  assert.equal(done.status, "completed");
  assert.equal(done.exchange_id, first.exchange_id);
  return done;
}

async function waitLaunches(root, count = 1, timeoutMs = 10000) {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(20)) {
    const ids = readLaunches(root);
    if (ids.length >= count) return ids;
  }
  throw new Error(`timed out waiting for ${count} launch(es)`);
}

test("the three-CLI smoke test exercises restart, exact peer excerpts and replay with local fixtures", async t => {
  const root = workspace(t);
  const report = await exerciseTriad(offline => connectPublic(t, root, offline ? "triad-offline" : "triad"));
  assert.deepEqual(readLaunches(root), report.exchanges.map(x => x.id));
  const accepted = readFileSync(route(root).journal, "utf8").trimEnd().split("\n").map(JSON.parse)
    .filter(row => row.record_type === "exchange_acceptance");
  assert.ok(accepted.every(a => a.deadline_ms === null));
  assert.deepEqual(accepted.slice(3).map(a => a.citations[0].target.exchange_id), [1, 2, 0].map(i => accepted[i].exchange_id));
});

test("independent reviewers share a packet and quote each other without sharing a native session", async t => {
  const root = workspace(t);
  const client = await connectPublic(t, root, "cross");
  const schemas = await loadSchemas(client);
  const prepare = async (operation = "continue") => (await ok(client, schemas, "assignment_prepare", { operation })).attempt;
  const first = await complete(client, schemas, { attempt: await prepare("submit"), question: "Read", evidence: "graph 🧪" });
  const peer = { attempt: await prepare(), peer_of: first.exchange_id, reviewer: "agy", deadline_ms: 480000 };
  await expectError(client, "assignment_submit", { ...peer, reviewer: "claude" }, "INVALID_PEER");
  await expectError(client, "assignment_submit", { ...peer, evidence: "changed" }, "INVALID_PEER");
  const second = await complete(client, schemas, peer);
  await expectError(client, "assignment_submit", { ...peer, deadline_ms: 180000 }, "IDEMPOTENCY_CONFLICT");
  assert.deepEqual(await complete(client, schemas, peer), second);
  const reply = (await ok(client, schemas, "assignment_read", {
    query: { op: "read", exchange_id: second.exchange_id, selector: "reply" },
  })).result;
  const review = { attempt: await prepare(), question: "Answer", evidence: "graph 🧪",
    challenge: { exchange_id: second.exchange_id, sha256: reply.sha256, start: 0, end: reply.bytes, relation: "answers" } };
  await expectError(client, "assignment_submit", review, "INVALID_CHALLENGE");
  await expectError(client, "assignment_submit", { ...review, reviewer: "claude", resume_from: first.exchange_id },
    "UNSUPPORTED_RESUME");
  const answer = { ...review, reviewer: "claude", challenge: { ...review.challenge, context_from: first.exchange_id } };
  await expectError(client, "assignment_submit", { ...answer,
    challenge: { ...answer.challenge, context_from: second.exchange_id } }, "INVALID_CONTEXT");
  const third = await complete(client, schemas, answer);
  assert.equal(first.assignment_id, second.assignment_id);
  assert.equal(second.assignment_id, third.assignment_id);
  const another = await connectPublic(t, root, "offline");
  const output = await ok(another, schemas, "assignment_export", { assignment_id: first.assignment_id });
  const text = readFileSync(output.path, "utf8");
  assert.equal(output.turns, 3);
  assert.match(text, /@codex` \(asserted\)/);
  assert.match(text, /@gemini\/gemini-4-neon-high#/);
  assert.match(text, /answers \[turn 2\]/);
  const [a,b,c] = readFileSync(route(root).journal, "utf8").trimEnd().split("\n").map(JSON.parse)
    .filter(row => row.record_type === "exchange_acceptance");
  assert.deepEqual(a.prompt, b.prompt);
  assert.deepEqual(a.inputs, b.inputs);
  assert.equal(a.deadline_ms, null);
  assert.equal(b.deadline_ms, 480000);
  assert.equal(c.deadline_ms, null);
  assert.equal(b.native_lease_generation, undefined);
  assert.equal(new Set([a,b,c].map(r => r.binding.receiver.session_id)).size, 3);
  assert.equal(c.citations[0].excerpt.content.text, reply.text);
  assert.equal(c.continuation.predecessor_session_id, a.binding.receiver.session_id);
  assert.equal(readLaunches(root).length, 3);
});

test("Codex Desktop can request a separate CLI review and resume only its latest turn", async t => {
  const root = workspace(t);
  const client = await connectPublic(t, root, "cross");
  const schemas = await loadSchemas(client);
  const prepare = async operation => (await ok(client, schemas, "assignment_prepare", { operation })).attempt;
  const packet = { reviewer: "codex", question: "Check", evidence: "first", deadline_ms: 240000 };
  const attempt = await prepare("submit");
  for (const deadline_ms of [0, -1, 1.5, 2147483648]) {
    await assertRejected(client, "assignment_submit", { ...packet, attempt, deadline_ms });
  }
  const first = await complete(client, schemas, { ...packet, attempt });
  await expectError(client, "assignment_submit", { ...packet, attempt, deadline_ms: 180000 }, "IDEMPOTENCY_CONFLICT");
  const follow = { ...packet, attempt: await prepare("continue"), resume_from: first.exchange_id, evidence: "next" };
  const next = await complete(client, schemas, follow);
  assert.deepEqual(await complete(client, schemas, follow), next);
  await expectError(client, "assignment_submit", { ...follow, attempt: await prepare("continue") }, "HEAD_ADVANCED");
  const { result: { items: [a, b] } } = await ok(client, schemas, "assignment_read", { query: { op: "list" } });
  assert.equal(a.binding.sender.participant_id, "codex");
  assert.equal(a.binding.receiver.participant_id, "codex-cli");
  assert.equal(b.session_relation, "resume_observed");
  assert.equal(b.expected_head, a.exchange_id);
  assert.equal(b.expected_turn_id, a.native_session.turn_id);
  assert.notEqual(b.native_session.turn_id, a.native_session.turn_id);
  assert.deepEqual(b.usage, { scope: "codex_turn", tokens: { output: 7 } });
  const output = await ok(client, schemas, "assignment_export", {});
  const text = readFileSync(output.path, "utf8");
  assert.match(text, /@codex` \(asserted\)/);
  assert.equal(new Set(text.match(/@codex-cli\/gpt-6\.3-astra#[a-f0-9]+/g)).size, 1);
  assert.equal(readLaunches(root).length, 2);
});

test("polls detach, explicit cancellation targets only the owner, and expired attempts never relaunch", async t => {
  const root = workspace(t);
  const owner = await connectPublic(t, root, "hold");
  const peer = await connectPublic(t, root, "offline");
  const schemas = await loadSchemas(owner);
  const prepare = async () => ok(owner, schemas, "assignment_prepare", { operation: "submit" });
  const saved = await prepare();
  const args = { ...saved, question: "Echo", evidence: "x" };
  const pending = await ok(owner, schemas, "assignment_submit", args);
  assert.equal(pending.status, "pending");
  for (const client of [owner, peer]) {
    assert.deepEqual(await ok(client, schemas, "assignment_status", { ...saved, wait_ms: 10 }), pending);
  }
  await expectError(owner, "assignment_cancel", await prepare(), "ATTEMPT_UNAVAILABLE");
  assert.equal((await ok(peer, schemas, "assignment_cancel", saved)).stop_requested, false);
  assert.deepEqual(await ok(owner, schemas, "assignment_submit", args), pending);
  assert.deepEqual(await ok(owner, schemas, "assignment_cancel", saved),
    { exchange_id: pending.exchange_id, stop_requested: true });
  const stopped = await ok(owner, schemas, "assignment_status", { ...saved, wait_ms: 5000 });
  assert.equal(stopped.status, "interrupted");
  assert.equal(stopped.native_stop_confirmed, true);
  assert.equal((await ok(owner, schemas, "assignment_cancel", saved)).stop_requested, false);
  assert.deepEqual(await ok(owner, schemas, "assignment_submit", args), stopped);

  const limit = await prepare();
  const timed = { ...args, ...limit, deadline_ms: 20 };
  const started = await ok(owner, schemas, "assignment_submit", timed);
  const expired = await ok(owner, schemas, "assignment_status", { ...limit, wait_ms: 5000 });
  assert.equal(expired.status, "timeout");
  assert.equal(expired.failure_code, "EXECUTION_TIMEOUT");
  assert.deepEqual(await ok(peer, schemas, "assignment_submit", timed), expired);
  assert.deepEqual(readLaunches(root), [pending.exchange_id, started.exchange_id]);
});

test("dropped submit response recovers via peer without duplicate dispatch", async t => {
  const root = workspace(t);
  const paused = await connectPublic(t, root, "pause");
  const peer = await connectPublic(t, root);
  const schemas = await loadSchemas(peer);
  const { attempt } = await ok(paused, schemas, "assignment_prepare", { operation: "submit" });
  assert.ok(attempt.operation === "submit" && HEX64.test(attempt.key) && HEX64.test(attempt.workspace_id));
  await expectError(peer, "assignment_status", { attempt }, "ATTEMPT_UNAVAILABLE");
  await expectError(peer, "assignment_status", { attempt: { ...attempt, workspace_id: flipHex(attempt.workspace_id) } }, "ATTEMPT_UNAVAILABLE");
  await expectError(peer, "assignment_status", { attempt: { ...attempt, operation: "continue" } }, "ATTEMPT_UNAVAILABLE");
  const args = { attempt, question: "Check dropped RPC", evidence: "Evidence 1" };
  const ac = new AbortController();
  assert.equal(existsSync(route(root).dir), false);
  const inflight = assert.rejects(call(paused, "assignment_submit", args, ac.signal), /abort|cancel/i);
  const [launchedId] = await waitLaunches(root, 1);
  ac.abort();
  await inflight;
  const pending = await ok(peer, schemas, "assignment_status", { attempt });
  assert.ok(pending.exchange_id === launchedId && pending.status === "pending" && pending.native_stop_confirmed === null);
  assert.deepEqual(await ok(peer, schemas, "assignment_submit", args), pending);
  await expectError(peer, "assignment_submit", { ...args, question: "Altered" }, "IDEMPOTENCY_CONFLICT");
  assert.deepEqual(readLaunches(root), [launchedId]);
  writeFileSync(join(root, "release"), "go");
  const done = await ok(peer, schemas, "assignment_status", { attempt, wait_ms: 10000 });
  assert.ok(done.status === "completed" && done.exchange_id === launchedId && done.assignment_id === pending.assignment_id && done.native_stop_confirmed === true);
  assert.deepEqual(await ok(peer, schemas, "assignment_submit", args), done);
  await expectError(peer, "assignment_submit", { ...args, evidence: "Altered" }, "IDEMPOTENCY_CONFLICT");
  assert.deepEqual(readLaunches(root), [launchedId]);
  for (const other of [
    { ...attempt, key: flipHex(attempt.key) },
    { ...attempt, operation: "continue" },
    { ...attempt, workspace_id: flipHex(attempt.workspace_id) },
  ]) await expectError(peer, "assignment_status", { attempt: other }, "ATTEMPT_UNAVAILABLE");
  const journal = readFileSync(route(root).journal, "utf8");
  assert.equal(journal.includes(attempt.key), false);
  assert.deepEqual(JSON.parse(journal.split("\n")[1]).binding.sender, { strength: "unknown" });
});

test("strict schemas, UTF-8 pagination, continuation, and cross-process pinned reader", async t => {
  const root = workspace(t);
  const peer1 = await connectPublic(t, root);
  const peer2 = await connectPublic(t, root);
  const schemas = await loadSchemas(peer1);
  const { attempt: a1 } = await ok(peer1, schemas, "assignment_prepare", { operation: "submit" });
  const r1 = await complete(peer1, schemas, { attempt: a1, question: "AA🧪BB🧪CC", evidence: "αβγ" });
  assert.equal(r1.status, "completed");
  const readQuery = { op: "read", exchange_id: r1.exchange_id, selector: "reply", maxBytes: 5 };
  let cursor, offset = 0, fullText = "", reportSha = "", totalBytes = 0, pages = 0;
  for (;;) {
    const page = await ok(peer1, schemas, "assignment_read", cursor ? { query: readQuery, cursor } : { query: readQuery });
    const { text, sha256, bytes, total_bytes, offset: off, next_offset } = page.result;
    assert.ok(bytes > 0 && bytes <= 5 && bytes === Buffer.byteLength(text, "utf8") && !text.includes("\uFFFD") && off === offset);
    if (!pages) { reportSha = sha256; totalBytes = total_bytes; } else assert.ok(sha256 === reportSha && total_bytes === totalBytes);
    fullText += text; offset += bytes; pages++;
    assert.equal(next_offset, page.next_cursor ? offset : null);
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  assert.ok(pages > 2 && fullText.includes("🧪") && offset === totalBytes && digest(fullText) === reportSha);
  const start = Buffer.byteLength(fullText.slice(0, fullText.indexOf("🧪")), "utf8"), end = start + Buffer.byteLength("🧪", "utf8");
  const { attempt: cont } = await ok(peer1, schemas, "assignment_prepare", { operation: "continue" });
  const challenge = { exchange_id: r1.exchange_id, sha256: reportSha, start, end };
  const next = { attempt: cont, question: "Q2", evidence: "E2" };
  await expectError(peer1, "assignment_submit", next, "INVALID_CHALLENGE");
  await expectError(peer1, "assignment_submit", {
    ...next, challenge: { ...challenge, sha256: flipHex(reportSha) },
  }, "REPORT_UNAVAILABLE");
  await expectError(peer1, "assignment_submit", {
    ...next, challenge: { ...challenge, start: start + 1 },
  }, "INVALID_OFFSET");
  await expectError(peer1, "assignment_submit", {
    ...next, attempt: { ...cont, workspace_id: flipHex(cont.workspace_id) }, challenge,
  }, "ATTEMPT_UNAVAILABLE");
  await expectError(peer1, "assignment_read", {
    query: { ...readQuery, sha256: flipHex(reportSha) },
  }, "DIGEST_MISMATCH");
  const r2 = await complete(peer1, schemas, { ...next, challenge });
  assert.equal(r2.assignment_id, r1.assignment_id);
  assert.deepEqual(await ok(peer2, schemas, "assignment_status", { attempt: cont }), r2);
  const compare = await ok(peer2, schemas, "assignment_read", {
    query: { op: "compare", earlier: r1.exchange_id, later: r2.exchange_id },
  });
  assert.equal(compare.next_cursor, null);
  assert.equal(compare.result.session_change.later_requested_mode, "reconstruction");
  assert.equal(compare.result.session_change.same_bound_session, false);
  const quote = await ok(peer2, schemas, "assignment_read", {
    query: { op: "quote", exchange_id: r2.exchange_id, phase: "acceptance", index: 0 },
  });
  assert.equal(quote.result.text, "🧪");
  const exported = await ok(peer2, schemas, "assignment_export", { assignment_id: r1.assignment_id });
  const markdown = readFileSync(exported.path, "utf8");
  assert.equal(exported.turns, 2);
  assert.equal(exported.replies, 2);
  assert.ok(markdown.includes("AA🧪BB🧪CC") && markdown.includes("Q2"));
  assert.equal(exported.sha256, digest(markdown));
  assert.deepEqual(await ok(peer1, schemas, "assignment_export", { assignment_id: r1.assignment_id }), exported);
  await assertRejected(peer2, "assignment_export", { path: "override.md" });
  const listQuery = { op: "list", limit: 1 };
  const p1 = await ok(peer1, schemas, "assignment_read", { query: listQuery });
  assert.ok(p1.workspace_id === a1.workspace_id && p1.result.total === 2 && p1.result.offset === 0 && p1.result.next_offset === 1 && typeof p1.next_cursor === "string");
  const { attempt: a3 } = await ok(peer2, schemas, "assignment_prepare", { operation: "submit" });
  await assertRejected(peer2, "assignment_submit", { attempt: a3, question: "Q3", evidence: "E3", challenge });
  const r3 = await complete(peer2, schemas, { attempt: a3, question: "Q3", evidence: "E3" });
  const fresh = await ok(peer2, schemas, "assignment_read", { query: { op: "list", limit: 10 } });
  assert.ok(fresh.result.total === 3 && fresh.snapshot_id !== p1.snapshot_id && r3.status === "completed");
  const p2 = await ok(peer2, schemas, "assignment_read", { query: listQuery, cursor: p1.next_cursor });
  for (const field of ["snapshot_id", "ledger_id", "workspace_id"]) assert.equal(p2[field], p1[field]);
  assert.ok(p2.result.total === 2 && p2.result.offset === 1 && p2.result.next_offset === null && p2.next_cursor === null);
  assert.deepEqual([p1, p2].map(page => page.result.items[0].exchange_id), [r1.exchange_id, r2.exchange_id]);
  await expectError(peer2, "assignment_read", { query: { op: "list", limit: 2 }, cursor: p1.next_cursor }, "CURSOR_MISMATCH");
  await expectError(peer2, "assignment_read", { query: listQuery, cursor: tamper(p1.next_cursor) }, "INVALID_CURSOR");
  assert.deepEqual(readLaunches(root), [r1.exchange_id, r2.exchange_id, r3.exchange_id]);
  const packet = { attempt: a1, question: "Q", evidence: "E" };
  for (const [name, bad] of [
    ["assignment_prepare", { operation: "submit", extra: 1 }],
    ["assignment_status", { attempt: a1, wait_ms: 30001 }],
    ["assignment_status", { attempt: { ...a1, extra: 1 } }],
    ...["principal", "identity", "secret", "sender", "executable", "cwd", "continuation"].map(
      field => ["assignment_submit", { ...packet, [field]: "forged" }]),
    ["assignment_submit", { ...packet, attempt: { ...a1, native_id: "n" } }],
    ["assignment_submit", { ...next, challenge: { ...challenge, mode: "native_resume" } }],
    ["assignment_read", { query: { op: "list", offset: 0 } }],
    ["assignment_read", { query: { ...readQuery, maxBytes: 3 } }],
    ["assignment_read", { query: listQuery, pin: p1.snapshot_id }],
  ]) {
    assert.equal(schemas[name].in(bad), false, `${name} schema should reject ${JSON.stringify(bad)}`);
    await assertRejected(peer1, name, bad);
  }
});

test("serialized pages stay bounded and pinned prefixes always require a verified publication", async t => {
  const root = workspace(t);
  const client = await connectPublic(t, root);
  const schemas = await loadSchemas(client);
  const saved = await ok(client, schemas, "assignment_prepare", { operation: "submit" });
  const evidence = "\u0000".repeat(8192);
  const done = await complete(client, schemas, { ...saved, question: "Escaped body", evidence });
  const query = { op: "input", exchange_id: done.exchange_id, index: 0, maxBytes: 8192 };
  const page = await ok(client, schemas, "assignment_read", { query });
  assert.ok(Buffer.byteLength(JSON.stringify(page)) < 48 * 1024);
  assert.ok(page.next_cursor);
  const rest = await ok(client, schemas, "assignment_read", { query, cursor: page.next_cursor });
  assert.equal(page.result.text + rest.result.text, evidence);
  assert.equal(rest.next_cursor, null);
  const view = openPublishedView(root);
  for (const rows of [0, view.rows - 1, view.rows + 1]) {
    assert.throws(() => openPublishedView(root, { rows, snapshot_id: view.snapshot_id }), { code: "STALE_SNAPSHOT" });
  }
  assert.throws(() => openPublishedView(root, {
    rows: view.rows, snapshot_id: flipHex(view.snapshot_id),
  }), { code: "STALE_SNAPSHOT" });
  const journal = route(root).journal;
  const bytes = readFileSync(journal);
  bytes[1] ^= 1;
  writeFileSync(journal, bytes);
  await expectError(client, "assignment_read", { query, cursor: page.next_cursor }, "PUBLISHED_DIGEST_MISMATCH");
});

test("an unavailable host reveals no local details and malformed work never dispatches", async t => {
  const root = workspace(t);
  const client = await connectPublic(t, root, "offline");
  const schemas = await loadSchemas(client);
  const saved = await ok(client, schemas, "assignment_prepare", { operation: "submit" });
  const packet = { ...saved, question: "Question", evidence: "private evidence" };
  await expectError(client, "assignment_read", { query: { op: "list" } }, "NO_PUBLICATION");
  for (const question of [" ", "\ud800", "🧪".repeat(16385)]) {
    await expectError(client, "assignment_submit", { ...packet, question }, "INVALID_PACKET");
  }
  assert.equal(existsSync(route(root).dir), false);
  const error = await expectError(client, "assignment_submit", packet, "ASSIGNMENT_ERROR");
  for (const secret of [root, packet.evidence, saved.attempt.key, "private host failure"]) {
    assert.ok(!error.message.includes(secret));
  }
  await expectError(client, "assignment_status", saved, "ATTEMPT_UNAVAILABLE");
  assert.deepEqual(readLaunches(root), []);
});
