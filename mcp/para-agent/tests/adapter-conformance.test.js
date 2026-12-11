import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { diagnoseCodexFailure } from "../src/adapters/codex-failure.ts";

import {
  AdapterEngine,
  AdapterError,
} from "../src/adapters.js";

const TEST_ROOT = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(TEST_ROOT, "fixtures", "adapters");
const FAKE_ROOT = path.join(FIXTURES, "fake", "1.0.0");

const [engine, fakeEngine] = await Promise.all([
  new AdapterEngine().init(),
  new AdapterEngine({ adaptersDir: path.join(FAKE_ROOT, "profile") }).init(),
]);

async function jsonLines(filePath) {
  return (await readFile(filePath, "utf8"))
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => ({ line, event: JSON.parse(line) }));
}

function assertAdapterError(error, code) {
  return error instanceof AdapterError && error.code === code;
}

test("Codex failure diagnosis distinguishes CLI age, credentials and catalog evidence", () => {
  const fallback = { code: "NATIVE_TRANSPORT_NONZERO", message: "native client exited with code 1" };
  const versions = ["0.99.0", "0.177.1"];
  function diagnose(events, stderr = "", version = "0.147.0") {
    return diagnoseCodexFailure(fallback, {
      frames: events.map(event => ({ event })), stderr: Buffer.from(stderr),
      observedVersion: version, verifiedVersions: versions, exitCode: 1,
    });
  }
  const catalog = { type: "turn.failed", error: { message: "The 'fixture' model is not supported when using Codex with a ChatGPT account." } };
  const cache = "2026-12-11T18:21:12Z ERROR codex_models_manager::manager: failed to load models cache: missing field `private-fixture`";
  const rejected = diagnose([catalog], cache);
  assert.equal(rejected.code, "CODEX_MODEL_UNAVAILABLE");
  assert.match(rejected.message, /0\.147\.0 .*predates the verified 0\.177\.1/);
  assert.match(rejected.message, /incompatible local model cache/);
  assert.doesNotMatch(rejected.message, /private-fixture/);
  assert.equal(diagnose([], cache).code, fallback.code);
  assert.doesNotMatch(diagnose([catalog], "", "0.180.0").message, /predates/);
  assert.equal(diagnose([], "ERROR: Not logged in").code, "CODEX_AUTHENTICATION_FAILED");
  assert.equal(diagnose([{ type: "turn.failed", error: { message: "unexpected status 426 Upgrade Required" } }]).code, "CODEX_CLIENT_UPDATE_REQUIRED");
  const transient = { type: "error", message: "unexpected status 401 Unauthorized: sensitive" };
  assert.equal(diagnose([transient]).code, "CODEX_AUTHENTICATION_FAILED");
  for (const events of [
    [transient, { type: "turn.completed" }],
    [{ type: "item.completed", item: { type: "agent_message", text: transient.message } }],
    [{ type: "turn.failed", error: { message: "unrecognized sensitive error" } }],
  ]) {
    const result = diagnose(events, "warning: unrelated subprocess returned 401");
    assert.equal(result.code, fallback.code);
    assert.doesNotMatch(result.message, /sensitive|subprocess/);
  }
});

test("ADAPTER-STARTUP-VALIDATES: committed profiles load atomically with explicit status", async () => {
  const byApplication = Object.fromEntries(engine.listProfiles().map((profile) => [profile.application.id, profile]));

  assert.deepEqual(Object.keys(byApplication).sort(), ["agy", "claude", "codex"]);
  assert.equal(byApplication.claude.profile_id, "claude/2.1.226");
  assert.equal(byApplication.codex.profile_id, "codex/0.147.0");
  assert.equal(engine.getAdapter("agy").profile_id, "agy/1.5.24");
  assert.throws(() => engine.getAdapter("missing"), (error) => assertAdapterError(error, "ADAPTER_UNKNOWN"));
});

/**
 * Evidence entries do not all point at the same thing. Some name a file kept in the repo: the
 * agy, claude and codex entries name captures from real runs, held under tests/fixtures/ as
 * fixed input for the battery. Others name a command someone ran and read, which is not kept.
 * Only a named file can be checked here.
 *
 * `kind` is what tells them apart, so list every kind and what its reference names. Keep this in
 * step with the `kind` enum in client-adapter.schema.json: the schema rejects a kind it does not
 * know, but it cannot notice a kind added to its own enum and never listed here. A kind missing
 * from this list fails the test instead of being skipped.
 */
