import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { ProcessNativeClient } from "../src/native-client.ts";
import { CODEX_MODEL, CODEX_VERSION, codexPacket } from "../src/v3/codex.ts";
import { codexUsage } from "../src/v3/codex-profile.ts";
import { request, workspace } from "./support/assignment-fixture.js";

const cwd = realpathSync.native(process.cwd());
const thread = randomUUID(), turn = randomUUID(), prev = randomUUID();
const text = "Check 🧪 and return one answer.";
const stats = { thread_id: thread, turn_id: turn, model: CODEX_MODEL,
  turn_token_usage: { input_tokens: 19, output_tokens: 2, cached_input_tokens: 3 } };
const echo = { type: "userMessage", content: [{ type: "text", text }] };
const final = { type: "agentMessage", phase: "final_answer", text: "Done 🧪" };
const settings = { cwd, model: CODEX_MODEL, reasoningEffort: "medium", approvalPolicy: "never",
  sandbox: { type: "readOnly", networkAccess: false },
  thread: { id: thread, path: "rollout", cwd, cliVersion: CODEX_VERSION, ephemeral: false } };

function fixture({ resume = false, usage = () => stats } = {}) {
  const a = { ...request("codex-cli", text).intent, native_lease_generation: "w", writer_generation: "w" };
  if (resume) a.continuation = { mode: "native_resume", expected_head: "exchange", conversation_id: thread,
    store_id: "local", expected_turn_id: prev };
  const { dialog, observe } = codexPacket(a, cwd, { home: cwd, store: "local", usage });
  const calls = [], prompts = [];
  let ended = false;
  dialog.start({ send(bytes, prompt) {
    const msg = JSON.parse(bytes);
    calls.push(msg);
    if (prompt) prompts.push(msg);
  }, end() { ended = true; } });
  const frame = value => {
    const data = Buffer.from(JSON.stringify(value) + "\n");
    // Includes cuts inside UTF-8 scalars and JSON tokens.
    for (let i = 0; i < data.length; i += 2) dialog.receive(data.subarray(i, i + 2));
  };
  const reply = (id, result) => frame({ id, result });
  const event = (method, detail) => frame({ method, params: { threadId: thread, ...detail } });
  const item = payload => event("item/completed", { turnId: turn, item: payload });
  const finish = (status = "completed") => event("turn/completed", { turn: { id: turn, status } });
  const project = () => observe({ stdout: dialog.trace(), relativeRef: "traces/x", executionId: "x",
    emittedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:00:01Z" });
  const init = () => {
    reply(1, { codexHome: cwd });
    reply(2, { config: { mcp_servers: { nested: { command: "CANARY" } }, plugins: { extra: {} } } });
  };
  const start = () => {
    init();
    reply(3, settings);
    if (resume) reply(4, { data: [{ id: prev, status: "completed" }] });
    reply(5, { data: [{ runtimeStatus: "disabled", tools: {} }] });
    reply(6, { turn: { id: turn } });
    event("turn/started", { turn: { id: turn, status: "inProgress" } });
  };
  return { calls, prompts, dialog, frame, reply, event, item, finish, project, init, start, ended: () => ended };
}

test("Codex correlates the sole terminal answer and exact turn usage across arbitrary chunk boundaries", () => {
  for (const resume of [false, true]) {
    const f = fixture({ resume });
    f.start();
    assert.deepEqual(f.calls.map(m => m.method), ["initialize", "initialized", "config/read",
      ...(resume ? ["thread/resume", "thread/turns/list"] : ["thread/start"]), "mcpServerStatus/list", "turn/start"]);
    assert.deepEqual(f.calls[3].params.config.mcp_servers, { nested: { enabled: false } });
    assert.equal(f.prompts.length, 1);
    assert.equal(f.prompts[0].params.input[0].text, text);
    assert.ok(!JSON.stringify(f.calls.slice(0, -1)).includes(text));
    f.item(echo);
    f.event("item/agentMessage/delta", { delta: "CANARY" });
    f.item({ type: "reasoning", text: "CANARY" });
    f.item({ ...final, phase: "commentary", text: "CANARY" });
    f.item(final);
    f.finish();
    assert.equal(f.ended(), true);
    const o = f.project();
    assert.equal(o.status, "completed");
    assert.equal(o.session_relation, resume ? "resume_observed" : "fresh");
    assert.equal(o.native.conversation_id, thread);
    assert.equal(o.native.turn_id, turn);
    assert.equal(o.model.id, CODEX_MODEL);
    assert.deepEqual(o.usage.tokens, { input: 19, output: 2, cache_read: 3 });
    assert.equal(o.usage.scope, "codex_turn");
    assert.deepEqual(o.records.map(r => r.text), [final.text]);
    assert.equal(o.trace.complete, false);
    const trace = f.dialog.trace().toString();
    assert.ok(!trace.includes("CANARY"));
    const rows = trace.trim().split("\n").map(s => JSON.parse(s));
    assert.equal(rows.length, o.trace.raw.frame_count);
    assert.deepEqual(rows.find(r => r.method === "turn/completed").params,
      { threadId: thread, turn: { id: turn, status: "completed" } });
    assert.deepEqual(rows[o.usage.source.frame_index], stats);
    assert.deepEqual(rows[o.records[0].source.frame_index].params.item, final);
  }
});

test("Codex refuses drifted settings, wrong native head and active services before prompt delivery", () => {
  for (const [code, action] of [
    ["CODEX_PROFILE", f => f.reply(3, { ...settings, model: "other" })],
    ["CODEX_PROFILE", f => f.reply(3, { ...settings, sandbox: { type: "workspaceWrite" } })],
    ["CODEX_THREAD", f => f.reply(3, { ...settings, thread: { ...settings.thread, id: randomUUID() } })],
    ["CODEX_HEAD_DIVERGED", f => { f.reply(3, settings); f.reply(4, { data: [{ id: turn, status: "completed" }] }); }],
    ["CODEX_HEAD_DIVERGED", f => { f.reply(3, settings); f.reply(4, { data: [{ id: prev, status: "failed" }] }); }],
    ["CODEX_MCP_ACTIVE", f => { f.reply(3, settings); f.reply(4, { data: [{ id: prev, status: "completed" }] });
      f.reply(5, { data: [{ runtimeStatus: "ready", tools: {} }] }); }],
    ["CODEX_PROTOCOL", f => f.reply(6, { turn: { id: turn } })],
  ]) {
    const f = fixture({ resume: true });
    f.init();
    assert.throws(() => action(f), { code });
    assert.equal(f.prompts.length, 0);
  }
});

test("Codex rejects interleaved events, duplicate finals, tool use, incomplete and rerouted turns", () => {
  for (const [code, action] of [
    ["CODEX_INPUT", f => f.item({ ...echo, content: [] })],
    ["CODEX_THREAD", f => f.event("item/completed", { threadId: prev, turnId: turn, item: echo })],
    ["CODEX_TURN", f => f.event("item/completed", { turnId: prev, item: echo })],
    ["CODEX_TOOL_REQUEST", f => f.frame({ id: 77, method: "item/commandExecution/requestApproval" })],
    ["CODEX_TOOL_EVENT", f => f.item({ type: "commandExecution" })],
    ["CODEX_TURN_ERROR", f => f.event("model/rerouted", {})],
    ["CODEX_FINAL", f => f.item(final)],
    ["CODEX_FINAL", f => { f.item(echo); f.item(final); f.item(final); }],
    ["CODEX_INCOMPLETE", f => { f.item(echo); f.item(final); f.finish("failed"); }],
    ["CODEX_INCOMPLETE", f => { f.item(echo); f.item(final); f.project(); }],
    ["CODEX_INCOMPLETE", f => { f.item(echo); f.finish(); }],
  ]) {
    const f = fixture();
    f.start();
    assert.throws(() => action(f), { code });
  }
});

test("a configured model cannot substitute for execution telemetry", () => {
  for (const value of [undefined, { ...stats, model: "other" }, { ...stats, turn_id: prev }, { ...stats, thread_id: prev }]) {
    const f = fixture({ usage: () => value });
    f.start(); f.item(echo); f.item(final); f.finish();
    assert.throws(f.project, { code: "CODEX_MODEL_UNVERIFIED" });
  }
});

test("rollout evidence is confined to the named thread in this Codex home", t => {
  const root = workspace(t);
  const sessions = join(root, "sessions");
  mkdirSync(sessions);
  const name = "rollout-" + thread + ".jsonl";
  const data = [{ ...stats, private: "CANARY" }, { ...stats, turn_id: prev },
    { ...stats, thread_id: prev }].map(payload => JSON.stringify({ type: "token_usage_record", payload })).join("\n");
  for (const dir of [root, sessions]) writeFileSync(join(dir, name), data);
  assert.deepEqual(codexUsage(root, join(sessions, name), thread, turn), stats);
  assert.equal(codexUsage(root, join(root, name), thread, turn), undefined);
  assert.equal(codexUsage(root, join(sessions, name), prev, turn), undefined);
  assert.equal(codexUsage(root, join(sessions, name), thread, randomUUID()), undefined);
});

test("a failed native handshake records no prompt write", async () => {
  const client = new ProcessNativeClient();
  const result = await client.run({ executable: process.execPath, cwd, env: process.env, timeoutMs: 5000,
    args: ["-e", "process.stdin.once('data', () => process.stdout.write('refused'))"], prompt: text,
    dialog: { start: port => port.send(Buffer.from("hello")), receive() { throw new Error("refused"); } } });
  assert.equal(result.outcome, "callback_failed");
  assert.equal(result.prompt.writeCompleted, false);
  assert.equal(result.termination.closed, true);
});
