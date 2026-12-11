import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createLocalHostBinding } from "../src/client-integration/default-config.ts";
import { importDependency } from "../src/node-modules.ts";

const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = await importDependency("@modelcontextprotocol/sdk/client/stdio.js");

test("live AGY delegate and scrutinize preserve the same native reply", async (t) => {
  if (process.platform !== "win32") return t.skip("Windows AGY pilot");
  const executable = execFileSync("where.exe", ["agy.exe"], { encoding: "utf8" }).trim().split(/\r?\n/)[0];
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "para-live-agy-")));
  const bindings = path.join(root, "bindings");
  const cwd = path.join(root, "work");
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await Promise.all([fs.mkdir(cwd), fs.mkdir(bindings)]);
  const binding = createLocalHostBinding({
    integrationId: "agy", integrationRevision: "agy-int-v1", executablePath: executable, workspaceRoot: cwd,
  });
  binding.environment.entries = ["SYSTEMROOT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"]
    .map((name) => ({ name, kind: "inherit" }));
  await fs.writeFile(path.join(bindings, "agy.json"), JSON.stringify(binding));
  const client = new Client({ name: "live-agy", version: "1.0.0" });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../src/index.js", import.meta.url))],
      cwd,
      env: { ...process.env, PARA_WORKSPACE_ROOT: root, PARA_CLIENT_HOST_BINDINGS_DIR: bindings },
    }));
    const handle = "live-agy";
    const prompt = "Reply with exactly PARA_AGY_OK and do not use tools.";
    const delegated = await client.callTool({
      name: "delegate", arguments: { handle, application: "agy", prompt, timeoutMs: 90_000 },
    }, undefined, { timeout: 105_000 });
    assert.notEqual(delegated.isError, true, delegated.content[0].text);
    const { reply, receipt } = JSON.parse(delegated.content[0].text);
    assert.equal(receipt.status, "completed");
    assert.equal(reply.trimEnd(), "PARA_AGY_OK");
    const scrutinized = await client.callTool({
      name: "scrutinize", arguments: { handle, xid: receipt.exchange_id, filter: "all" },
    });
    assert.notEqual(scrutinized.isError, true, scrutinized.content[0].text);
    const exchange = JSON.parse(scrutinized.content[0].text);
    assert.equal(exchange.records[0].text, prompt);
    const finals = exchange.records.filter((r) => r._type === "response" && r.phase === "final");
    assert.equal(finals.length, 1);
    assert.equal(finals[0].text, reply);
  } finally {
    await client.close();
  }
});