const WHAT_THE_REFERENCE_NAMES = {
  live_stream_probe: "file",
  fixture: "file",
  cli_help: "command",
};

test("ADAPTER-EVIDENCE-RESOLVES: evidence naming a file names one that is there", async () => {
  const packageRoot = path.resolve(TEST_ROOT, "..");
  const applicationsWithFixtures = new Set();

  for (const profile of engine.listProfiles()) {
    const evidence = profile.verification?.evidence ?? [];
    for (const [index, entry] of evidence.entries()) {
      const where = `${profile.profile_id} evidence[${index}]`;
      const names = WHAT_THE_REFERENCE_NAMES[entry.kind];

      assert.ok(
        names,
        `${where}: evidence kind '${entry.kind}' is not listed in WHAT_THE_REFERENCE_NAMES, so its reference goes unchecked — add it`,
      );
      assert.equal(typeof entry.reference, "string", `${where}: reference must be a string`);
      assert.notEqual(entry.reference.trim(), "", `${where}: reference must not be empty`);

      if (names !== "file") continue;

      assert.ok(!path.isAbsolute(entry.reference), `${where}: reference must not be absolute — ${entry.reference}`);

      const resolved = path.resolve(packageRoot, entry.reference);
      assert.ok(
        !path.relative(packageRoot, resolved).startsWith(".."),
        `${where}: reference points outside the package — ${entry.reference}`,
      );
      assert.ok(existsSync(resolved), `${where}: no file at — ${entry.reference}`);

      applicationsWithFixtures.add(profile.application.id);
    }
  }

  for (const id of ["agy", "claude", "codex"]) {
    assert.ok(applicationsWithFixtures.has(id), `expected a checked capture for ${id}`);
  }
});

test("ADAPTER-VERSION-EXACT: version-labelled profiles reject drift", async () => {

  assert.equal(engine.assertApplicationVersion("claude", "2.1.226").profile_id, "claude/2.1.226");
  assert.equal(engine.assertApplicationVersion("codex", "0.147.0").profile_id, "codex/0.147.0");
  assert.throws(
    () => engine.assertApplicationVersion("claude", "2.1.227"),
    (error) => assertAdapterError(error, "ADAPTER_VERSION_UNSUPPORTED")
  );
});

test("ADAPTER-PROFILE-FAIL-CLOSED: malformed and duplicate profiles prevent initialization", async (t) => {
  const fakeProfile = JSON.parse(await readFile(path.join(FAKE_ROOT, "profile", "fake.json"), "utf8"));

  await t.test("schema-invalid profile", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "para-adapter-invalid-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const invalid = structuredClone(fakeProfile);
    delete invalid.terminal_events;
    await writeFile(path.join(dir, "invalid.json"), JSON.stringify(invalid), "utf8");
    await assert.rejects(
      new AdapterEngine({ adaptersDir: dir }).init(),
      (error) => assertAdapterError(error, "ADAPTER_PROFILE_SCHEMA_INVALID")
    );
  });

  await t.test("duplicate application profile", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "para-adapter-duplicate-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const duplicate = structuredClone(fakeProfile);
    duplicate.profile_id = "fake-native/duplicate-fixture";
    await Promise.all([
      writeFile(path.join(dir, "a.json"), JSON.stringify(fakeProfile), "utf8"),
      writeFile(path.join(dir, "b.json"), JSON.stringify(duplicate), "utf8"),
    ]);
    await assert.rejects(
      new AdapterEngine({ adaptersDir: dir }).init(),
      (error) => assertAdapterError(error, "ADAPTER_PROFILE_DUPLICATE")
    );
  });
});

test("FAKE-PROMPT-UTF8: structured delivery preserves the exact arbitrary prompt", async () => {
  const prompt = await readFile(path.join(FAKE_ROOT, "prompt.txt"), "utf8");
  const rendered = fakeEngine.renderPrompt("fake-native", {
    prompt,
    exchangeId: "xid-fixture",
    conversationKey: "exclusive:fake-conversation",
  });
  const payload = JSON.parse(rendered.bytes.toString("utf8"));

  assert.equal(payload.prompt, prompt);
  assert.deepEqual(Buffer.from(payload.prompt, "utf8"), Buffer.from(prompt, "utf8"));
  assert.equal(payload.exchange_id, "xid-fixture");
  assert.equal(payload.conversation_key, "exclusive:fake-conversation");
  assert.equal(rendered.receipt.stage, "rendered");
  assert.equal(rendered.receipt.prompt.bytes, Buffer.byteLength(prompt));
  assert.ok(!("emitted" in rendered.receipt), "rendering must not claim transport emission");
});

