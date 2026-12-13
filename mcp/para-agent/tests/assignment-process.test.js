import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { attemptReference } from "../src/v3/protocol.ts";
import { readPublished, readRows, route } from "../src/v3/snapshot.ts";
import { request, workspace } from "./support/assignment-fixture.js";
import { connect } from "./support/assignment-peer.js";

function lines(root, file = "launches") {
  const path = join(root, file);
  return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n") : [];
}

async function until(check) {
  const end = Date.now() + 10000;
  while (!(await check())) {
    if (Date.now() >= end) assert.fail("process did not reach test barrier");
    await sleep(10);
  }
}

test("two live MCP peers: drop the first reply, recover pending work, then trade writer ownership", async t => {
  const root = workspace(t);
  const [p, q] = await Promise.all([connect(t, root, "pause"), connect(t, root)]);
  const first = request();
  const abort = new AbortController();
  const lost = assert.rejects(p("drop", first, abort.signal), /abort|cancel/i);
  await until(async () => (await p("stats")).probes === 1);
  const duplicate = p("submit", first);
  assert.equal((await q("submit", first)).error, "OWNER_BUSY");
  const changed = { ...request("B", "changed prompt"), credential: first.credential };
  assert.equal((await p("submit", changed)).error, "IDEMPOTENCY_CONFLICT");
  const bad = structuredClone(changed);
  bad.credential.secret = request().credential.secret;
  assert.equal((await p("submit", bad)).error, "FORBIDDEN");
  await p("ready");
  const accepted = await duplicate;
  assert.equal(accepted.status, "pending");
  await until(async () => (await p("stats")).admissions === 2);
  abort.abort();
  await lost;
  const id = accepted.exchange_id;
  const params = { id, credential: first.credential };
  assert.deepEqual(await q("submit", first), accepted);
  assert.equal((await q("submit", bad)).error, "FORBIDDEN");
  assert.equal((await q("wait", { ...params, ms: 20 })).status, "pending");
  const { workspace_id, ledger_id } = route(root);
  const address = { workspace_id, ledger_id, exchange_id: id, selector: "prompt" };
  assert.equal((await q("read", address)).text, first.intent.prompt.text);
  assert.equal(await q("read", { ...address, selector: "reply" }), null);
  assert.deepEqual(await p("stats"), { probes: 1, launches: 1, admissions: 2 });
  assert.equal((await q("stats")).probes, 0);
  const waiting = q("wait", { ...params, ms: 5000 });
  await p("finish");
  const done = await waiting;
  assert.equal(done.status, "completed");
  assert.deepEqual(await q("submit", first), done);
  assert.deepEqual(lines(root), [id]);

  // P remains connected. Q continues the same assignment on another lane.
  const challenge = request("C", "Is finding 11 still reachable?");
  Object.assign(challenge.intent, { operation: "continue", assignment_id: done.assignment_id,
    citations: [{ relation: "challenges", target: address, target_sha256: first.intent.prompt.sha256 }] });
  const second = await q("submit", challenge);
  assert.equal(second.assignment_id, done.assignment_id);
  assert.equal(second.status, "pending");
  const reply = await p("wait", { id: second.exchange_id, credential: challenge.credential, ms: 5000 });
  assert.equal(reply.status, "completed");
  assert.deepEqual(await p("submit", challenge), reply);
  assert.deepEqual(lines(root), [id, second.exchange_id]);
  assert.equal((await p("stats")).probes, 1);
  assert.equal((await q("stats")).probes, 1);
});

for (const phase of ["before-launch", "after-launch", "before-marker"]) {
  test("MCP writer exit " + phase + " preserves at-most-once admission", async t => {
    const root = workspace(t);
    const [owner, p, q] = await Promise.all([
      connect(t, root, phase), connect(t, root, "race"), connect(t, root, "race"),
    ]);
    const first = request();
    // The success receipt can win the race with the terminal-sync crash.
    const result = await owner("submit", first).catch(error => {
      assert.match(error.message, /closed|connection|transport/i);
      return null;
    });
    if (result) assert.equal(result.status, "pending");
    await until(async () => {
      try { await owner("stats"); return false; } catch { return true; }
    });
    const before = readRows(readFileSync(route(root).journal));
    const id = before[1].exchange_id;
    assert.equal(before.at(-1).record_type, phase === "before-marker" ? "exchange" : "exchange_acceptance");
    const ref = attemptReference(first);
    const visible = await p("recover", ref);
    if (phase === "before-launch") assert.equal(visible.error, "ATTEMPT_UNAVAILABLE");
    else {
      assert.equal(visible.status, "pending");
      assert.equal(visible.exchange_id, id);
    }
    assert.deepEqual(lines(root, "winners"), []);
    const attempts = [p("submit", first), q("submit", first)];
    try {
      const loser = await Promise.race(attempts);
      if (phase === "before-launch") assert.equal(loser.error, "OWNER_BUSY");
      else assert.equal(loser.status, "pending");
      assert.equal(lines(root, "winners").length, 1);
    } finally {
      writeFileSync(join(root, "release"), "released");
    }
    const responses = await Promise.all(attempts);
    const expected = phase === "before-marker" ? "completed" : "interrupted";
    assert.equal(responses.filter(r => r.status === expected && r.exchange_id === id).length, 1);
    assert.equal(lines(root, "winners").length, 1);
    const again = await p("submit", first);
    assert.equal(again.status, expected);
    assert.equal(again.exchange_id, id);
    assert.deepEqual(await q("recover", ref), again);
    if (expected === "interrupted") {
      assert.equal(again.failure_code, "WRITER_RECOVERY");
      assert.equal(again.native_stop_confirmed, false);
    }
    assert.deepEqual(lines(root), phase === "before-launch" ? [] : [id]);
    const rows = readPublished(root).rows();
    assert.equal(rows.length, 4);
    assert.equal(rows[3].recovered, true);
    assert.equal(rows[2].status, expected);
  });
}

