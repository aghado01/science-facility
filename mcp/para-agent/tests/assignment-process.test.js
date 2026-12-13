import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { importDependency } from "../src/node-modules.ts";
import { readPublished, readRows, route } from "../src/v3/snapshot.ts";
import { request, workspace } from "./support/assignment-fixture.js";

const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = await importDependency("@modelcontextprotocol/sdk/client/stdio.js");
const peer = fileURLToPath(new URL("./support/assignment-mcp.js", import.meta.url));

async function connect(t, root, mode = "normal") {
  const client = new Client({ name: "admission-test", version: "1" });
  const transport = new StdioClientTransport({ command: process.execPath, args: [peer, root, mode],
    env: { ...process.env }, stderr: "pipe" });
  let diagnostics = "";
  transport.stderr.on("data", data => diagnostics += data);
  t.after(async () => { await client.close(); });
  try {
    await client.connect(transport);
  } catch (error) {
    throw new Error(diagnostics || error.message, { cause: error });
  }
  return async (op, data = {}, signal) => {
    const answer = await client.callTool({ name: "exercise", arguments: { op, args: JSON.stringify(data) } },
      undefined, { timeout: 20000, signal });
    assert.ok(!answer.isError, answer.content[0]?.text);
    return JSON.parse(answer.content[0].text);
  };
}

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
    assert.equal(readPublished(root).summary(id)?.status, phase === "before-launch" ? undefined : "pending");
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
    if (expected === "interrupted") assert.equal(again.native_stop_confirmed, false);
    assert.deepEqual(lines(root), phase === "before-launch" ? [] : [id]);
    const rows = readPublished(root).rows();
    assert.equal(rows.length, 4);
    assert.equal(rows[3].recovered, true);
    assert.equal(rows[2].status, expected);
  });
}
