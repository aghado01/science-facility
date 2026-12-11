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
    const { reply, receipt, error } = JSON.parse(delegated.content[0].text);
    assert.notEqual(delegated.isError, true, `delegate failed (${error?.code ?? "unknown"})`);
    assert.equal(receipt.handle, handle);
    assert.ok(receipt.exchange_id);
    assert.equal(receipt.status, "completed");
    assert.ok(reply.trimEnd() === token, "unexpected echo reply");
    const inspect = async (args) => {
      const result = await client.callTool({
        name: "scrutinize", arguments: { handle: receipt.handle, xid: receipt.exchange_id, ...args },
      });
      assert.notEqual(result.isError, true, `scrutinize failed at ${args.step ?? "listing"}`);
      const view = JSON.parse(result.content[0].text);
      assert.equal(view.found, true);
      assert.equal(view.xid, receipt.exchange_id);
      if (args.step !== undefined) assert.equal(view.step, args.step);
      return view;
    };
    const records = [];
    let cursor;
    do {
      const page = await inspect(cursor ? { cursor } : {});
      assert.equal(page.filter, "summary");
      assert.equal(page.status, "completed");
      assert.equal(page.total, receipt.records_count);
      assert.equal(page.omitted_before, records.length);
      assert.ok(page.records.length > 0);
      for (const row of page.records) {
        assert.equal(row.step, records.length);
        assert.equal("text" in row, false);
        records.push(row);
      }
      cursor = page.next_cursor;
      if (records.length < page.total) assert.ok(cursor);
      else assert.equal(cursor, null);
    } while (cursor);
    assert.equal(records.length, receipt.records_count);
    assert.equal((await inspect({ step: 0 })).excerpt.text, prompt);
    const finals = records.filter((r) => r.type === "response" && r.phase === "final");
    assert.equal(finals.length, 1);
    const [{ step, bytes }] = finals;
    assert.equal(bytes, receipt.reply.bytes);
    // Both ASCII echo tokens exceed this budget, even without a terminal newline.
    const maxBytes = 8;
    const preview = await inspect({ step, maxBytes });
    assert.equal("record" in preview, false);
    assert.equal(preview.excerpt.text, token.slice(0, maxBytes));
    assert.equal(preview.excerpt.offset, 0);
    assert.equal(preview.excerpt.bytes, maxBytes);
    assert.equal(preview.excerpt.total_bytes, bytes);
    assert.equal(preview.excerpt.next_offset, maxBytes);
    assert.equal(preview.excerpt.omitted_after, bytes - maxBytes);
    const final = await inspect({ step, full: true });
    assert.equal(final.record._type, "response");
    assert.equal(final.record.phase, "final");
    assert.ok(final.record.text === reply, "full step differs from delegate reply");
    assert.equal(receipt.reply.sha256, createHash("sha256").update(reply).digest("hex"));
    assert.equal(receipt.prompt.sha256, createHash("sha256").update(prompt).digest("hex"));
    assert.equal(receipt.trace.complete, true);
    const store = await TranscriptStore.openReadOnly({ workspaceRoot: root, sessionId: handle });
    t.after(() => store.close());
    // Report the actual readiness probe even when the stream omits application identity.
    const { invocation_descriptor } = await store.select({ kind: "exchange", exchangeId: receipt.exchange_id });
    const version = invocation_descriptor.readiness.version.version;
    assert.equal(invocation_descriptor.integration.id, application);
    if (receipt.application) assert.equal(receipt.application.version, version);
    console.log("PARA_LIVE_EVIDENCE", JSON.stringify({ application, version, model: receipt.model?.id ?? null }));
    const raw = await fs.readFile(store.tracePath(receipt.exchange_id));
    assert.equal(createHash("sha256").update(raw).digest("hex"), receipt.trace.sha256);
    const frames = raw.toString("utf8").trimEnd().split(/\r?\n/).map((line) => JSON.parse(line));
    return { receipt, final, frames };
  } finally {
    await client.close();
  }
}
