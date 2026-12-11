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
import { commitScrutinyFixture, largeResult } from "./support/scrutiny-fixture.js";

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
      const all = await inspect({ xid, filter: "all" });
      assert.equal(all.records[0].text, acceptance.prompt.text);
      assert.deepEqual((await inspect({ xid, step: 0, full: true })).record, all.records[0]);
      const prompt = (await inspect({ xid, step: 0 })).excerpt;
      assert.equal(prompt.text, acceptance.prompt.text);
      assert.equal(prompt.trace_complete, false);
      assert.equal(prompt.trace_omissions, 1);
      assert.equal(prompt.next_offset, null);
      assert.equal((await inspect({ xid, step: 0, maxBytes: 6 })).excerpt.text, "Status");
      assert.equal((await inspect({ xid, step: all.count })).excerpt, null);
      assert.equal((await inspect({ xid, step: all.count, full: true })).record, null);
      assert.equal((await inspect({ xid })).records[0].type, "prompt");
      for (const filter of ["thinking", "tools", "failures"]) {
        assert.deepEqual((await inspect({ xid, filter })).records, []);
      }
      const missing = xid + "-suffix";
      assert.deepEqual(await inspect({ xid: missing }), { xid: missing, found: false, record: null, records: [] });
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
      const inspect = (args) => client.callTool({ name: "scrutinize", arguments: { handle, xid, ...args } });
      const failures = await inspect({ filter: "failures" });
      assert.notEqual(failures.isError, true, failures.content[0].text);
      assert.deepEqual(parsedResult(failures).records.map((row) => [row.tool_use_id, row.status]), [
        ["find.1", "failed"], ["read.1", "failed"], ["find.2", "failed"], ["later", "running"], ["later", "cancelled"],
      ]);
      assert.deepEqual(parsedResult(failures).steps, [6, 7, 9, 10, 11]);
      assert.equal(parsedResult(failures).records[0].result, largeResult);
      const tools = parsedResult(await inspect({ filter: "tools" }));
      assert.deepEqual(tools.steps, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
      const thinking = parsedResult(await inspect({ filter: "thinking" }));
      assert.deepEqual(thinking.steps, [1]);
      assert.equal(thinking.records[0].text, "fixture thought");
      const summary = parsedResult(await inspect({}));
      assert.deepEqual(summary.records.map((record) => record.step), Array.from({ length: 13 }, (_, i) => i));
      assert.equal(summary.records[4].name, "find");
      assert.equal(summary.records[12].name, "final");
      assert.deepEqual(parsedResult(await inspect({ step: 7, full: true })).record, parsedResult(failures).records[1]);
      const listing = parsedResult(await client.callTool({ name: "scrutinize", arguments: { handle } }));
      assert.equal(listing.exchanges[0].tool_calls, 5);
      assert.equal(listing.exchanges[0].thinking, 1);
      assert.equal(listing.exchanges[0].exchange_id, xid);
      await t.test("ordinary step reads page by UTF-8 byte offset and only full returns the whole record", async () => {
        const step = parsedResult(failures).steps[0];
        const first = await inspect({ step });
        assert.notEqual(first.isError, true);
        assert.equal(first.content.length, 1);
        assert.doesNotMatch(first.content[0].text, /END-FIND/);
        const { excerpt } = parsedResult(first);
        const expected = Buffer.from(largeResult);
        assert.equal(excerpt.bytes, 512);
        assert.equal(excerpt.total_bytes, expected.length);
        assert.equal(excerpt.omitted_after, expected.length - 512);
        assert.equal(excerpt.next_offset, 512);
        const resumed = parsedResult(await inspect({ step, offset: excerpt.next_offset })).excerpt;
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
        const full = parsedResult(await inspect({ step, full: true }));
        assert.equal(full.step, step);
        assert.equal(full.record.tool_use_id, "find.1");
        assert.deepEqual(Buffer.from(full.record.result), expected);
      });
      await t.test("a console pipeline returns only counts, matching references, then a bounded excerpt", async (t) => {
        const root = path.join(import.meta.dirname, "..");
        const query = (pipeline, params = {}) => execFileSync(resolveNuBin(), [
          "--no-config-file", "--no-std-lib", "-c", `use src/transcript.nu *; ${pipeline} | to json --raw`,
        ], {
          cwd: root, encoding: "utf8", windowsHide: true, timeout: 15000,
          env: { ...process.env, NODE: process.execPath, HANDLE: receipt.handle, XID: receipt.exchange_id, ...params },
        }).trimEnd();
        const failed = "transcript open $env.HANDLE $env.XID | transcript failures | where status == failed";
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
        const expected = {
          field: "result", format: "text", text: "BEGIN-FIND: 雪", offset: 0, bytes: 15,
          total_bytes: Buffer.byteLength(largeResult), omitted_before: 0, omitted_after: Buffer.byteLength(largeResult) - 15,
          next_offset: 15, trace_complete: true, trace_omissions: 0,
        };
        assert.deepEqual(JSON.parse(excerpt), expected);
        const page = await inspect({ step, maxBytes: 17 });
        assert.equal(page.content.length, 1);
        assert.deepEqual(parsedResult(page), { xid, found: true, step, excerpt: expected });
        assert.ok(Buffer.byteLength(page.content[0].text) < 1024);
        const next = parsedResult(await inspect({ step, maxBytes: 5, offset: expected.next_offset })).excerpt;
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
          { offset: 15 }, { maxBytes: 32 }, { step, maxBytes: 3 }, { step, maxBytes: 65537 },
          { full: true }, { step, full: true, maxBytes: 17 }, { step, full: true, offset: 0 }, { step, xid: undefined },
          { step, maxBytes: 12, offset: 16 }, { step, maxBytes: 12, offset: expected.total_bytes + 1 },
        ]) {
          const invalid = await inspect(args);
          assert.equal(invalid.isError, true);
          assert.doesNotMatch(invalid.content[0].text, /PRIVATE-BULK/);
        }
        t.diagnostic("UTF-8 bytes " + JSON.stringify({
          result: expected.total_bytes, delegate: Buffer.byteLength(delegated.content[0].text),
          receipt: Buffer.byteLength(JSON.stringify(receipt)), counts: Buffer.byteLength(counts),
          steps: Buffer.byteLength(steps), excerpt: Buffer.byteLength(excerpt),
          mcpExcerpt: Buffer.byteLength(page.content[0].text),
        }));
      });
      const previous = process.env.PARA_NU_BIN;
      try {
        process.env.PARA_NU_BIN = path.join(workspaceRoot, "missing-nu");
        for (const args of [{ filter: "failures" }, { filter: "all" }, { step: 0 }, {}, { xid: undefined }]) {
          const unavailable = await inspect(args);
          assert.equal(unavailable.isError, true);
          assert.match(parsedResult(unavailable).error, /Transcript view .* failed/);
        }
      } finally {
        if (previous === undefined) delete process.env.PARA_NU_BIN;
        else process.env.PARA_NU_BIN = previous;
      }
    });

    const skills = parsedResult(await client.callTool({ name: "skills", arguments: {} }));
    assert.ok(skills.availableSkills.some((skill) => skill.name === "primary"));
  } finally {
    await statusStore?.close();
    await client.close();
    await pair.server.close();
  }
});