test("FAKE-NATIVE-CONFORMANCE: correlated projections preserve raw references and terminal authority", async () => {
  const prompt = await readFile(path.join(FAKE_ROOT, "prompt.txt"), "utf8");
  const rendered = fakeEngine.renderPrompt("fake-native", {
    prompt,
    exchangeId: "xid-fixture",
    conversationKey: "exclusive:fake-conversation",
  });
  const rows = await jsonLines(path.join(FAKE_ROOT, "events.jsonl"));
  const projections = rows.map(({ line, event }, frameIndex) => {
    const before = structuredClone(event);
    const projection = fakeEngine.projectEvent("fake-native", event, {
      observedAt: `2026-08-14T02:00:0${frameIndex}.000Z`,
      exchangeId: "xid-fixture",
      conversationKey: "exclusive:fake-conversation",
      nativeConversationId: "fake-conversation",
      nativeTurnId: "fake-turn",
      rawRef: { kind: "receiver_native", trace_ref: "traces/fake/xid-fixture.trace", frame_index: frameIndex },
    });
    assert.deepEqual(event, before, "projection must not mutate the raw parsed event");
    assert.deepEqual(projection.source_ref, {
      kind: "receiver_native",
      trace_ref: "traces/fake/xid-fixture.trace",
      frame_index: frameIndex,
    });
    assert.equal(Buffer.from(line, "utf8").toString("utf8"), line, "raw UTF-8 frame remains byte-addressable");
    return projection;
  });

  assert.equal(projections[0].delivery.stage, "receiver_observed");
  assert.equal(projections[0].delivery.prompt.sha256, rendered.receipt.prompt.sha256);
  assert.equal(projections[1].record._type, "thinking");
  assert.equal(projections[1].record.observed_at, "2026-08-14T02:00:01.000Z");
  assert.ok(!("native_timestamp" in projections[1].record), "missing native timestamp remains absent");
  assert.deepEqual(projections.map((value) => value.record?._type).filter(Boolean), [
    "prompt_echo",
    "thinking",
    "tool_call",
    "tool_result",
    "response",
  ]);
  assert.deepEqual(projections.at(-1).provenance.model, {
    id: "opaque/model@fixture",
    display_name: "Fixture Model",
  });

  const resolved = fakeEngine.resolveTerminal("fake-native", projections.at(-1), projections);
  assert.deepEqual({ outcome: resolved.outcome, reply: resolved.reply }, {
    outcome: "completed",
    reply: "FAKE_OK 🧪",
  });
});

test("native record projection rejects malformed mapped fields before assembly", async () => {
  const rows = await jsonLines(path.join(FAKE_ROOT, "events.jsonl"));
  const context = {
    observedAt: "2026-08-14T02:00:00.000Z",
    exchangeId: "xid-fixture",
    conversationKey: "exclusive:fake-conversation",
    rawRef: { kind: "receiver_native", trace_ref: "traces/fake/xid-fixture.trace", frame_index: 0 },
  };
  for (const [index, patch, code] of [
    [1, { text: 42 }, "ADAPTER_EVENT_FIELD_INVALID"],
    [2, { call: { id: "", name: "lookup", input: {} } }, "ADAPTER_EVENT_FIELD_INVALID"],
    [3, { call: { id: "call-1", result: null } }, "ADAPTER_EVENT_FIELD_MISSING"],
    [4, { text: {} }, "ADAPTER_EVENT_FIELD_INVALID"],
  ]) {
    assert.throws(() => fakeEngine.projectEvent("fake-native", { ...rows[index].event, ...patch }, context), { code });
  }
});

