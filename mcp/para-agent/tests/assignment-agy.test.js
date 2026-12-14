import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ProcessNativeClient } from "../src/native-client.ts";
import { deferredAgyProfile } from "../src/v3/agy-profile.ts";
import { prepareCapability } from "../src/v3/protocol.ts";
import { reviewRequest } from "../src/v3/review.ts";
import { AssignmentService } from "../src/v3/service.ts";
import { readPublished } from "../src/v3/snapshot.ts";
import { request, workspace } from "./support/assignment-fixture.js";
import { AGY_MODEL, AGY_PROFILE, agyArgs, agyObservation } from "../src/v3/agy.ts";

const CONV = "fc620054-5e2f-4bf6-8cd1-0fc1cd78ae54";
const digest = (data) => createHash("sha256").update(data).digest("hex");

function makeAcceptance(overrides = {}) {
  const { intent } = request();
  return { ...intent, binding: { ...intent.binding, application_id: "agy", profile_id: AGY_PROFILE }, ...overrides };
}

function makeRun(stdout) {
  return {
    stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout, "utf8"),
    relativeRef: "traces/agy-1.ndjson",
    emittedAt: "2026-12-13T15:00:01.000Z",
    endedAt: "2026-12-13T15:00:02.000Z",
    executionId: "exec-1",
  };
}

function ndjson(frames) {
  return Buffer.from(`${frames.map((frame) => JSON.stringify(frame)).join("\n")}\n`, "utf8");
}

function validFrames(response = "PARA_AGY_OK 🧪\n") {
  return [
    {
      event: "init",
      conversation_id: CONV,
      init: {
        permission_mode: "strict",
        model: AGY_MODEL,
        internal_secret: "do-not-leak-init",
      },
    },
    {
      event: "step_update",
      step_update: {
        conversation_id: CONV,
        step_type: "user_input",
        state: "DONE",
        step_index: 0,
      },
    },
    {
      event: "step_update",
      step_update: {
        conversation_id: CONV,
        step_type: "thinking",
        state: "DONE",
        step_index: 1,
        thought: "private chain of thought",
      },
    },
    {
      event: "step_update",
      step_update: {
        conversation_id: CONV,
        step_type: "agent_response",
        state: "ACTIVE",
        step_index: 2,
        text_delta: "INTERMEDIATE_ONLY",
        thinking_delta: "hidden-delta",
        tool_calls: [],
      },
    },
    {
      event: "result",
      result: {
        conversation_id: CONV,
        status: "SUCCESS",
        response,
        private_payload: "do-not-leak-result",
      },
    },
  ];
}

function rejectsWith(fn, code) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof Error);
    if ("code" in err) assert.equal(err.code, code);
    else assert.match(err.message, new RegExp(code));
    return true;
  });
}

test("AGY constants and strict fixed args", () => {
  assert.equal(AGY_MODEL, "gemini-4-neon-high");
  assert.equal(AGY_PROFILE, "agy/1.5.30/gemini-4-neon-high/high/packet-v1");
  const args = agyArgs();
  assert.deepEqual(args, [
    "--model",
    "gemini-4-neon-high",
    "--effort",
    "high",
    "--output-format",
    "stream-json",
    "--sandbox",
    "--disable-slash-commands",
    '--settings={"toolPermission":"strict","agentMode":""}',
  ]);
  args.push("--resume");
  assert.equal(agyArgs().includes("--resume"), false);
});

