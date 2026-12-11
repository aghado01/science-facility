import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { importDependency } from "../src/node-modules.ts";
import { resolveNuBin } from "../src/mux.js";
import { MediatedTurnError } from "../src/mediated-turn.js";
import { TranscriptStore } from "../src/transcript.js";
import { memoryTransportPair } from "./support/memory-transport.js";
import { validInvocationDescriptor } from "./support/fixtures.js";
import { appendScrutinyExchange, commitScrutinyFixture, largeResult } from "./support/scrutiny-fixture.js";

const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");

function parsedResult(result) {
  assert.ok(Array.isArray(result.content));
  assert.equal(result.content[0]?.type, "text");
  return JSON.parse(result.content[0].text);
}

test("MCP tools serve delegation, scrutiny and console requests", async (t) => {
  const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), "para-mcp-"));
  t.after(() => fs.rm(workspaceRoot, { recursive: true, force: true }));
  const previousRoot = process.env.PARA_WORKSPACE_ROOT;
  process.env.PARA_WORKSPACE_ROOT = workspaceRoot;
  t.after(() => {
    if (previousRoot === undefined) delete process.env.PARA_WORKSPACE_ROOT;
    else process.env.PARA_WORKSPACE_ROOT = previousRoot;
  });
  const { server, registerNativeSkills, setMediatedTurnServiceForTesting } = await import("../src/index.js");
  const calls = [];
  setMediatedTurnServiceForTesting({
    async delegate(request) {
      calls.push(request);
      if (request.prompt === "fail durably") {
        throw new MediatedTurnError("NATIVE_TERMINAL_FAILED", "receiver reported failure", {
          receipt: {
            exchange_id: "xid-failed",
            exchange_index: 3,
            status: "failed",
            prompt: { sha256: "a".repeat(64), bytes: 14 },
            trace: { complete: true, ref: "traces/fake/xid-failed.trace" },
          },
        });
      }
      return {
        reply: "receiver-authoritative reply",
        receipt: {
          exchange_id: "xid-completed",
          exchange_index: 2,
          status: "completed",
          prompt: { sha256: "b".repeat(64), bytes: Buffer.byteLength(request.prompt) },
          reply: { sha256: "c".repeat(64), bytes: 28 },
          trace: { complete: true, ref: "traces/fake/xid-completed.trace" },
          egress: {
            stage: "constructed",
            observed_at: "2026-08-14T12:00:03.000Z",
            reply_sha256: "c".repeat(64),
          },
        },
      };
    },
  });

  await registerNativeSkills(server);
  const pair = memoryTransportPair();
  await server.connect(pair.server);
  const client = new Client({ name: "para-agent-mcp-test", version: "1.0.0" });
  await client.connect(pair.client);
  let statusStore = null;

  try {
    const listed = await client.listTools();
    const tools = new Map(listed.tools.map((tool) => [tool.name, tool]));
    for (const required of [
      "delegate", "quarantine_status", "scrutinize", "spawn", "send", "wait", "read", "run", "log", "body", "find", "cancel", "kill", "skills",
    ]) {
      assert.ok(tools.has(required), `missing tool ${required}`);
    }
    assert.deepEqual(new Set(tools.get("delegate").inputSchema.required), new Set(["handle", "application", "prompt"]));
    assert.deepEqual(new Set(tools.get("quarantine_status").inputSchema.required), new Set(["application", "handle"]));
    assert.equal(tools.has("quarantine_reconcile"), false, "ordinary MCP must not expose quarantine mutation");
    assert.ok("input" in tools.get("send").inputSchema.properties);
    assert.ok(!("text" in tools.get("send").inputSchema.properties));
    assert.ok("stableForMs" in tools.get("wait").inputSchema.properties);
    assert.ok(!("stableMs" in tools.get("wait").inputSchema.properties));
    assert.ok("scope" in tools.get("kill").inputSchema.properties);

    assert.ok("cwd" in tools.get("delegate").inputSchema.properties);
    assert.ok("sessionProfile" in tools.get("delegate").inputSchema.properties);
    for (const forbidden of ["executable", "argv", "env", "secret", "credentials"]) {
      assert.ok(!(forbidden in tools.get("delegate").inputSchema.properties), `delegate must not expose ${forbidden}`);
    }

    const completed = await client.callTool({
      name: "delegate",
      arguments: {
        handle: "review-seat",
        application: "claude",
        prompt: "exact λ 雪 prompt",
        timeoutMs: 30_000,
        cwd: "subdir",
        sessionProfile: "default",
      },
    });
    assert.notEqual(completed.isError, true);
    const completedPayload = parsedResult(completed);
    assert.equal(completedPayload.reply, "receiver-authoritative reply");
    assert.equal(completedPayload.receipt.exchange_id, "xid-completed");
    assert.equal(completedPayload.receipt.egress.stage, "constructed");
    assert.equal(calls[0].prompt, "exact λ 雪 prompt");
    assert.equal(calls[0].cwd, "subdir");
    assert.equal(calls[0].sessionProfile, "default");

    for (const mixed of [
      { name: "mix-cmd-app", command: ["echo"], application: "claude", sessionProfile: "default" },
      { name: "mix-cmd-shell", command: ["echo"], shell: "nu" },
      { name: "mix-app-only", application: "claude" },
      { name: "mix-app-env", application: "claude", sessionProfile: "default", env: { FOO: "bar" } },
    ]) {
      const rejected = await client.callTool({ name: "spawn", arguments: mixed });
      assert.equal(rejected.isError, true, `mixed spawn shape must reject: ${mixed.name}`);
      assert.equal(parsedResult(rejected).error.code, "SPAWN_SHAPE_AMBIGUOUS");
    }

    const failed = await client.callTool({
      name: "delegate",
      arguments: { handle: "review-seat", application: "claude", prompt: "fail durably" },
    });
    assert.equal(failed.isError, true);
    const failedPayload = parsedResult(failed);
    assert.equal(failedPayload.error.code, "NATIVE_TERMINAL_FAILED");
    assert.equal(failedPayload.receipt.exchange_id, "xid-failed");
    assert.equal(failedPayload.receipt.handle, "review-seat");
    assert.equal("reply" in failedPayload, false);

    const unknownSession = `unknown-mcp-${process.pid}-${Date.now()}`;
    const probe = new TranscriptStore({
      workspaceRoot,
      sessionId: unknownSession,
      mode: "read-only",
    });
    await assert.rejects(fs.access(probe.filePath));
    const unknownQuarantine = await client.callTool({
      name: "quarantine_status",
      arguments: { application: "claude", handle: unknownSession },
    });
    assert.notEqual(unknownQuarantine.isError, true);
    assert.deepEqual(parsedResult(unknownQuarantine), {
      found: false,
      blocked: false,
      gate: { active: false, quarantined: null },
      durable_notices: [],
    });

    const originalOpenReadOnly = TranscriptStore.openReadOnly;
    let invalidTargetStoreOpens = 0;
    TranscriptStore.openReadOnly = async (...args) => {
      invalidTargetStoreOpens++;
      return originalOpenReadOnly.call(TranscriptStore, ...args);
    };
    try {
      const invalidTargets = [
        ["leading application whitespace", { application: " claude", handle: unknownSession }],
        ["trailing application whitespace", { application: "claude ", handle: unknownSession }],
        ["leading handle whitespace", { application: "claude", handle: ` ${unknownSession}` }],
        ["trailing handle whitespace", { application: "claude", handle: `${unknownSession} ` }],
        ["ill-formed application", { application: "claude\ud800", handle: unknownSession }],
        ["ill-formed handle", { application: "claude", handle: `${unknownSession}\ud801` }],
      ];
      for (const [name, target] of invalidTargets) {
        const invalid = await client.callTool({ name: "quarantine_status", arguments: target });
        assert.equal(invalid.isError, true, name);
        assert.match(
          invalid.content[0]?.text ?? "",
          name.startsWith("ill-formed")
            ? /must be well-formed Unicode/
            : /must not contain leading or trailing whitespace/,
          name,
        );
      }
      const callsBeforeInvalidDelegate = calls.length;
      for (const [name, target] of invalidTargets) {
        const invalid = await client.callTool({
          name: "delegate",
          arguments: { ...target, prompt: "must fail before service dispatch" },
        });
        assert.equal(invalid.isError, true, `delegate ${name}`);
      }
      assert.equal(calls.length, callsBeforeInvalidDelegate, "invalid delegate identity must fail before service dispatch");

      for (const handle of [` ${unknownSession}`, `${unknownSession} `, `${unknownSession}\ud800`]) {
        const invalid = await client.callTool({ name: "scrutinize", arguments: { handle } });
        assert.equal(invalid.isError, true, `scrutinize ${JSON.stringify(handle)}`);
      }
    } finally {
      TranscriptStore.openReadOnly = originalOpenReadOnly;
    }
    assert.equal(invalidTargetStoreOpens, 0, "invalid identity spelling must fail before store open");

    const scrutiny = await client.callTool({
      name: "scrutinize",
      arguments: { handle: unknownSession },
    });
    assert.notEqual(scrutiny.isError, true);
    assert.deepEqual(parsedResult(scrutiny), {
      session: unknownSession,
      found: false,
      exchanges: [],
    });
    await assert.rejects(fs.access(probe.filePath));
    await assert.rejects(fs.access(probe.walPath));
    await assert.rejects(fs.access(probe.lockPath));

    const statusSession = `quarantine-mcp-${process.pid}-${Date.now()}`;
    const statusHandle = `${statusSession}:0.0`;
    statusStore = await TranscriptStore.openWritable({
      workspaceRoot,
      sessionId: statusSession,
    });
    const { filePath, walPath, lockPath } = statusStore;
    const statusAdapter = { id: "status-test", version: "1", profile_id: "status-test-v1" };
    const acceptance = await statusStore.acceptExchange({
      prompt: "Status target prompt.",
      senderParticipantId: "primary",
      receiverParticipantId: "para",
      conversationKey: `claude:${statusHandle}`,
      adapter: statusAdapter,
      requestId: "status-target-request",
      selectedApplicationId: "claude",
      invocationDescriptor: validInvocationDescriptor({
        integration: { id: "claude", revision: "rev-1" },
        adapter: statusAdapter,
      }),
    });
    const exchangeEnd = new Date(Date.parse(acceptance.accepted_at) + 1000).toISOString();
    await statusStore.commitExchange({
      exchange_id: acceptance.exchange_id,
      status: "failed",
      exchange_end: exchangeEnd,
      outcome: {
        code: "CLIENT_FAILED",
        message: "The receiver did not produce a terminal reply.",
        retryable: true,
        native_stop_confirmed: false,
      },
      trace: {
        complete: false,
        omissions: [{ code: "TRACE_UNAVAILABLE", detail: "No validated receiver-native frame was observed." }],
      },
      delivery: { events: [] },
      records: [],
    });
    const unrelated = await statusStore.acceptExchange({
      prompt: "Unrelated lane prompt.",
      senderParticipantId: "primary",
      receiverParticipantId: "para",
      conversationKey: `codex:${statusHandle}`,
      adapter: statusAdapter,
      requestId: "status-unrelated-request",
      selectedApplicationId: "codex",
      invocationDescriptor: validInvocationDescriptor({
        integration: { id: "codex", revision: "rev-1" },
        adapter: statusAdapter,
      }),
    });
    await statusStore.commitExchange({
      exchange_id: unrelated.exchange_id,
      status: "failed",
      exchange_end: new Date(Date.parse(unrelated.accepted_at) + 1000).toISOString(),
      outcome: {
        code: "UNRELATED_FAILURE",
        message: "This notice belongs to another application lane.",
        retryable: true,
        native_stop_confirmed: false,
      },
      trace: {
        complete: false,
        omissions: [{ code: "TRACE_UNAVAILABLE", detail: "No validated receiver-native frame was observed." }],
      },
      delivery: { events: [] },
      records: [],
    });
    await statusStore.close();
    statusStore = null;
    const scan = TranscriptStore.prototype._scanState;
    let scans = 0;
    TranscriptStore.prototype._scanState = function () {
      scans++;
      return scan.call(this);
    };
    try {
      const inspect = async (args) => {
        scans = 0;
        const result = await client.callTool({ name: "scrutinize", arguments: { handle: statusHandle, ...args } });
        assert.notEqual(result.isError, true, result.content[0]?.text);
        assert.equal(scans, 1, JSON.stringify(args));
        return parsedResult(result);
      };
      const xid = acceptance.exchange_id;
      assert.deepEqual((await inspect({})).exchanges.map((row) => row.exchange_id), [xid, unrelated.exchange_id]);
      const all = await inspect({ xid });
      assert.equal(all.outcome_code, "CLIENT_FAILED");
      assert.deepEqual(all.trace, { complete: false, omission_codes: ["TRACE_UNAVAILABLE"] });
      assert.equal((await inspect({ xid, step: 0, full: true })).record.text, acceptance.prompt.text);
      const prompt = (await inspect({ xid, step: 0 })).excerpt;
      assert.equal(prompt.text, acceptance.prompt.text);
      assert.equal(prompt.trace_complete, false);
      assert.equal(prompt.trace_omissions, 1);
      assert.equal(prompt.next_offset, null);
      assert.equal((await inspect({ xid, step: 0, maxBytes: 6 })).excerpt.text, "Status");
      assert.equal((await inspect({ xid, step: all.count })).excerpt, null);
      assert.equal((await inspect({ xid, step: all.count, full: true })).record, null);
      assert.equal(all.records[0].type, "prompt");
      for (const filter of ["thinking", "tools", "failures"]) {
        const empty = await inspect({ xid, filter });
        assert.deepEqual(empty.records, []);
        assert.deepEqual(empty.trace, all.trace);
      }
      const missing = xid + "-suffix";
      assert.deepEqual(await inspect({ xid: missing }), { xid: missing, found: false });
    } finally {
      TranscriptStore.prototype._scanState = scan;
    }
    const transcriptBeforeStatus = await fs.readFile(filePath);
    const walBeforeStatus = await fs.readFile(walPath);

    const quarantine = await client.callTool({
      name: "quarantine_status",
      arguments: { application: "claude", handle: statusHandle },
    });
    assert.notEqual(quarantine.isError, true);
    assert.deepEqual(parsedResult(quarantine), {
      found: true,
      blocked: true,
      gate: { active: false, quarantined: null },
      durable_notices: [{
        exchange_id: acceptance.exchange_id,
        conversation_key: `claude:${statusHandle}`,
        terminal_status: "failed",
        reason: "CLIENT_FAILED: The receiver did not produce a terminal reply.",
        observed_at: exchangeEnd,
        outcome: {
          code: "CLIENT_FAILED",
          message: "The receiver did not produce a terminal reply.",
          native_stop_confirmed: false,
        },
      }],
    });
    assert.deepEqual(await fs.readFile(filePath), transcriptBeforeStatus);
    assert.deepEqual(await fs.readFile(walPath), walBeforeStatus);
    await assert.rejects(fs.access(lockPath), { code: "ENOENT" });

    await t.test("scrutiny of a torn ledger returns an MCP error and preserves both files", async () => {
      const damaged = Buffer.concat([transcriptBeforeStatus, Buffer.from('{"record_type":')]);
      await fs.writeFile(filePath, damaged);
      const result = await client.callTool({ name: "scrutinize", arguments: { handle: statusHandle } });
      assert.equal(result.isError, true);
      assert.match(parsedResult(result).error, /incomplete JSON row/);
      assert.deepEqual(await fs.readFile(filePath), damaged);
      assert.deepEqual(await fs.readFile(walPath), walBeforeStatus);
      await assert.rejects(fs.access(lockPath), { code: "ENOENT" });
    });

    await t.test("Nu views preserve tool steps and bound disclosure from the public receipt", async (t) => {
      const handle = "view-test:0.1";
      setMediatedTurnServiceForTesting({ delegate: (request) => commitScrutinyFixture(workspaceRoot, request) });
      const delegated = await client.callTool({
        name: "delegate", arguments: { handle, application: "codex", prompt: "Inspect the failures." },
      });
      assert.notEqual(delegated.isError, true, delegated.content[0].text);
      const { receipt } = parsedResult(delegated);
      assert.equal(receipt.handle, handle);
      assert.equal(delegated.content.length, 1);
      assert.doesNotMatch(delegated.content[0].text, /BEGIN-FIND|PRIVATE-BULK|END-FIND|private input|fixture thought/);
      assert.ok(Buffer.byteLength(delegated.content[0].text) < 4096);
      const xid = receipt.exchange_id;
      const inspect = (args) => client.callTool({ name: "scrutinize", arguments: { handle: receipt.handle, xid, ...args } });
      const sizes = { delegate: Buffer.byteLength(JSON.stringify(delegated)) };
      async function measure(stage, args) {
        const result = await inspect(args);
        assert.notEqual(result.isError, true, stage);
        assert.equal(result.content.length, 1);
        sizes[stage] = Buffer.byteLength(JSON.stringify(result));
        return parsedResult(result);
      }
      const failures = await measure("failures", { filter: "failures" });
      const tools = await measure("tools", { filter: "tools" });
      const thinking = await measure("thinking", { filter: "thinking" });
      const summary = await measure("summary", {});
      for (const view of [failures, tools, thinking, summary]) {
        assert.equal(view.count, view.records.length);
        assert.deepEqual(view.trace, { complete: true, omission_codes: [] });
        assert.ok(sizes[view.filter] < 4096);
        assert.doesNotMatch(JSON.stringify(view), /BEGIN-FIND|PRIVATE-BULK|END-FIND|private input|private success|fixture thought|missing|no match|Inspect the failures/);
        for (const row of view.records) {
          assert.equal(Number.isSafeInteger(row.bytes), true);
          assert.deepEqual(row, summary.records[row.step]);
          for (const key of ["input", "result", "text", "source"]) assert.equal(key in row, false);
        }
      }
      assert.deepEqual(failures.records.map((row) => [row.step, row.type, row.tool_name, row.tool_use_id, row.status]), [
        [6, "tool_result", "find", "find.1", "failed"],
        [7, "tool_result", "read", "read.1", "failed"],
        [9, "tool_result", "find", "find.2", "failed"],
      ]);
      assert.equal(failures.records[0].bytes, Buffer.byteLength(largeResult));
      assert.deepEqual(tools.records.map((row) => row.step), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      assert.deepEqual(tools.records.slice(-2).map((row) => row.status), ["running", "cancelled"]);
      assert.deepEqual(thinking.records, [{ step: 1, type: "thinking", bytes: Buffer.byteLength("fixture thought") }]);
      assert.deepEqual(summary.records.map((record) => record.step), Array.from({ length: 13 }, (_, i) => i));
      assert.equal(summary.records[4].tool_name, "find");
      assert.equal(summary.records[12].phase, "final");
      const listing = parsedResult(await client.callTool({ name: "scrutinize", arguments: { handle } }));
      assert.equal(listing.exchanges[0].tool_calls, 5);
      assert.equal(listing.exchanges[0].thinking, 1);
      assert.equal(listing.exchanges[0].exchange_id, xid);
      await t.test("ordinary step reads page by UTF-8 byte offset and only full returns the whole record", async () => {
        const step = failures.records[0].step;
        const first = await measure("step", { step });
        assert.ok(sizes.step < 1536);
        assert.doesNotMatch(JSON.stringify(first), /END-FIND/);
        const { excerpt } = first;
        const expected = Buffer.from(largeResult);
        assert.equal(excerpt.bytes, 512);
        assert.equal(excerpt.total_bytes, expected.length);
        assert.equal(excerpt.omitted_after, expected.length - 512);
        assert.equal(excerpt.next_offset, 512);
        const resumed = (await measure("resume", { step, offset: excerpt.next_offset })).excerpt;
        assert.equal(resumed.offset, 512);
        assert.equal(resumed.omitted_before, 512);
        assert.equal(resumed.bytes, 512);
        const chunks = [excerpt.text, resumed.text];
        let offset = resumed.next_offset;
        while (offset !== null) {
          const page = parsedResult(await inspect({ step, offset, maxBytes: 65536 })).excerpt;
          assert.equal(page.offset, offset);
          assert.ok(page.bytes > 0 && page.bytes <= 65536);
          assert.equal(page.next_offset, page.omitted_after ? offset + page.bytes : null);
          chunks.push(page.text);
          offset = page.next_offset;
        }
        assert.deepEqual(Buffer.from(chunks.join("")), expected);
        const full = await measure("full", { step, full: true });
        assert.equal(full.step, step);
        assert.equal(full.record.tool_use_id, "find.1");
        assert.deepEqual(Buffer.from(full.record.result), expected);
      });
      const expected = {
        field: "result", format: "text", text: "BEGIN-FIND: 雪", offset: 0, bytes: 15,
        total_bytes: Buffer.byteLength(largeResult), omitted_before: 0, omitted_after: Buffer.byteLength(largeResult) - 15,
        next_offset: 15, trace_complete: true, trace_omissions: 0,
      };
      await t.test("bounded MCP reads continue from a failure reference without splitting UTF-8", async () => {
        const step = failures.records[0].step;
        const page = await measure("excerpt", { step, maxBytes: 17 });
        assert.deepEqual(page, { xid, found: true, step, excerpt: expected });
        assert.ok(sizes.excerpt < 1024);
        const next = (await measure("continuation", { step, maxBytes: 5, offset: page.excerpt.next_offset })).excerpt;
        assert.equal(next.text, "🌱 ");
        assert.equal(next.omitted_before, 15);
        assert.equal(next.next_offset, 20);
        const end = parsedResult(await inspect({ step, maxBytes: 16, offset: expected.total_bytes - 8 })).excerpt;
        assert.equal(end.text, "END-FIND");
        assert.equal(end.next_offset, null);
        assert.equal(end.omitted_after, 0);
        const structured = parsedResult(await inspect({ step: 7, maxBytes: 64 })).excerpt;
        assert.equal(structured.format, "json");
        assert.deepEqual(JSON.parse(structured.text), { reason: "missing" });
        for (const args of [
          { filter: "all" }, { filter: "tools", step }, { filter: "tools", xid: undefined },
          { offset: 15 }, { maxBytes: 32 }, { step, maxBytes: 3 }, { step, maxBytes: 65537 },
          { full: true }, { step, full: true, maxBytes: 17 }, { step, full: true, offset: 0 }, { step, xid: undefined },
          { step, maxBytes: 12, offset: 16 }, { step, maxBytes: 12, offset: expected.total_bytes + 1 },
        ]) {
          const invalid = await inspect(args);
          assert.equal(invalid.isError, true);
          assert.doesNotMatch(invalid.content[0].text, /PRIVATE-BULK/);
        }
      });
      t.diagnostic("Serialized MCP bytes " + JSON.stringify(sizes));
      await t.test("a console pipeline returns only counts, matching references, then a bounded excerpt", async (t) => {
        const root = path.join(import.meta.dirname, "..");
        const query = (pipeline, params = {}) => execFileSync(resolveNuBin(), [
          "--no-config-file", "--no-std-lib", "-c", `use src/transcript.nu *; ${pipeline} | to json --raw`,
        ], {
          cwd: root, encoding: "utf8", windowsHide: true, timeout: 15000,
          env: { ...process.env, NODE: process.execPath, HANDLE: receipt.handle, XID: receipt.exchange_id, ...params },
        }).trimEnd();
        const failed = "transcript open $env.HANDLE $env.XID | transcript failures";
        const metadata = query("transcript open $env.HANDLE $env.XID | reverse | transcript step 6");
        assert.doesNotMatch(metadata, /BEGIN-FIND|PRIVATE-BULK|END-FIND/);
        assert.equal(JSON.parse(metadata)[0].tool_use_id, "find.1");
        assert.equal("result" in JSON.parse(metadata)[0], false);
        const counts = query(`${failed} | group-by tool_name --to-table
          | each {|g| {tool: $g.tool_name, count: ($g.items | length)} } | sort-by tool`);
        assert.deepEqual(JSON.parse(counts), [{ tool: "find", count: 2 }, { tool: "read", count: 1 }]);
        const steps = query(`${failed} | where tool_name == $env.MATCH_TOOL | select step`, {
          MATCH_TOOL: JSON.parse(counts)[0].tool,
        });
        assert.deepEqual(JSON.parse(steps), [{ step: 6 }, { step: 9 }]);
        const step = JSON.parse(steps)[0].step;
        const excerpt = query("transcript excerpt $env.HANDLE $env.XID ($env.MATCH_STEP | into int) --bytes 17", {
          MATCH_STEP: String(step),
        });
        assert.deepEqual(JSON.parse(excerpt), expected);
        t.diagnostic("UTF-8 bytes " + JSON.stringify({
          result: expected.total_bytes, delegate: Buffer.byteLength(delegated.content[0].text),
          receipt: Buffer.byteLength(JSON.stringify(receipt)), counts: Buffer.byteLength(counts),
          steps: Buffer.byteLength(steps), excerpt: Buffer.byteLength(excerpt),
        }));
      });
      const previous = process.env.PARA_NU_BIN;
      try {
        process.env.PARA_NU_BIN = path.join(workspaceRoot, "missing-nu");
        for (const args of [{ filter: "failures" }, { filter: "tools" }, { step: 0, full: true }, { step: 0 }, {}, { xid: undefined }]) {
          const unavailable = await inspect(args);
          assert.equal(unavailable.isError, true);
          assert.match(parsedResult(unavailable).error, /Transcript view .* failed/);
        }
      } finally {
        if (previous === undefined) delete process.env.PARA_NU_BIN;
        else process.env.PARA_NU_BIN = previous;
      }
    });

    await t.test("public listings retain their original scan and step references across pages", async (t) => {
      const handle = "paged";
      const writer = await TranscriptStore.openWritable({ workspaceRoot, sessionId: handle });
      t.after(() => writer.close());
      const empty = parsedResult(await client.callTool({ name: "scrutinize", arguments: { handle } }));
      assert.deepEqual(empty, {
        session: handle, found: true, count: 0, total: 0, omitted_before: 0, omitted_after: 0,
        next_cursor: null, exchanges: [],
      });
      const append = async (records) => (await appendScrutinyExchange(writer, handle, records)).receipt.exchange_id;
      const ids = [];
      for (let i = 0; i < 20; i++) ids.push(await append());
      const records = [];
      for (let i = 0; i < 41; i++) {
        const id = `call-${i}`;
        records.push(
          { _type: "thinking", text: `thought ${i}` },
          { _type: "tool_call", tool_name: "look up", tool_use_id: id, input: { i }, status: "completed" },
          { _type: "tool_result", tool_use_id: id, result: `answer ${i}`, status: i % 3 ? "failed" : "completed" },
        );
      }
      const xid = await append(records);
      ids.push(xid);
      const call = (args) => client.callTool({ name: "scrutinize", arguments: { handle, ...args } });
      async function read(args) {
        const result = await call(args);
        assert.notEqual(result.isError, true, result.content[0].text);
        const bytes = Buffer.byteLength(JSON.stringify(result));
        assert.ok(bytes <= 8192);
        return { page: parsedResult(result), bytes };
      }
      async function scan(args, expected, afterFirst) {
        const seen = [];
        let cursor;
        do {
          const { page, bytes } = await read({ ...args, cursor });
          const rows = page.exchanges ?? page.records;
          assert.equal(page.total, expected.length);
          assert.equal(page.omitted_before, seen.length);
          assert.equal(page.count, rows.length);
          assert.ok(page.count > 0 && page.count <= (args.limit ?? 16));
          seen.push(...rows.map((row) => row.exchange_id ?? row.step));
          assert.equal(page.omitted_after, expected.length - seen.length);
          assert.equal(page.next_cursor === null, seen.length === expected.length);
          if (!cursor) {
            t.diagnostic(`${args.filter ?? (args.xid ? "summary" : "session")} first page: ${bytes} serialized bytes, ${page.count}/${page.total} rows`);
            assert.ok(page.next_cursor);
            await afterFirst?.(page);
          }
          cursor = page.next_cursor;
        } while (cursor !== null);
        assert.deepEqual(seen, expected);
      }
      let appended, originalCursor;
      await scan({}, ids, async (first) => {
        originalCursor = first.next_cursor;
        appended = await append();
        const replay = await read({ cursor: first.next_cursor, limit: 1 });
        assert.equal(replay.page.exchanges[0].exchange_id, ids[first.count]);
        assert.equal(replay.page.total, ids.length);
      });
      await scan({}, [...ids, appended]);
      const steps = records.map((_, i) => i + 1);
      await scan({ xid }, [0, ...steps, steps.length + 1]);
      await scan({ xid, filter: "thinking" }, steps.filter((step) => step % 3 === 1));
      await scan({ xid, filter: "tools" }, steps.filter((step) => step % 3 !== 1));
      const failed = steps.filter((step) => records[step - 1].status === "failed");
      await scan({ xid, filter: "failures" }, failed, async (first) => {
        const cursor = first.next_cursor;
        const next = await read({ xid, filter: "failures", cursor });
        const { step, tool_name } = next.page.records[0];
        assert.equal(tool_name, "look up");
        assert.equal((await read({ xid, step })).page.excerpt.text, records[step - 1].result);
        for (const args of [
          { cursor }, { cursor, xid, filter: "tools" }, { cursor, xid: appended, filter: "failures" },
          { cursor, xid, filter: "failures", handle: handle + ":0.1" },
          { cursor: cursor + "x", xid, filter: "failures" }, { cursor: "invalid" },
          { cursor, xid, step }, { limit: 1, xid, step, full: true }, { limit: 0 }, { limit: 65 },
        ]) assert.equal((await call(args)).isError, true, JSON.stringify(args));
      });

      // Escaped multibyte identifiers can hit the byte ceiling before the row limit.
      const wide = await append(Array.from({ length: 12 }, (_, i) => ({
        _type: "tool_call", tool_name: '雪"\\'.repeat(i === 6 ? 3000 : 130),
        tool_use_id: `wide-${i}`, input: {}, status: "failed",
      })));
      await scan({ xid: wide, filter: "tools", limit: 64 }, Array.from({ length: 12 }, (_, i) => i + 1));
      let cursor;
      let elided;
      do {
        const { page } = await read({ xid: wide, filter: "tools", cursor });
        elided = page.records.find((row) => row.step === 7);
        cursor = page.next_cursor;
      } while (!elided && cursor);
      assert.deepEqual(elided.omitted_fields, ["tool_name"]);
      assert.equal(elided.tool_use_id, "wide-6");
      assert.equal(parsedResult(await call({ xid: wide, step: 7, full: true })).record.tool_name, '雪"\\'.repeat(3000));

      // A valid but replaced header must not silently continue a different scan.
      await writer.close();
      const lines = (await fs.readFile(writer.filePath, "utf8")).split("\n");
      const header = JSON.parse(lines[0]);
      header.producer.instance_id = "replacement";
      lines[0] = JSON.stringify(header);
      await fs.writeFile(writer.filePath, lines.join("\n"));
      assert.equal((await read({ limit: 1 })).page.total, ids.length + 2);
      const stale = await call({ cursor: originalCursor });
      assert.equal(stale.isError, true);
      assert.match(parsedResult(stale).error, /stale scrutiny cursor/);
    });

    const skills = parsedResult(await client.callTool({ name: "skills", arguments: {} }));
    assert.ok(skills.availableSkills.some((skill) => skill.name === "primary"));
  } finally {
    await statusStore?.close();
    await client.close();
    await pair.server.close();
  }
});
