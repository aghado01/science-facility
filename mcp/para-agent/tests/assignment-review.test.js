import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { ProcessNativeClient } from "../src/native-client.ts";
import { claudeArgs, claudeObservation, MODEL } from "../src/v3/claude.ts";
import { claudeProfile, PROFILE } from "../src/v3/claude-profile.ts";
import { prepareCapability } from "../src/v3/protocol.ts";
import { reviewRequest } from "../src/v3/review.ts";
import { AssignmentService } from "../src/v3/service.ts";
import { readPublished, route } from "../src/v3/snapshot.ts";
import { completion, request, workspace } from "./support/assignment-fixture.js";

const ready = async () => {};
const sender = { strength: "asserted", participant_id: "C" };
const packet = () => ({ credential: prepareCapability(), question: "Review", evidence: "r1: graph 🧪" });
const submit = async (s, q) => s.wait((await s.submit(q)).exchange_id, q.credential, 3000);

test("rejected claim and native alias preserve the validated answer, trace and stop separately", async t => {
  const root = workspace(t);
  let prior;
  const s = new AssignmentService(root, { ready, async run(a) {
    const o = completion(a);
    if (!prior) return o;
    o.claims = [structuredClone(prior)];
    o.claims[0].excerpt.end--;
    if (a.binding.receiver.participant_id === "D") o.native.conversation_id = "session-B";
    return o;
  } });
  const origin = await submit(s, request("B", "graph"));
  const { workspace_id, ledger_id } = route(root);
  const target = { workspace_id, ledger_id, exchange_id: origin.exchange_id, selector: "reply" };
  const reply = readPublished(root).read(target);
  prior = { target, target_sha256: reply.sha256, relation: "cites",
    excerpt: { start: 9, end: 14, content: request("Q", "graph").intent.prompt } };
  for (const participant of ["C", "D"]) {
    const q = request(participant);
    const done = await submit(s, q);
    assert.equal(done.status, "completed");
    assert.equal(done.native_stop_confirmed, true);
    const view = readPublished(root);
    const row = view.rows().at(-2);
    assert.equal(row.records[0].text, "Observed " + q.intent.prompt.text);
    assert.equal(row.trace.complete, true);
    assert.deepEqual(row.trace.omissions, []);
    assert.deepEqual(row.claims, []);
    assert.equal(row.report.sha256, view.summary(done.exchange_id).reply_sha256);
    assert.equal(row.diagnostics[0].rejected_claims[0].excerpt.end, 13);
    assert.deepEqual(row.diagnostics.map(d => d.code),
      participant === "C" ? ["EXCERPT_MISMATCH"] : ["EXCERPT_MISMATCH", "NATIVE_ALIAS"]);
    assert.equal(row.session_relation, participant === "C" ? "fresh" : "unverified");
    assert.deepEqual(await s.submit(q), done);
  }
});

test("reconstruction needs exact predecessor receiver bytes, independent of unrelated evidence", async t => {
  const root = workspace(t);
  const s = new AssignmentService(root, { ready, async run(a) {
    return { ...completion(a), session_relation: a.continuation.mode };
  } });
  const first = await submit(s, request("B"));
  await submit(s, request("D"));
  const { workspace_id, ledger_id } = route(root);
  const target = { workspace_id, ledger_id, exchange_id: first.exchange_id, selector: "reply" };
  const { text, sha256, bytes } = readPublished(root).read(target);
  const q = request("new");
  const i = q.intent;
  i.binding.receiver.participant_id = "B";
  i.operation = "continue";
  i.assignment_id = first.assignment_id;
  i.continuation = { mode: "reconstruction", predecessor_session_id: "session-B" };
  i.inputs = [i.prompt];
  i.citations = [{ target, relation: "challenges", target_sha256: sha256 }];
  const invalid = () => assert.rejects(s.submit(q), { code: "RECONSTRUCTION_INVALID" });
  await invalid();
  i.inputs.push({ text, sha256, bytes });
  for (const id of ["missing", "session-D"]) {
    i.continuation.predecessor_session_id = id;
    await invalid();
  }
  i.continuation.predecessor_session_id = "session-B";
  i.binding.receiver.participant_id = "D";
  await invalid();
  i.binding.receiver.participant_id = "B";
  assert.equal((await submit(s, q)).status, "completed");
});