test("FAKE-CANCEL-SCOPED: cancellation is explicitly turn-scoped and correlated", async () => {
  const rendered = fakeEngine.renderCancellation("fake-native", {
    exchangeId: "xid-fixture",
    conversationKey: "exclusive:fake-conversation",
    turnId: "fake-turn",
  });
  assert.deepEqual(JSON.parse(rendered.bytes.toString("utf8")), {
    type: "turn.cancel",
    exchange_id: "xid-fixture",
    conversation_key: "exclusive:fake-conversation",
    turn_id: "fake-turn",
  });
  assert.equal(rendered.receipt.scope, "turn");
});

test("ADAPTER-UNMAPPED-EXPLICIT: an unknown native event is preserved but never normalized heuristically", async () => {
  const projection = fakeEngine.projectEvent("fake-native", { type: "telemetry.unknown", payload: "opaque" }, {
    observedAt: "2026-08-14T02:01:00.000Z",
    exchangeId: "xid-fixture",
    conversationKey: "exclusive:fake-conversation",
    rawRef: { kind: "receiver_native", trace_ref: "traces/fake/xid-fixture.trace", frame_index: 99 },
  });
  assert.equal(projection.classification, "unmapped");
  assert.equal(projection.record, null);
  assert.equal(projection.terminal, null);
});

test("ADAPTER-CORRELATION-STRICT: mismatched live identifiers reject projection", async () => {
  const [{ event }] = await jsonLines(path.join(FAKE_ROOT, "events.jsonl"));
  await assert.rejects(async () => fakeEngine.projectEvent("fake-native", event, {
    observedAt: "2026-08-14T02:02:00.000Z",
    exchangeId: "different-xid",
    conversationKey: "exclusive:fake-conversation",
    nativeConversationId: "fake-conversation",
    nativeTurnId: "fake-turn",
    rawRef: { kind: "receiver_native", trace_ref: "traces/fake/xid-fixture.trace", frame_index: 0 },
  }), (error) => assertAdapterError(error, "ADAPTER_CORRELATION_MISMATCH"));
});

test("CLAUDE-2.1.226-CONFORMANCE: stdin, live model, terminal result, and omissions remain exact", async () => {
  const metadata = JSON.parse(await readFile(path.join(FIXTURES, "claude", "2.1.226", "metadata.json"), "utf8"));
  const rendered = engine.renderPrompt("claude", {
    prompt: metadata.stdin_prompt,
    exchangeId: "xid-claude",
    conversationKey: "process:claude-probe",
  });
  assert.deepEqual(rendered.bytes, Buffer.from(metadata.stdin_prompt, "utf8"));
  assert.equal(rendered.command, undefined, "adapters must not own command authority");

  const rows = await jsonLines(path.join(FIXTURES, "claude", "2.1.226", "stdout.reduced.jsonl"));
  const projections = rows.map(({ event }, frameIndex) => engine.projectEvent("claude", event, {
    observedAt: `2026-08-14T03:00:0${frameIndex}.000Z`,
    exchangeId: "xid-claude",
    conversationKey: "process:claude-probe",
    nativeConversationId: "0c07bff7-7a08-4247-81bc-401643760e46",
    rawRef: { kind: "receiver_native", trace_ref: "traces/claude/xid-claude.trace", frame_index: frameIndex },
  }));

  assert.deepEqual(projections[0].provenance.application, { id: "claude", version: "2.1.226" });
  const currentNative = structuredClone(rows[0].event);
  currentNative.claude_code_version = "2.1.232";
  assert.deepEqual(
    engine.projectEvent("claude", currentNative, {
      observedAt: "2026-08-14T03:00:09.000Z",
      exchangeId: "xid-claude",
      conversationKey: "process:claude-probe",
      nativeConversationId: "0c07bff7-7a08-4247-81bc-401643760e46",
      rawRef: { kind: "receiver_native", trace_ref: "traces/claude/xid-claude.trace", frame_index: 9 },
    }).provenance.application,
    { id: "claude", version: "2.1.232" },
  );
  assert.deepEqual(projections[1].provenance.model, { id: "claude-opus-5" });
  assert.ok(!("turn_id" in projections[1].native_correlation));
  assert.equal(projections[1].record.text, "PARA_STDIN_OK");
  const resolved = engine.resolveTerminal("claude", projections.at(-1), projections);
  assert.equal(resolved.outcome, "completed");
  assert.equal(resolved.reply, "PARA_STDIN_OK");
  assert.throws(
    () => engine.renderCancellation("claude", { exchangeId: "x", conversationKey: "c", turnId: "t" }),
    (error) => assertAdapterError(error, "ADAPTER_CAPABILITY_UNSUPPORTED")
  );
});

