import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ProcessNativeClient } from "../src/native-client.ts";

const fixture = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "support",
  "native-client-child.mjs",
);

function childArgs(mode) {
  return [fixture, mode];
}

test("invalid JS requests and pre-aborted calls never start a child", async t => {
  const client = new ProcessNativeClient();
  t.after(() => client.close());
  const base = { executable: process.execPath, args: childArgs("echo") };
  await assert.rejects(client.run(base), /prompt must be a string/);
  await assert.rejects(client.run({ ...base, promptBytes: "wrong" }), /Buffer/);
  await assert.rejects(client.run({ ...base, prompt: "", env: { KEY: undefined } }), /env.KEY/);
  const result = await client.run({ ...base, prompt: "π", signal: AbortSignal.abort() });
  assert.equal(result.outcome, "cancelled");
  assert.equal(result.spawned, false);
  assert.equal(result.termination.closed, null);
  assert.deepEqual(result.prompt, { bytes: 2, writeCompleted: false });
  assert.deepEqual(result.stdout, Buffer.alloc(0));
  assert.equal(client.children.size, 0);
});

test("an externally controlled turn bypasses the process default and remains cancellable", async t => {
  const client = new ProcessNativeClient({ defaultTimeoutMs: 1 });
  t.after(() => client.close());
  const opts = { executable: process.execPath, args: childArgs("echo"), prompt: "token", timeoutMs: null };
  const finished = await client.run(opts);
  assert.equal(finished.stdout.toString(), "token");
  assert.ok(finished.ok);
  const controller = new AbortController();
  const cancelled = await client.run({ ...opts, args: childArgs("separate"), signal: controller.signal,
    onStdout: () => controller.abort() });
  assert.equal(cancelled.outcome, "cancelled");
  assert.equal(cancelled.termination.closed, true);
});

test("a non-Error thrown by a stream consumer preserves the failure and stop observation", async t => {
  const client = new ProcessNativeClient();
  t.after(() => client.close());
  const result = await client.run({
    executable: process.execPath, args: childArgs("echo"), prompt: "reply",
    onStdout() { throw "consumer stopped"; },
  });
  assert.equal(result.outcome, "callback_failed");
  assert.equal(result.termination.reason, "callback_failed");
  assert.equal(result.termination.closed, true);
  assert.deepEqual(result.error, { name: "Error", code: null, message: "consumer stopped" });
});