function frames(id, text = "Finding 11 🧪\r\n") {
  return [
    { type: "system", subtype: "init", model: MODEL, tools: [], session_id: id },
    { type: "result", subtype: "success", is_error: false, result: text, uuid: randomUUID(), session_id: id },
  ];
}

function project(a, events, expectedSession) {
  const now = new Date().toISOString();
  return claudeObservation(a, {
    stdout: Buffer.isBuffer(events) ? events : Buffer.from(events.map(e => JSON.stringify(e) + "\n").join("")),
    expectedSession, storeId: "S", emittedAt: now, endedAt: now, executionId: randomUUID(), relativeRef: "traces/run",
  });
}

test("Claude usage is scoped to the selected model and last result", () => {
  const id = randomUUID(), events = frames(id);
  events[1].modelUsage = { [MODEL]: { inputTokens: 992 } };
  assert.equal(project(request().intent, events, id).usage, undefined);
  events[1].model_usage_since_last_result = { other: { inputTokens: 10 },
    [MODEL]: { inputTokens: 1, outputTokens: 3, cacheReadInputTokens: 0, costUSD: 777 } };
  const obs = project(request().intent, events, id);
  assert.deepEqual(obs.usage, { scope: "claude_model_since_last_result", source: obs.native.source,
    tokens: { input: 1, output: 3, cache_read: 0 } });
});

test("Claude projection rejects mixed frames, wrong models, tools, damaged UTF-8 and duplicate results", () => {
  const a = request().intent, id = randomUUID(), [init, result] = frames(id);
  for (const [events, code] of [
    [[init, { ...result, session_id: randomUUID() }], "CLAUDE_SESSION_MISMATCH"],
    [[{ ...init, model: "other" }, result], "CLAUDE_MODEL_MISMATCH"],
    [[{ ...init, tools: ["Read"] }, result], "CLAUDE_TOOLS_ENABLED"],
    [[init, { type: "assistant", message: { content: [{ type: "tool_use" }] } }, result], "CLAUDE_TOOL_EVENT"],
    [[init, result, result], "CLAUDE_RESULT_COUNT"],
    [[result, init], "CLAUDE_RESULT_ORDER"],
    [[init, { ...result, is_error: true }], "CLAUDE_RESULT_ERROR"],
    [Buffer.from([255]), "CLAUDE_OUTPUT_ENCODING"],
  ]) assert.throws(() => project(a, events, id), { code });
  assert.throws(() => claudeArgs(a, "--resume"), { code: "CLAUDE_SESSION_ID_INVALID" });
  assert.deepEqual(claudeArgs(a, id).slice(-2), ["--session-id", id]);
  a.continuation = { mode: "native_resume", store_id: "S", conversation_id: id };
  assert.deepEqual(claudeArgs(a, id).slice(-2), ["--resume", id]);
  const o = project(a, frames(id), id);
  assert.equal(o.session_relation, "resume_observed");
  assert.equal(o.records[0].text, "Finding 11 🧪\r\n");
  const uncertain = project(a, frames(randomUUID()), id);
  assert.equal(uncertain.session_relation, "unverified");
  assert.equal(uncertain.report.sha256, o.report.sha256);
});

test("challenge pins a byte slice and new evidence before launch, with distinct recovery and history ids", async t => {
  const root = workspace(t);
  const q = reviewRequest(root, sender, packet());
  const s = new AssignmentService(root, { ready, async run(a) {
    return project(a, frames(a.exchange_id), a.exchange_id);
  } });
  const r1 = await submit(s, q);
  const view = readPublished(root);
  const { sha256 } = view.summary(r1.exchange_id).report;
  const challenge = { mode: "reconstruction", exchange_id: r1.exchange_id, sha256, start: 8, end: 14 };
  const data = { ...packet(), evidence: "r2", challenge };
  const make = () => reviewRequest(root, sender, data);
  assert.throws(make, { code: "INVALID_CHALLENGE" });
  challenge.end = 11;
  const r2 = make();
  assert.equal(r2.intent.citations[0].excerpt.content.text, "11 ");
  assert.ok(r2.intent.prompt.text.endsWith("11 "));
  assert.ok(r2.intent.prompt.text.includes("r2"));
  assert.ok(!r2.intent.prompt.text.includes(data.credential.secret));
  assert.notEqual(q.intent.binding.receiver.session_id, r2.intent.binding.receiver.session_id);
  assert.equal((await submit(s, r2)).status, "completed");
  assert.equal(readPublished(root).rows().at(-2).session_relation, "reconstruction");
  challenge.mode = "native_resume";
  data.credential = prepareCapability();
  assert.deepEqual(make().intent.binding.receiver, q.intent.binding.receiver);
  await assert.rejects(s.submit(make()), { code: "UNSUPPORTED_RESUME" });
  challenge.sha256 = "f".repeat(64);
  assert.throws(make, { code: "REPORT_UNAVAILABLE" });
});

