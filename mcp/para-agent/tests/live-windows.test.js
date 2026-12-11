import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import muxPin from "../brewery/mux/pin.json" with { type: "json" };
import nuPin from "../brewery/nu/pin.json" with { type: "json" };
import { connectLive } from "./support/live-server.js";

test("the public launcher runs a Nu command in an isolated Windows mux pane", { skip: process.platform !== "win32" }, async (t) => {
  const cwd = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "para-live-pane-")));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const namespace = `pl-${process.pid.toString(36)}${Date.now().toString(36).slice(-6)}`;
  const client = await connectLive("live-windows", cwd, {
    PARA_MUX_NAMESPACE: namespace,
    PARA_SESSION_PREFIX: "agent-",
    PSMUX_NO_WARM: "1",
  });
  async function call(name, args = {}, timeout = 20_000) {
    const response = await client.callTool({ name, arguments: args }, undefined, { timeout });
    assert.notEqual(response.isError, true, `${name}: ${response.content[0].text}`);
    return [JSON.parse(response.content[0].text), response.content[1]?.text];
  }
  const session = "agent-live-smoke";
  try {
    const [listing] = await call("list");
    assert.equal(listing.namespace, namespace);
    assert.equal(listing.sessions.length, 0);
    const mux = process.env.PARA_MUX_BIN ?? fileURLToPath(new URL("../deps/bin/mux/tmux.exe", import.meta.url));
    assert.equal(await fs.realpath(listing.binary), await fs.realpath(mux));
    const banner = execFileSync(listing.binary, ["-V"], { encoding: "utf8", windowsHide: true });
    assert.ok(banner.includes(`psmux ${muxPin.version} (${muxPin.commit.slice(0, 7)} `));
    const [{ handle }] = await call("spawn", { name: "live-smoke", cwd });
    const [status] = await call("status", { handle });
    assert.equal(status.session, session);
    assert.equal(status.dead, false);
    const [receipt, output] = await call("run", {
      handle, timeoutMs: 15_000,
      command: '{exe: $nu.current-exe, version: (version | get version), echo: (20 + 22)} | to json -r',
    });
    assert.equal(receipt.outcome, "completed");
    assert.equal(receipt.code, 0);
    const { exe, version, echo } = JSON.parse(output);
    const nu = process.env.PARA_NU_BIN ?? fileURLToPath(new URL("../deps/bin/nu/nu.exe", import.meta.url));
    assert.equal(await fs.realpath(exe), await fs.realpath(nu));
    assert.equal(version, nuPin.version);
    assert.equal(echo, 42);
    console.log("PARA_LIVE_EVIDENCE", JSON.stringify({ mux: listing.binary, nu: exe, version, echo }));
  } finally {
    try {
      const [listing] = await call("list");
      if (listing.sessions.some((item) => item.session === session)) {
        const [result] = await call("kill", { handle: session });
        assert.equal(result.ok, true);
      }
    } finally {
      await client.close();
    }
  }
});