test("agyObservation projects valid 1.5.30 stream without leaking thoughts or private payloads", () => {
  const a = makeAcceptance();
  const response = "PARA_AGY_OK 🧪\n";
  const stdout = ndjson(validFrames(response));
  const obs = agyObservation(a, makeRun(stdout));
  const replyBytes = Buffer.from(response, "utf8");
  const replySha = digest(replyBytes);

  assert.equal(obs.status, "completed");
  assert.equal(obs.exchange_end, "2026-12-13T15:00:02.000Z");
  assert.equal(obs.execution_generation, "exec-1");
  assert.equal(obs.native_stop_confirmed, true);
  assert.equal(obs.session_relation, "unverified");
  assert.deepEqual(obs.native, {
    store_id: null,
    conversation_id: CONV,
    turn_id: null,
    source: { kind: "receiver_native", trace_ref: "traces/agy-1.ndjson", frame_index: 4 },
  });
  assert.deepEqual(obs.model, {
    id: AGY_MODEL,
    source: { kind: "receiver_native", trace_ref: "traces/agy-1.ndjson", frame_index: 0 },
  });
  assert.deepEqual(obs.evidence, { before: { kind: "unknown" }, after: { kind: "unknown" }, tools: "unavailable" });
  assert.deepEqual(obs.delivery, {
    events: [{
      stage: "adapter_emitted",
      observed_at: "2026-12-13T15:00:01.000Z",
      evidence: { kind: "adapter_receipt", ref: a.prompt.sha256 },
    }],
  });
  assert.deepEqual(obs.trace, {
    complete: true,
    raw: {
      relative_ref: "traces/agy-1.ndjson",
      bytes: stdout.length,
      sha256: digest(stdout),
      frame_count: 5,
    },
    omissions: [],
  });
  assert.deepEqual(obs.records, [{
    _type: "response",
    record_id: "rec-exec-1",
    observed_at: "2026-12-13T15:00:02.000Z",
    source: { kind: "receiver_native", trace_ref: "traces/agy-1.ndjson", frame_index: 4 },
    phase: "final",
    text: response,
    content_sha256: replySha,
  }]);
  assert.deepEqual(obs.report, {
    selector: "reply",
    sha256: replySha,
    bytes: replyBytes.length,
    media_type: "text/markdown",
  });
  assert.deepEqual(obs.claims, []);

  const serialized = JSON.stringify(obs);
  for (const leaked of ["INTERMEDIATE_ONLY", "private chain of thought", "hidden-delta", "do-not-leak-init", "do-not-leak-result", "permission_mode"]) {
    assert.equal(serialized.includes(leaked), false);
  }
});

test("agyObservation honors report=none and reconstruction with unverified session_relation", () => {
  const a = makeAcceptance({
    report: "none",
    continuation: { mode: "reconstruction", predecessor_session_id: "prev-1" },
  });
  const obs = agyObservation(a, makeRun(ndjson([
    { event: "init", conversation_id: CONV, init: { model: AGY_MODEL } },
    { event: "result", result: { conversation_id: CONV, status: "SUCCESS", response: "OK" } },
  ])));
  assert.equal(obs.report, null);
  assert.equal(obs.session_relation, "unverified");
  assert.equal(obs.native?.store_id, null);
  assert.equal(obs.native?.turn_id, null);
});

test("usage retains reported AGY tokens and their source without filling gaps or summing categories", () => {
  const frames = validFrames();
  frames.at(-1).result.usage = { input_tokens: 4, output_tokens: 3, total_tokens: 7,
    cache_read_tokens: 0, thinking_tokens: -1, arbitrary: "private" };
  const obs = agyObservation(makeAcceptance(), makeRun(ndjson(frames)));
  assert.deepEqual(obs.usage, { scope: "agy_result", source: obs.native.source,
    tokens: { input: 4, output: 3, total: 7, cache_read: 0 } });
});

test("AGY rejects an unscoped native resume or an option-like target", () => {
  const a = makeAcceptance({
    continuation: { mode: "native_resume", store_id: "store-1", conversation_id: CONV },
  });
  rejectsWith(() => agyObservation(a, makeRun(ndjson(validFrames()))), "RESUME_UNKNOWN");
  rejectsWith(() => agyArgs(a), "RESUME_UNKNOWN");
  const spoof = leased(2);
  spoof.continuation.conversation_id = "--continue";
  rejectsWith(() => agyArgs(spoof), "RESUME_UNKNOWN");
});

function leased(input) {
  return makeAcceptance({ writer_generation: "g", native_lease_generation: "g",
    continuation: input === 0 ? { mode: "fresh" } : {
      mode: "native_resume", conversation_id: CONV, store_id: "S", expected_head: "prior", expected_input_step: input,
    } });
}