test("a lookalike conversation without a workspace-fenced origin cannot be resumed",
  { skip: process.platform !== "win32" }, async t => {
    const root = workspace(t);
    const adapter = claudeProfile(root, process.execPath);
    const q = reviewRequest(root, sender, packet());
    assert.equal(q.intent.binding.profile_id, PROFILE);
    const untrusted = new AssignmentService(root, { ready, run: async a => project(a, frames(a.exchange_id), a.exchange_id) });
    const r1 = await submit(untrusted, q);
    const { sha256 } = readPublished(root).summary(r1.exchange_id).report;
    const follow = reviewRequest(root, sender, { ...packet(), challenge: {
      mode: "native_resume", exchange_id: r1.exchange_id, start: 0, end: 7, sha256,
    } });
    const service = new AssignmentService(root, { ...adapter, ready, run: assert.fail });
    await assert.rejects(service.submit(follow), { code: "RESUME_UNKNOWN" });
    assert.equal(readPublished(root).rows().length, 4);
    await assert.rejects(adapter.ready(request().intent), { code: "UNSUPPORTED_PROFILE" });
  });

test("one fenced native target blocks competing aliases and quarantines a mismatched resume",
  { skip: process.platform !== "win32" }, async t => {
    const root = workspace(t), release = Promise.withResolvers();
    const launches = [];
    t.mock.method(ProcessNativeClient.prototype, "run", async ({ args, prompt, env }) => {
      if (args[0] === "--version") return { ok: true, stdout: Buffer.from("2.1.345 (Claude Code)\n") };
      const id = args.at(-1);
      launches.push({ id, prompt });
      assert.ok(!("CLAUDE_CONFIG_DIR" in env));
      assert.equal(args.includes("--no-session-persistence"), false);
      assert.ok(args.includes("--tools="));
      if (args.includes("--resume")) await release.promise;
      const events = frames(launches.length === 1 ? id : randomUUID());
      return { ok: true, termination: { closed: true }, prompt: { writeCompletedAt: new Date().toISOString() },
        timing: { endedAt: Date.now() }, output: { truncated: false },
        stdout: Buffer.from(events.map(event => JSON.stringify(event) + "\n").join("")) };
    });
    const service = () => new AssignmentService(root, claudeProfile(root, process.execPath));
    const q = reviewRequest(root, sender, packet());
    const x1 = await submit(service(), q);
    const { sha256 } = readPublished(root).summary(x1.exchange_id).report;
    const challenge = { mode: "native_resume", exchange_id: x1.exchange_id, start: 0, end: 7, sha256 };
    const next = () => reviewRequest(root, sender, { ...packet(), challenge });
    const s = service(), q2 = next();
    const x2 = await s.submit(q2);
    t.after(() => release.resolve());
    await assert.rejects(s.submit(next()), { code: "CONVERSATION_BUSY" });
    await assert.rejects(service().submit(next()), { code: "OWNER_BUSY" });
    const alias = next();
    alias.intent.binding.lane_id = "alias";
    await assert.rejects(s.submit(alias), { code: "LANE_MISMATCH" });
    alias.intent.binding.receiver.session_id = "different";
    await assert.rejects(s.submit(alias), { code: "RESUME_UNKNOWN" });
    for (const field of ["store_id", "conversation_id"]) {
      const forged = next();
      forged.intent.continuation[field] = randomUUID();
      await assert.rejects(s.submit(forged), { code: "RESUME_UNKNOWN" });
    }
    assert.equal(launches.length, 2);
    assert.equal(launches[1].id, launches[0].id);
    assert.equal(launches[1].prompt, q2.intent.prompt.text);
    release.resolve();
    const result = await s.wait(x2.exchange_id, q2.credential, 3000);
    assert.equal(result.status, "completed");
    const view = readPublished(root);
    assert.equal(view.summary(x2.exchange_id).session_relation, "unverified");
    assert.equal(view.summary(x2.exchange_id).report.sha256, sha256);
    await assert.rejects(service().submit(next()), { code: "CONVERSATION_QUARANTINED" });
    assert.equal(launches.length, 2);
  });