test("CODEX-0.147.0-CONFORMANCE: terminal stream resolves without invented model or turn identity", async () => {
  const metadata = JSON.parse(await readFile(path.join(FIXTURES, "codex", "0.147.0", "metadata.json"), "utf8"));
  const prompt = "Résumé 加算 — exact stdin bytes";
  const rendered = engine.renderPrompt("codex", {
    prompt,
    exchangeId: "xid-codex",
    conversationKey: "process:codex-probe",
  });
  assert.deepEqual(rendered.bytes, Buffer.from(prompt, "utf8"));
  assert.equal(rendered.command, undefined, "adapters must not own command authority");

  const rows = await jsonLines(path.join(FIXTURES, "codex", "0.147.0", "stdout.jsonl"));
  const projections = rows.map(({ event }, frameIndex) => engine.projectEvent("codex", event, {
    observedAt: `2026-08-14T04:00:0${frameIndex}.000Z`,
    exchangeId: "xid-codex",
    conversationKey: "process:codex-probe",
    nativeConversationId: "019fff6d-5ddd-77c0-9227-67dc24affe5b",
    rawRef: { kind: "receiver_native", trace_ref: "traces/codex/xid-codex.trace", frame_index: frameIndex },
  }));

  assert.equal(projections[0].native_correlation.conversation_id, "019fff6d-5ddd-77c0-9227-67dc24affe5b");
  assert.equal(projections[1].classification, "unmapped");
  assert.equal(projections[2].record.text, metadata.expected_terminal_reply);
  assert.ok(projections.every((value) => !("model" in value.provenance)), "model stays absent");
  assert.ok(projections.every((value) => !("turn_id" in value.native_correlation)), "native turn ID stays absent");
  const resolved = engine.resolveTerminal("codex", projections.at(-1), projections);
  assert.equal(resolved.outcome, "completed");
  assert.equal(resolved.reply, metadata.expected_terminal_reply);
  assert.throws(
    () => engine.renderCancellation("codex", { exchangeId: "x", conversationKey: "c", turnId: "t" }),
    (error) => assertAdapterError(error, "ADAPTER_CAPABILITY_UNSUPPORTED")
  );
});

test("AGY 1.5.24 binds the terminal response to the conversation across event shapes", async () => {
  const rows = await jsonLines(path.join(FIXTURES, "agy", "1.5.24", "stdout.reduced.jsonl"));
  const conversation = rows[0].event.conversation_id;
  const prompt = "Reply with exactly PARA_AGY_OK and do not use tools.";
  const context = { exchangeId: "xid-agy", conversationKey: "process:agy" };
  assert.deepEqual(engine.renderPrompt("agy", { ...context, prompt }).bytes, Buffer.from(prompt));
  function project(event, frame_index) {
    return engine.projectEvent("agy", event, {
      ...context, nativeConversationId: conversation, observedAt: "2026-12-10T00:00:00Z",
      rawRef: { kind: "receiver_native", trace_ref: "traces/agy/xid-agy.trace", frame_index },
    });
  }
  const projections = rows.map(({ event }, index) => project(event, index));
  for (const projection of projections) {
    assert.deepEqual(projection.native_correlation, { conversation_id: conversation });
    assert.deepEqual(projection.provenance, {});
    assert.equal(projection.delivery, null);
  }
  assert.ok(projections.slice(0, -1).every((p) => p.terminal === null && p.record === null));
  const terminal = projections.at(-1);
  assert.equal(terminal.record.text, "PARA_AGY_OK\n");
  assert.equal(engine.resolveTerminal("agy", terminal, projections).reply, terminal.record.text);
  const result = rows.at(-1).event.result;
  assert.throws(() => project({ event: "result", result: { ...result, conversation_id: "another" } }, 5),
    { code: "ADAPTER_CORRELATION_MISMATCH" });
  assert.throws(() => project({ event: "result", result: { status: "SUCCESS", response: "orphan" } }, 5),
    { code: "ADAPTER_VALUE_REQUIRED" });
  const failed = project({ event: "result", result: { ...result, status: "ERROR" } }, 5);
  assert.equal(failed.record, null);
  assert.equal(engine.resolveTerminal("agy", failed).outcome, "failed");
});