function stream(input, id = CONV) {
  const step = (step_index, step_type, state = "DONE") =>
    ({ event: "step_update", step_update: { conversation_id: id, step_index, step_type, state } });
  const end = input ? input + 2 : 1;
  return [
    { event: "init", conversation_id: id, init: { model: AGY_MODEL } },
    step(input, "user_input"),
    ...(input ? [step(input + 1, "system_message")] : []),
    step(end, "agent_response", "ACTIVE"),
    step(end, "agent_response"),
    { event: "result", result: { conversation_id: id, status: "SUCCESS", response: "Verified reply" } },
  ];
}

test("AGY scopes observed steps to one generation and one exact, gapless conversation", () => {
  const project = (a, frames) => agyObservation(a, makeRun(ndjson(frames)), "S");
  const fresh = project(leased(0), stream(0));
  assert.equal(fresh.session_relation, "fresh");
  assert.equal(fresh.native.turn_id, null);
  assert.deepEqual(fresh.native.steps, { input: 0, response: 1, input_frame: 1, response_frame: 3 });
  const a = leased(2);
  assert.deepEqual(agyArgs(a), [...agyArgs(), "--conversation", CONV]);
  const resumed = project(a, stream(2));
  assert.equal(resumed.session_relation, "resume_observed");
  assert.deepEqual(resumed.native.steps, { input: 2, response: 4, input_frame: 1, response_frame: 4 });
  const gap = stream(2), duplicate = stream(2), changed = stream(2), partial = stream(2);
  gap.splice(2, 1);
  duplicate[2].step_update.step_type = "user_input";
  changed[3].step_update.step_type = "system_message";
  partial[4].step_update.state = "ACTIVE";
  for (const events of [stream(0), stream(5), stream(2, "2631e2d6-8188-4728-8621-85a99aa82878"),
    gap, duplicate, changed, partial]) {
    const o = project(a, events);
    assert.equal(o.session_relation, "unverified");
    assert.equal(o.diagnostics[0].code, "AGY_CONTINUITY_UNVERIFIED");
    assert.equal(o.records[0].text, "Verified reply");
  }
  rejectsWith(() => project(a, stream(2).slice(0, -1)), "AGY_RESULT_COUNT");
  assert.equal(project(leased(0), stream(2)).session_relation, "unverified");
  assert.equal(project({ ...a, native_lease_generation: "other" }, stream(2)).session_relation, "unverified");
});