test("a pinned native resume refuses an advanced, pending or unverified head without launching",
  { skip: process.platform !== "win32" }, async t => {
    const root = workspace(t), release = Promise.withResolvers();
    t.after(() => release.resolve());
    const launches = [];
    t.mock.method(ProcessNativeClient.prototype, "run", async ({ args }) => {
      if (args[0] === "--version") return { ok: true, stdout: Buffer.from("2.1.345 (Claude Code)\n") };
      const id = args.at(-1);
      launches.push(id);
      if (launches.length === 3) await release.promise;
      return { ok: true, termination: { closed: true }, prompt: { writeCompletedAt: new Date().toISOString() },
        timing: { endedAt: Date.now() }, output: { truncated: false },
        stdout: Buffer.from(frames(id).map(event => JSON.stringify(event) + "\n").join("")) };
    });
    const service = () => new AssignmentService(root, claudeProfile(root, process.execPath));
    const x1 = await submit(service(), reviewRequest(root, sender, packet()));
    const { sha256 } = readPublished(root).summary(x1.exchange_id).report;
    // Every follow-up quotes x1. Only the expected head varies.
    const follow = head => {
      const q = reviewRequest(root, sender, { ...packet(), challenge: {
        mode: "native_resume", exchange_id: x1.exchange_id, start: 0, end: 7, sha256,
      } });
      q.intent.continuation.expected_head = head.exchange_id;
      return q;
    };

    const A = service(), B = service();
    const a = follow(x1), b = follow(x1);
    const x2 = await submit(A, a);
    assert.equal(x2.status, "completed");
    assert.equal(readPublished(root).summary(x2.exchange_id).session_relation, "resume_observed");
    assert.deepEqual(await A.submit(a), x2);
    await assert.rejects(B.submit(b), { code: "HEAD_ADVANCED" });
    assert.equal(readPublished(root).rows().length, 7);
    assert.equal(launches.length, 2);

    const c = follow(x2);
    assert.equal(c.intent.citations[0].target.exchange_id, x1.exchange_id);
    const x3 = await B.submit(c);
    await assert.rejects(B.submit(follow(x2)), { code: "HEAD_ADVANCED" });
    await assert.rejects(B.submit(follow(x3)), { code: "RESUME_UNKNOWN" });
    release.resolve();
    assert.equal((await B.wait(x3.exchange_id, c.credential, 3000)).status, "completed");
    assert.equal(launches.length, 3);
    assert.equal(new Set(launches).size, 1);

    const view = readPublished(root), adapter = claudeProfile(root, process.execPath);
    const isHead = row => row.record_type === "exchange_acceptance" && row.exchange_id === x3.exchange_id;
    const head = view.rows().find(isHead);
    const { native } = view.summary(x3.exchange_id);
    const next = { ...head, exchange_id: randomUUID(),
      continuation: { ...head.continuation, expected_head: x3.exchange_id } };
    const reserve = (facts, fields) => adapter.reserveNative(next, {
      rows: () => view.rows().map(row => isHead(row) ? { ...row, ...fields } : row),
      summary: id => id === x3.exchange_id ? { ...view.summary(id), ...facts } : view.summary(id),
    });
    assert.doesNotThrow(() => reserve());
    for (const facts of [
      { status: "failed" }, { session_relation: "unverified" }, { native_stop_confirmed: false },
      { observed_model: "other" }, { native: null }, { native: { ...native, turn_id: null } },
      { native: { ...native, store_id: "other" } }, { native: { ...native, conversation_id: randomUUID() } },
    ]) assert.throws(() => reserve(facts), { code: "RESUME_UNKNOWN" });
    for (const fields of [
      { native_lease_generation: "other" },
      { binding: { ...head.binding, assignment_id: "other" } },
      { binding: { ...head.binding, profile_id: "other" } },
      { binding: { ...head.binding, lane_id: "other" } },
      { binding: { ...head.binding, receiver: { ...head.binding.receiver, participant_id: "other" } } },
    ]) assert.throws(() => reserve({}, fields), { code: "RESUME_UNKNOWN" });
    assert.equal(launches.length, 3);
  });
