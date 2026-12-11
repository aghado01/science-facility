import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { TranscriptStore } from "../../src/transcript.js";
import { fileURLToPath } from "node:url";
import { createLocalHostBinding } from "../../src/client-integration/default-config.ts";
import { importDependency } from "../../src/node-modules.ts";

const { Client } = await importDependency("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = await importDependency("@modelcontextprotocol/sdk/client/stdio.js");

export async function liveExchange(t, application, token) {
  const executable = execFileSync("where.exe", [application + ".exe"], { encoding: "utf8" }).trim().split(/\r?\n/)[0];
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), `para-live-${application}-`)));
  const bindings = path.join(root, "bindings");
  const cwd = path.join(root, "work");
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await Promise.all([fs.mkdir(cwd), fs.mkdir(bindings)]);
  const binding = createLocalHostBinding({
    integrationId: application, integrationRevision: `${application}-int-v1`, executablePath: executable, workspaceRoot: cwd,
  });
  binding.environment.entries = ["SYSTEMROOT", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"]
    .map((name) => ({ name, kind: "inherit" }));
  await fs.writeFile(path.join(bindings, application + ".json"), JSON.stringify(binding));
  const client = new Client({ name: `live-${application}`, version: "1.0.0" });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL("../../src/index.js", import.meta.url))],
      cwd,
      env: { ...process.env, PARA_WORKSPACE_ROOT: root, PARA_CLIENT_HOST_BINDINGS_DIR: bindings },
    }));
    const handle = `live-${application}`;
    const prompt = `Reply with exactly ${token} and do not use tools.`;
    const delegated = await client.callTool({
      name: "delegate", arguments: { handle, application, prompt, timeoutMs: 90_000 },
    }, undefined, { timeout: 105_000 });
    assert.notEqual(delegated.isError, true, delegated.content[0].text);
    const { reply, receipt } = JSON.parse(delegated.content[0].text);
    assert.equal(receipt.status, "completed");
    assert.equal(reply.trimEnd(), token);
    const inspect = async (args) => {
      const result = await client.callTool({
        name: "scrutinize", arguments: { handle, xid: receipt.exchange_id, ...args },
      });
      assert.notEqual(result.isError, true, result.content[0].text);
      return JSON.parse(result.content[0].text);
    };
    const exchange = await inspect({});
    assert.equal(exchange.xid, receipt.exchange_id);
    assert.equal(exchange.status, "completed");
    assert.equal((await inspect({ step: 0 })).excerpt.text, prompt);
    const finals = exchange.records.filter((r) => r.type === "response" && r.phase === "final");
    assert.equal(finals.length, 1);
    const final = await inspect({ step: finals[0].step, full: true });
    assert.equal(final.record.text, reply);
    assert.equal(receipt.prompt.sha256, createHash("sha256").update(prompt).digest("hex"));
    assert.equal(receipt.trace.complete, true);
    const store = new TranscriptStore({ workspaceRoot: root, sessionId: handle, mode: "read-only" });
    const raw = await fs.readFile(store.tracePath(receipt.exchange_id));
    assert.equal(createHash("sha256").update(raw).digest("hex"), receipt.trace.sha256);
    const frames = raw.toString("utf8").trimEnd().split(/\r?\n/).map((line) => JSON.parse(line));
    return { receipt, final, frames };
  } finally {
    await client.close();
  }
}
