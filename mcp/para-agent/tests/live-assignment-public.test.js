import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { workspace } from "./support/assignment-fixture.js";
import { connectLive } from "./support/live-server.js";

test("the public launcher dispatches one packet and a new client recovers it with Claude offline",
  { skip: process.platform !== "win32" }, async t => {
    const root = workspace(t);
    const binary = execFileSync("where.exe", ["claude.exe"], { encoding: "utf8" }).trim().split(/\r?\n/)[0];
    const connect = executable => connectLive("public-review", root, { PARA_ASSIGNMENT_CLAUDE: executable });
    const call = async (client, name, args) => {
      const result = await client.callTool({ name, arguments: args });
      assert.notEqual(result.isError, true, result.content[0].text);
      assert.deepEqual(result.structuredContent, JSON.parse(result.content[0].text));
      return result.structuredContent;
    };
    const owner = await connect(binary);
    const marker = randomBytes(8).toString("hex");
    let saved, packet, done;
    try {
      const names = new Set((await owner.listTools()).tools.map(tool => tool.name));
      for (const name of ["delegate", "scrutinize", "assignment_prepare", "assignment_submit",
        "assignment_status", "assignment_read"]) assert.ok(names.has(name), name);
      saved = await call(owner, "assignment_prepare", { operation: "submit" });
      packet = { ...saved, question: "Return only the supplied sample identifier.", evidence: marker };
      const pending = await call(owner, "assignment_submit", packet);
      assert.equal(pending.status, "pending");
      const deadline = Date.now() + 195000;
      do {
        done = await call(owner, "assignment_status", { ...saved, wait_ms: 10000 });
        assert.equal(done.exchange_id, pending.exchange_id);
      } while (done.status === "pending" && Date.now() < deadline);
      assert.equal(done.status, "completed", JSON.stringify(done));
    } finally {
      await owner.close();
    }
    const peer = await connect(binary + ".unavailable");
    try {
      assert.deepEqual(await call(peer, "assignment_status", saved), done);
      assert.deepEqual(await call(peer, "assignment_submit", packet), done);
      const { result } = await call(peer, "assignment_read", {
        query: { op: "read", exchange_id: done.exchange_id, selector: "reply" },
      });
      assert.equal(result.text.trim(), marker);
      const { result: list } = await call(peer, "assignment_read", { query: { op: "list" } });
      assert.equal(list.total, 1);
      assert.equal(list.items[0].observed_model, "claude-opus-5-5");
      console.log("PARA_LIVE_EVIDENCE", JSON.stringify({ exchange_id: done.exchange_id,
        status: done.status, observed: list.items[0].observed_model, reply_sha256: result.sha256,
        exchanges: list.total, offline_recovery: true }));
    } finally {
      await peer.close();
    }
  });
