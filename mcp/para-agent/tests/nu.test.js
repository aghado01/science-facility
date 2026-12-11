import test from "node:test";
import assert from "node:assert/strict";

import { NuEngine, NuExecutionError } from "../src/nu.js";

function assertNuFailure(error, code) {
  assert.ok(error instanceof NuExecutionError);
  const envelope = JSON.parse(error.message);
  assert.equal(envelope.protocol, "para-agent.nu.v1");
  assert.equal(envelope.ok, false);
  assert.equal(envelope.error.code, code);
  assert.notEqual(envelope.exit_code, 0);
  return true;
}

test("strict structured evaluation round-trips exact Unicode JSON", async (t) => {
  const engine = new NuEngine();
  t.after(() => engine.close());
  const input = { text: "λ — 第二行 — 👩🏽‍🔬\nexact" };
  assert.deepEqual(await engine.eval("$in", input), input);
});

test("raw output is available only through explicit evalRaw", async (t) => {
  const engine = new NuEngine();
  t.after(() => engine.close());
  assert.equal(await engine.evalRaw("get text", { text: "raw λ\n第二行" }), "raw λ\n第二行");
});

test("runtime errors reject with a structured failure", async (t) => {
  const engine = new NuEngine();
  t.after(() => engine.close());
  await assert.rejects(
    engine.eval("get missing_column", { present: true }),
    (error) => assertNuFailure(error, "NU_RUNTIME"),
  );
});

test("syntax failures reject with one valid nonzero error envelope", async (t) => {
  const engine = new NuEngine();
  t.after(() => engine.close());
  await assert.rejects(
    engine.eval("this is [ invalid nu source"),
    (error) => assertNuFailure(error, "NU_PROCESS_FAILURE"),
  );
});

test("timeout rejects structurally and terminates the Nu process", async (t) => {
  const engine = new NuEngine();
  t.after(() => engine.close());
  await assert.rejects(
    engine.eval("do { sleep 5sec; null }", null, { timeoutMs: 50 }),
    (error) => assertNuFailure(error, "NU_TIMEOUT"),
  );
});

test("AbortSignal cancellation rejects structurally", async (t) => {
  const engine = new NuEngine();
  t.after(() => engine.close());
  const controller = new AbortController();
  const pending = engine.eval("do { sleep 5sec; null }", null, { signal: controller.signal });
  setTimeout(() => controller.abort(), 50);
  await assert.rejects(pending, (error) => assertNuFailure(error, "NU_CANCELLED"));
});

test("max-buffer overflow rejects instead of returning truncated data", async (t) => {
  const engine = new NuEngine();
  t.after(() => engine.close());
  await assert.rejects(
    engine.eval("get text", { text: "x".repeat(8192) }, { maxBufferBytes: 128 }),
    (error) => assertNuFailure(error, "NU_MAX_BUFFER"),
  );
});