test("lost reply: a peer recovers by operation without the prompt or exchange ID", async t => {
  const root = workspace(t);
  const [p, q] = await Promise.all([connect(t, root, "pause"), connect(t, root)]);
  const first = request();
  const ref = attemptReference(first);
  const { credential } = ref;
  const wrongSecret = { key: credential.key, secret: request().credential.secret };
  const unknownKey = { key: request().credential.key, secret: credential.secret };
  const abort = new AbortController();
  const lost = assert.rejects(p("drop", first, abort.signal), /abort|cancel/i);
  await until(async () => (await p("stats")).probes === 1);

  const unavailable = await q("recover", ref);
  assert.equal(unavailable.error, "ATTEMPT_UNAVAILABLE");
  assert.ok(typeof unavailable.message === "string" && unavailable.message.length > 0);
  assert.deepEqual(await q("recover", { operation: "submit", credential: wrongSecret }), unavailable);
  assert.deepEqual(await q("recover", { operation: "submit", credential: unknownKey }), unavailable);
  assert.deepEqual(await q("recover", { operation: "invalid", credential }), unavailable);
  assert.deepEqual(await q("recover", { credential }), unavailable);
  assert.deepEqual(await q("stats"), { probes: 0, launches: 0, admissions: 0 });

  await p("ready");
  await until(async () => (await p("stats")).admissions === 1);
  abort.abort();
  await lost;

  const pending = await q("recover", ref);
  assert.equal(pending.status, "pending");
  assert.equal(typeof pending.exchange_id, "string");
  assert.deepEqual(await q("inspect", { id: pending.exchange_id, credential }), pending);
  assert.deepEqual(await q("recover", { operation: "submit", credential: wrongSecret }), unavailable);
  assert.deepEqual(await q("recover", { operation: "submit", credential: unknownKey }), unavailable);
  assert.deepEqual(await q("recover", { operation: "continue", credential }), unavailable);
  assert.deepEqual(await q("recover", { operation: "invalid", credential }), unavailable);
  assert.deepEqual(await q("recover", { credential }), unavailable);
  assert.deepEqual(await p("stats"), { probes: 1, launches: 1, admissions: 1 });
  assert.deepEqual(await q("stats"), { probes: 0, launches: 0, admissions: 0 });
  assert.deepEqual(lines(root), [pending.exchange_id]);

  const waiting = q("wait", { id: pending.exchange_id, credential, ms: 5000 });
  await p("finish");
  const done = await waiting;
  assert.equal(done.status, "completed");
  assert.equal(done.exchange_id, pending.exchange_id);
  assert.deepEqual(await q("recover", ref), done);
  assert.deepEqual(await q("inspect", { id: done.exchange_id, credential }), done);
  assert.deepEqual(lines(root), [done.exchange_id]);

  const { workspace_id, ledger_id } = route(root);
  const address = { workspace_id, ledger_id, exchange_id: done.exchange_id, selector: "prompt" };
  const follow = { ...request("C", "Is finding 11 still reachable?"), credential: first.credential };
  Object.assign(follow.intent, { operation: "continue", assignment_id: done.assignment_id,
    citations: [{ relation: "challenges", target: address, target_sha256: first.intent.prompt.sha256 }] });
  const second = await q("submit", follow);
  assert.equal(second.assignment_id, done.assignment_id);
  assert.equal(second.status, "pending");
  assert.notEqual(second.exchange_id, done.exchange_id);
  const continued = await p("wait", { id: second.exchange_id, credential, ms: 5000 });
  assert.equal(continued.status, "completed");
  assert.equal(continued.exchange_id, second.exchange_id);

  for (const client of [p, q]) {
    assert.deepEqual(await client("recover", ref), done);
    assert.deepEqual(await client("recover", attemptReference(follow)), continued);
  }
  assert.deepEqual(await p("inspect", { id: continued.exchange_id, credential }), continued);
  assert.deepEqual(await p("recover", { operation: "continue", credential: wrongSecret }), unavailable);
  assert.deepEqual(await p("recover", { operation: "continue", credential: unknownKey }), unavailable);
  assert.deepEqual(lines(root), [done.exchange_id, continued.exchange_id]);
  assert.deepEqual(await p("stats"), { probes: 1, launches: 1, admissions: 1 });
  assert.deepEqual(await q("stats"), { probes: 1, launches: 1, admissions: 1 });
});