test("AGY origin survives handoff, excludes copied origins, rejects stale heads and stops after a skipped turn",
  { skip: process.platform !== "win32" }, async t => {
    const root = workspace(t), home = workspace(t), previous = process.env.USERPROFILE;
    t.after(() => { process.env.USERPROFILE = previous; });
    process.env.USERPROFILE = home;
    const db = join(home, ".gemini", "antigravity-cli", "conversations");
    mkdirSync(db, { recursive: true });
    writeFileSync(join(db, CONV + ".db"), "fixture");
    const inputs = [0, 2, 5, 10, 0];
    const calls = [];
    t.mock.method(ProcessNativeClient.prototype, "run", async ({ args }) => {
      if (args[0] === "--version") return { ok: true, stdout: Buffer.from("1.5.30\n") };
      const input = inputs[calls.length];
      calls.push(args);
      return { ok: true, termination: { closed: true }, prompt: { writeCompletedAt: new Date().toISOString() },
        timing: { endedAt: Date.now() }, output: { truncated: false }, stdout: ndjson(stream(input)) };
    });
    const service = dir => new AssignmentService(dir, deferredAgyProfile(dir, process.execPath));
    const packet = (dir, head) => reviewRequest(dir, { strength: "unknown" }, {
      reviewer: "agy", question: "Question", evidence: "", credential: prepareCapability(), resume_from: head,
    });
    const send = async (dir, q) => {
      const client = service(dir), receipt = await client.submit(q);
      return client.wait(receipt.exchange_id, q.credential, 5000);
    };
    const x = await send(root, packet(root));
    assert.equal(x.status, "completed");
    const follow = packet(root, x.exchange_id);
    const y = await send(root, follow);
    assert.equal(readPublished(root).summary(y.exchange_id).session_relation, "resume_observed");
    assert.deepEqual(await service(root).submit(follow), y);
    await assert.rejects(service(root).submit(packet(root, x.exchange_id)), { code: "HEAD_ADVANCED" });
    const altered = packet(root, y.exchange_id);
    altered.intent.continuation.expected_input_step++;
    await assert.rejects(service(root).submit(altered), { code: "RESUME_UNKNOWN" });
    // Quote the older report, but resume from the actual latest turn.
    const cited = reviewRequest(root, { strength: "unknown" }, {
      reviewer: "agy", question: "Revisit", evidence: "", credential: prepareCapability(), resume_from: y.exchange_id,
      challenge: { mode: "native_resume", exchange_id: x.exchange_id, start: 0, end: 8,
        sha256: readPublished(root).summary(x.exchange_id).report.sha256 },
    });
    assert.equal(cited.intent.continuation.expected_input_step, 5);
    assert.equal(cited.intent.citations[0].target.exchange_id, x.exchange_id);
    const quoted = await send(root, cited);
    assert.equal(readPublished(root).summary(quoted.exchange_id).session_relation, "resume_observed");
    const z = await send(root, packet(root, quoted.exchange_id));
    const observed = readPublished(root).summary(z.exchange_id);
    assert.equal(observed.session_relation, "unverified");
    assert.equal(observed.native.steps.input, 10);
    assert.ok(observed.report);
    assert.throws(() => packet(root, z.exchange_id), { code: "RESUME_UNKNOWN" });
    await assert.rejects(service(root).submit(packet(root, y.exchange_id)), { code: "HEAD_ADVANCED" });
    assert.deepEqual(calls, [agyArgs(), agyArgs(leased(2)), agyArgs(leased(5)), agyArgs(leased(8))]);
    const other = workspace(t);
    const alias = await send(other, packet(other));
    assert.equal(readPublished(other).summary(alias.exchange_id).session_relation, "unverified");
    assert.throws(() => packet(other, alias.exchange_id), { code: "RESUME_UNKNOWN" });
    assert.equal(calls.length, 5);
  });

test("agyObservation requires exact init.init.model", () => {
  const a = makeAcceptance();
  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    { event: "init", conversation_id: CONV, init: { permission_mode: "strict" } },
    { event: "result", result: { conversation_id: CONV, status: "SUCCESS", response: "OK" } },
  ]))), "AGY_MODEL_MISMATCH");

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    { event: "init", conversation_id: CONV, model: AGY_MODEL, init: { permission_mode: "strict" } },
    { event: "result", result: { conversation_id: CONV, status: "SUCCESS", response: "OK" } },
  ]))), "AGY_MODEL_MISMATCH");

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    { event: "init", conversation_id: CONV, init: { model: "gemini-3-pro" } },
    { event: "result", result: { conversation_id: CONV, status: "SUCCESS", response: "OK" } },
  ]))), "AGY_MODEL_MISMATCH");
});

test("agyObservation enforces init/result count, order, and SUCCESS status", () => {
  const a = makeAcceptance();
  const initFrame = { event: "init", conversation_id: CONV, init: { model: AGY_MODEL } };
  const stepFrame = { event: "step_update", step_update: { conversation_id: CONV, step_type: "user_input" } };
  const resultFrame = { event: "result", result: { conversation_id: CONV, status: "SUCCESS", response: "OK" } };

  rejectsWith(() => agyObservation(a, makeRun(ndjson([resultFrame]))), "AGY_INIT_COUNT");
  rejectsWith(() => agyObservation(a, makeRun(ndjson([initFrame, initFrame, resultFrame]))), "AGY_INIT_COUNT");
  rejectsWith(() => agyObservation(a, makeRun(ndjson([stepFrame, initFrame, resultFrame]))), "AGY_INIT_ORDER");
  rejectsWith(() => agyObservation(a, makeRun(ndjson([initFrame, stepFrame]))), "AGY_RESULT_COUNT");
  rejectsWith(() => agyObservation(a, makeRun(ndjson([initFrame, resultFrame, resultFrame]))), "AGY_RESULT_COUNT");
  rejectsWith(() => agyObservation(a, makeRun(ndjson([initFrame, resultFrame, stepFrame]))), "AGY_RESULT_ORDER");
  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    initFrame,
    { event: "result", result: { conversation_id: CONV, status: "ERROR", response: "failed" } },
  ]))), "AGY_RESULT_ERROR");
});

