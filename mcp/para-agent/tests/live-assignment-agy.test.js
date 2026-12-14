import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, constants, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { workspace } from "./support/assignment-fixture.js";
import { connectLive } from "./support/live-server.js";
import { route } from "../src/v3/snapshot.ts";

const hash = s => createHash("sha256").update(s).digest("hex");
const binary = name => execFileSync("where.exe", [name], { encoding: "utf8" }).trim().split(/\r?\n/)[0];
const send = (client, name, args) => client.callTool({ name, arguments: args });
async function call(client, name, args) {
  const r = await send(client, name, args);
  assert.notEqual(r.isError, true, r.content[0].text);
  return r.structuredContent;
}
async function rejected(client, args, code) {
  const r = await send(client, "assignment_submit", args);
  assert.equal(r.isError, true);
  assert.equal(JSON.parse(r.content[0].text).code, code);
}

test("AGY resumes the named history across MCP restarts and recalls a label absent from the follow-up",
  { skip: process.platform !== "win32" }, async t => {
    const root = workspace(t);
    const label = randomBytes(12).toString("hex");
    const question = "Reply only with the 24-character trial label from my earlier message in this conversation. If there was none, reply only NONE. Do not use tools.";
    const env = { PARA_ASSIGNMENT_CLAUDE: "offline", PARA_ASSIGNMENT_AGY: binary("agy.exe"),
      PARA_ASSIGNMENT_SENDER: "test-host", PARA_ASSIGNMENT_RESUME: "agy" };
    const connect = async overrides => {
      const client = await connectLive("agy-recall", root, { ...env, ...overrides });
      t.after(() => client.close());
      return client;
    };
    const list = async client => (await call(client, "assignment_read", { query: { op: "list" } })).result.items;
    const body = async (client, exchange_id, selector) =>
      (await call(client, "assignment_read", { query: { op: "read", exchange_id, selector, maxBytes: 4096 } })).result.text;
    const packet = async (client, fields) => ({
      ...await call(client, "assignment_prepare", { operation: fields.resume_from ? "continue" : "submit" }),
      reviewer: "agy", question, evidence: "", ...fields,
    });
    const run = async (client, args) => {
      let r = await call(client, "assignment_submit", args);
      const deadline = Date.now() + 195000;
      while (r.status === "pending" && Date.now() < deadline) {
        r = await call(client, "assignment_status", { attempt: args.attempt, wait_ms: 15000 });
      }
      assert.equal(r.status, "completed", JSON.stringify(r));
      return r;
    };
    const first = await connect();
    const seed = await run(first, await packet(first, {
      question: "Remember the supplied trial label for later in this conversation. Reply only READY. No tools.",
      evidence: label,
    }));
    assert.equal((await body(first, seed.exchange_id, "reply")).trim(), "READY");
    assert.equal((await list(first))[0].session_relation, "fresh");
    await first.close();

    const next = await connect();
    const control = await run(next, await packet(next, {}));
    assert.equal((await body(next, control.exchange_id, "reply")).trim(), "NONE");
    const follow = await packet(next, { resume_from: seed.exchange_id });
    const resumed = await run(next, follow);
    assert.equal(resumed.assignment_id, seed.assignment_id);
    assert.notEqual(control.assignment_id, seed.assignment_id);
    await next.close();

    const reader = await connect({ PARA_ASSIGNMENT_AGY: "offline" });
    assert.deepEqual(await call(reader, "assignment_submit", follow), resumed);
    const items = await list(reader);
    assert.equal(items.length, 3);
    const [a, b, c] = items;
    assert.deepEqual(items.map(x => x.session_relation), ["fresh", "fresh", "resume_observed"]);
    assert.ok(items.every(x => x.observed_model === "gemini-4-neon-high" && x.native_session.turn_id === null));
    assert.equal(c.expected_head, a.exchange_id);
    assert.equal(a.native_session.conversation_id, c.native_session.conversation_id);
    assert.notEqual(a.native_session.conversation_id, b.native_session.conversation_id);
    assert.equal(c.native_session.steps.input, a.native_session.steps.response + 1);
    assert.equal(c.expected_input_step, c.native_session.steps.input);
    assert.equal(b.prompt_sha256, c.prompt_sha256);
    const prompt = await body(reader, c.exchange_id, "prompt");
    assert.ok(!prompt.includes(label));
    assert.equal(prompt, await body(reader, b.exchange_id, "prompt"));
    assert.equal(hash((await body(reader, c.exchange_id, "reply")).trim()), hash(label));
    const output = await call(reader, "assignment_export", {});
    const markdown = readFileSync(output.path, "utf8");
    assert.match(markdown, /Native resume observed/);
    assert.equal(new Set(markdown.match(/@gemini\/gemini-4-neon-high#[a-f0-9]+/g)).size, 2);
    await reader.close();

    const verifier = await connect();
    await rejected(verifier, await packet(verifier, { resume_from: seed.exchange_id }), "HEAD_ADVANCED");
    assert.equal((await list(verifier)).length, 3);
    await verifier.close();
    const evidence = process.env.PARA_AGY_REPLAY_DIR;
    if (evidence) {
      mkdirSync(evidence);
      copyFileSync(route(root).journal, join(evidence, "transcript.jsonl"), constants.COPYFILE_EXCL);
      copyFileSync(output.path, join(evidence, "transcript.md"), constants.COPYFILE_EXCL);
    }
    console.log("PARA_LIVE_EVIDENCE", JSON.stringify({ prompt_sha256: c.prompt_sha256, recalled: true,
      control: "NONE", replayed_offline: true, stale_rejected: true, markdown: output.sha256,
      exchanges: items.map(x => ({ id: x.exchange_id, relation: x.session_relation,
        steps: x.native_session.steps, usage: x.usage })) }));
  });
