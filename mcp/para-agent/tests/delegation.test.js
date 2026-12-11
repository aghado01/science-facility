import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createLocalHostBinding } from "../src/client-integration/default-config.ts";
import { importDependency } from "../src/node-modules.ts";
import { memoryTransportPair } from "./support/memory-transport.js";

const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");

test("registered Codex delegation preserves the reply or diagnoses the failed exchange", async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "para-delegate-")));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bindings = path.join(root, "bindings");
  const cwd = path.join(root, "work & data");
  await Promise.all([fs.mkdir(bindings), fs.mkdir(cwd)]);
  const fixture = new URL("./fixtures/adapters/codex/0.147.0/", import.meta.url);
  const metadata = JSON.parse(await fs.readFile(new URL("metadata.json", fixture), "utf8"));
  // The packaged profile runs "--version" and "exec - --json ...". Node handles
  // the former itself and loads the latter as a script in the resolved cwd.
  const binding = createLocalHostBinding({
    integrationId: "codex", integrationRevision: "codex-int-v1",
    executablePath: process.execPath, expectedVersion: process.version, workspaceRoot: root,
  });
  await Promise.all([
    fs.writeFile(path.join(bindings, "codex.json"), JSON.stringify(binding)),
    fs.copyFile(new URL("stdout.jsonl", fixture), path.join(cwd, "stdout.jsonl")),
    fs.writeFile(path.join(cwd, "exec"), [
      'const fs = require("node:fs");',
      'if (process.argv[2] !== "-" || !process.argv.includes("--json")) process.exit(64);',
      'fs.writeFileSync("stdin.bin", fs.readFileSync(0));',
      'process.stdout.write(fs.readFileSync("stdout.jsonl"));',
      'if (fs.existsSync("exit-code")) process.exitCode = Number(fs.readFileSync("exit-code", "utf8"));',
    ].join("\n")),
  ]);
  for (const [key, value] of Object.entries({ PARA_WORKSPACE_ROOT: root, PARA_CLIENT_HOST_BINDINGS_DIR: bindings })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const { server } = await import("../src/index.js");
  const pair = memoryTransportPair();
  await server.connect(pair.server);
  const client = new Client({ name: "delegation-test", version: "1.0.0" });
  t.after(async () => { await client.close(); await server.close(); });
  await client.connect(pair.client);
  async function call(name, args) {
    const result = await client.callTool({ name, arguments: args });
    assert.notEqual(result.isError, true, result.content[0].text);
    return JSON.parse(result.content[0].text);
  }

  const handle = "fixture-seat";
  const prompt = "  \u03bb \u96ea \u{1f331}\r\n$HOME & \"quoted\"\nno trailing newline  ";
  const { receipt, reply } = await call("delegate", {
    handle, application: "codex", prompt, cwd: path.basename(cwd), timeoutMs: 10000,
  });
  assert.deepEqual(await fs.readFile(path.join(cwd, "stdin.bin")), Buffer.from(prompt));
  assert.equal(receipt.status, "completed");
  assert.equal(reply, metadata.expected_terminal_reply);
  assert.ok(receipt.exchange_id);
  const target = { handle, xid: receipt.exchange_id };
  const exchange = await call("scrutinize", target);
  assert.equal(exchange.found, true);
  assert.equal(exchange.xid, receipt.exchange_id);
  assert.equal(exchange.status, "completed");
  assert.equal((await call("scrutinize", { ...target, step: 0, full: true })).record.text, prompt);
  const final = exchange.records.at(-1);
  assert.equal(final.type, "response");
  assert.equal(final.phase, "final");
  assert.equal((await call("scrutinize", { ...target, step: final.step })).excerpt.text, metadata.expected_terminal_reply);

  for (const [exit, message, code] of [
    [1, 'unexpected status 400 Bad Request: {"error":{"message":"PRIVATE","code":"model_not_found","subreason":"model_not_in_accessible_catalog"}}', "CODEX_MODEL_UNAVAILABLE"],
    [0, "unexpected status 401 Unauthorized: PRIVATE", "CODEX_AUTHENTICATION_FAILED"],
  ]) {
    await fs.writeFile(path.join(cwd, "stdout.jsonl"), JSON.stringify({ type: "turn.failed", error: { message } }) + "\n");
    await fs.writeFile(path.join(cwd, "exit-code"), String(exit));
    const failure = await client.callTool({ name: "delegate", arguments: {
      handle, application: "codex", prompt: "fixture", cwd: path.basename(cwd),
    } });
    assert.equal(failure.isError, true);
    assert.doesNotMatch(failure.content[0].text, /PRIVATE/);
    const body = JSON.parse(failure.content[0].text);
    assert.equal(body.error.code, code);
    assert.equal(body.receipt.outcome.code, code);
    assert.ok(body.error.message.includes(process.version), "include the exact readiness-probed version");
    assert.equal(body.receipt.status, "failed");
    assert.equal("reply" in body, false);
    const listing = await call("scrutinize", { handle, xid: body.receipt.exchange_id });
    assert.equal(listing.outcome_code, code);
  }
});