test("agyObservation requires one correlated nonempty conversation_id", () => {
  const a = makeAcceptance();
  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    { event: "init", conversation_id: "   ", init: { model: AGY_MODEL } },
    { event: "result", result: { conversation_id: "   ", status: "SUCCESS", response: "OK" } },
  ]))), "AGY_CONVERSATION_MISSING");

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    { event: "init", conversation_id: CONV, init: { model: AGY_MODEL } },
    { event: "result", result: { conversation_id: "other-conv", status: "SUCCESS", response: "OK" } },
  ]))), "AGY_CONVERSATION_MISMATCH");

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    { event: "init", conversation_id: CONV, init: { model: AGY_MODEL } },
    { event: "step_update", step_update: { conversation_id: "other-conv", step_type: "agent_response", text_delta: "x" } },
    { event: "result", result: { conversation_id: CONV, status: "SUCCESS", response: "OK" } },
  ]))), "AGY_CONVERSATION_MISMATCH");
});

test("agyObservation validates UTF-8, framing, and nonempty well-formed response", () => {
  const a = makeAcceptance();
  rejectsWith(() => agyObservation(a, makeRun(Buffer.from([0xff, 0xfe]))), "AGY_OUTPUT_ENCODING");
  rejectsWith(
    () => agyObservation(a, makeRun(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), ndjson(validFrames())]))),
    "AGY_FRAME_INVALID",
  );
  rejectsWith(() => agyObservation(a, makeRun("not-json\n")), "AGY_FRAME_INVALID");
  rejectsWith(() => agyObservation(a, makeRun(ndjson(validFrames("")))), "AGY_RESULT_EMPTY");

  const loneSurrogate = [
    JSON.stringify({ event: "init", conversation_id: CONV, init: { model: AGY_MODEL } }),
    `{"event":"result","result":{"conversation_id":"${CONV}","status":"SUCCESS","response":"bad \\uD800 text"}}`,
  ].join("\n");
  rejectsWith(() => agyObservation(a, makeRun(loneSurrogate)), "AGY_RESULT_TEXT");
});

test("agyObservation rejects explicit tool calls and unrecognized executable events", () => {
  const a = makeAcceptance();
  const initFrame = { event: "init", conversation_id: CONV, init: { model: AGY_MODEL } };
  const resultFrame = { event: "result", result: { conversation_id: CONV, status: "SUCCESS", response: "OK" } };

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    initFrame,
    { event: "tool_call", conversation_id: CONV, tool_call: { name: "run_command" } },
    resultFrame,
  ]))), "AGY_TOOL_EVENT");

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    initFrame,
    { event: "step_update", step_update: { conversation_id: CONV, step_type: "tool_call", name: "read_file" } },
    resultFrame,
  ]))), "AGY_TOOL_EVENT");

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    initFrame,
    { event: "step_update", step_update: { conversation_id: CONV, step_type: "agent_response", tool_calls: [{ name: "exec" }] } },
    resultFrame,
  ]))), "AGY_TOOL_EVENT");

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    initFrame,
    { event: "step_update", step_update: { conversation_id: CONV, step_type: "run_command", command: "whoami" } },
    resultFrame,
  ]))), "AGY_UNSUPPORTED_EVENT");

  rejectsWith(() => agyObservation(a, makeRun(ndjson([
    initFrame,
    { event: "command_exec", conversation_id: CONV, command_exec: { cmd: "whoami" } },
    resultFrame,
  ]))), "AGY_UNSUPPORTED_EVENT");
});