test("writes exact hostile multiline Unicode prompt bytes without an implicit newline", async (t) => {
  const client = new ProcessNativeClient();
  t.after(() => client.close());
  const prompt = "first line\n'\"`$()|;&<>\nλ 第二行 👩🏽‍🔬\u0000tail";
  const expected = Buffer.from(prompt, "utf8");
  const observed = [];

  const result = await client.run({
    executable: process.execPath,
    args: childArgs("echo"),
    prompt,
    onStdout: (chunk, meta) => observed.push({ chunk, meta }),
  });

  assert.equal(result.outcome, "completed");
  assert.equal(result.ok, true);
  assert.equal(result.prompt.writeCompleted, true);
  assert.match(result.prompt.writeCompletedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(result.prompt.bytes, expected.length);
  assert.deepEqual(result.stdout, expected);
  assert.deepEqual(Buffer.concat(observed.map((item) => item.chunk)), expected);
  assert.equal(result.stderr.length, 0);
});

test("streams stdout and stderr separately with one monotonic observation order", async (t) => {
  const client = new ProcessNativeClient();
  t.after(() => client.close());
  const observations = [];
  const result = await client.run({
    executable: process.execPath,
    args: childArgs("separate"),
    prompt: "",
    onStdout: (chunk, meta) => observations.push({ bytes: chunk, ...meta }),
    onStderr: (chunk, meta) => observations.push({ bytes: chunk, ...meta }),
  });

  assert.equal(result.outcome, "completed");
  assert.equal(result.stdout.toString("utf8"), "stdout-onestdout-two");
  assert.equal(result.stderr.toString("utf8"), "stderr-one");
  assert.deepEqual(observations.map((item) => item.index), observations.map((_, index) => index));
  assert.ok(observations.every((item) => Buffer.isBuffer(item.bytes)));
  assert.equal(result.output.observations, observations.length);
});

test("reports a nonzero exit without merging stderr into stdout", async (t) => {
  const client = new ProcessNativeClient();
  t.after(() => client.close());
  const result = await client.run({
    executable: process.execPath,
    args: childArgs("nonzero"),
    prompt: "request",
  });

  assert.equal(result.ok, false);
  assert.equal(result.outcome, "nonzero");
  assert.equal(result.exitCode, 23);
  assert.equal(result.stdout.toString("utf8"), "partial-output");
  assert.equal(result.stderr.toString("utf8"), "native-failure");
  assert.equal(result.termination.requested, false);
  assert.equal(result.termination.closed, true);
});

test("reports spawn failure as a transport outcome", async (t) => {
  const client = new ProcessNativeClient();
  t.after(() => client.close());
  const result = await client.run({
    executable: path.join(path.dirname(fixture), "definitely-not-an-executable"),
    args: [],
    prompt: "request",
  });

  assert.equal(result.ok, false);
  assert.equal(result.outcome, "spawn_failed");
  assert.equal(result.spawned, false);
  assert.equal(result.prompt.writeCompleted, false);
  assert.ok(result.error?.message);
});

test("times out, terminates, and confirms child close", async (t) => {
  const client = new ProcessNativeClient({ terminationGraceMs: 250 });
  t.after(() => client.close());
  const result = await client.run({
    executable: process.execPath,
    args: childArgs("hang"),
    prompt: "request",
    timeoutMs: 75,
  });

  assert.equal(result.outcome, "timeout");
  assert.equal(result.termination.requested, true);
  assert.equal(result.termination.reason, "timeout");
  assert.equal(result.termination.closedAfterRequest, true);
});

test("AbortSignal cancellation terminates and confirms child close", async (t) => {
  const client = new ProcessNativeClient({ terminationGraceMs: 250 });
  t.after(() => client.close());
  const controller = new AbortController();
  const pending = client.run({
    executable: process.execPath,
    args: childArgs("hang"),
    prompt: "request",
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 75);
  const result = await pending;

  assert.equal(result.outcome, "cancelled");
  assert.equal(result.termination.requested, true);
  assert.equal(result.termination.reason, "cancelled");
  assert.equal(result.termination.closedAfterRequest, true);
});

test("combined output bound terminates and returns only the bounded prefix", async (t) => {
  const client = new ProcessNativeClient({ maxBufferBytes: 512, terminationGraceMs: 250 });
  t.after(() => client.close());
  const result = await client.run({
    executable: process.execPath,
    args: childArgs("flood"),
    prompt: "request",
  });

  assert.equal(result.outcome, "max_buffer");
  assert.equal(result.output.maxBufferBytes, 512);
  assert.equal(result.output.capturedBytes, 512);
  assert.ok(result.stdout.length + result.stderr.length <= 512);
  assert.equal(result.output.truncated, true);
  assert.equal(result.termination.requested, true);
  assert.equal(result.termination.closedAfterRequest, true);
});

test("rejects ill-formed Unicode rather than changing prompt bytes", async (t) => {
  const client = new ProcessNativeClient();
  t.after(() => client.close());
  await assert.rejects(
    client.run({ executable: process.execPath, args: childArgs("echo"), prompt: "\ud800" }),
    /well-formed Unicode/,
  );
});

test("runPlan executes a finalized plan with verbatim environment and no ambient process.env merge", async (t) => {
  const client = new ProcessNativeClient();
  t.after(() => client.close());
  const sentinelKey = `PARA_AMBIENT_LEAK_${process.pid}_${Date.now()}`;
  process.env[sentinelKey] = "ambient-secret-must-not-leak";
  t.after(() => {
    delete process.env[sentinelKey];
  });

  const payload = Buffer.from("plan-stdin-payload", "utf8");
  const plan = {
    plan_version: 1,
    exchange_id: "xid-plan-env-test",
    executable: process.execPath,
    argv: [
      "-e",
      `const fs = require("node:fs"); const stdin = fs.readFileSync(0, "utf8"); process.stdout.write(JSON.stringify({ stdin, hasSentinel: Object.hasOwn(process.env, ${JSON.stringify(sentinelKey)}), explicit: process.env.PARA_EXPLICIT ?? null }));`,
    ],
    cwd: process.cwd(),
    environment: {
      ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
      ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
      PARA_EXPLICIT: "verbatim-only",
    },
    backend: { kind: "process" },
    stdio: { prompt: "stdin", semantic: "stdout", diagnostic: "stderr" },
    prompt: {
      kind: "stdin_utf8",
      bytes: payload.length,
      sha256: "a".repeat(64),
      readBytes: () => Buffer.from(payload),
    },
  };

  const result = await client.runPlan(plan);
  assert.equal(result.ok, true);
  const parsed = JSON.parse(result.stdout.toString("utf8"));
  assert.equal(parsed.stdin, "plan-stdin-payload");
  assert.equal(parsed.hasSentinel, false, "ambient process.env must never be merged into plan.environment");
  assert.equal(parsed.explicit, "verbatim-only");
});
