import test from "node:test";
import assert from "node:assert/strict";
import pin from "../brewery/nu/pin.json" with { type: "json" };
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { Mux, MuxError, resolveNuBin } from "../src/mux.js";
import { waitPattern } from "../src/framing.js";

const execFileAsync = promisify(execFile);

function liveMuxIdentity() {
  const suffix = `${process.pid.toString(36)}${Date.now().toString(36).slice(-6)}`;
  return {
    namespace: `pl-${suffix}`,
    session: `s-${suffix}`,
  };
}

test("live Windows substrate matches the pinned Nu and psmux contract", async (t) => {
  if (process.platform !== "win32") {
    t.skip("the pinned psmux smoke is Windows-only");
    return;
  }

  const nuBin = resolveNuBin();
  const { stdout: nuVersion } = await execFileAsync(nuBin, ["--version"], { windowsHide: true });
  assert.equal(nuVersion.trim(), pin.version);

  const { namespace, session } = liveMuxIdentity();
  assert.ok(namespace.length <= 20, "the isolated psmux namespace stays short");
  const mux = new Mux({
    namespace,
    defaultTimeoutMs: 10_000,
    env: { PSMUX_NO_WARM: "1" },
  });
  assert.match(await mux.version(), /3\.3\.7/);
  assert.equal(await mux.hasSession(session), false);

  try {
    let handle;
    try {
      handle = await mux.newSession({
        session,
        command: [
          "pwsh",
          "-NoProfile",
          "-NoExit",
          "-Command",
          "Write-Output 'PARA_LIVE_READY'",
        ],
        width: 100,
        height: 24,
      });
    } catch (error) {
      if (error instanceof MuxError) {
        error.message +=
          "\nThis live gate must be allowed to start a detached Windows ConPTY server; " +
          "rerun it outside an agent process sandbox before attributing the failure to psmux.";
      }
      throw error;
    }
    assert.equal(await mux.hasSession(session), true);
    const ready = await waitPattern(mux, handle, {
      pattern: "PARA_LIVE_READY",
      intervalMs: 50,
      timeoutMs: 10_000,
      scrollback: 100,
    });
    assert.equal(ready.matched, true);

    await mux.sendLine(handle, "Write-Output 'PARA_LIVE_ECHO'");
    const echo = await waitPattern(mux, handle, {
      pattern: "PARA_LIVE_ECHO",
      intervalMs: 50,
      timeoutMs: 10_000,
      scrollback: 100,
    });
    assert.equal(echo.matched, true);
  } finally {
    // The namespace and session are unique to this test. Inspect before exact
    // cleanup so a timed-out client cannot leak a server that started late.
    if (await mux.hasSession(session)) {
      await mux.killSession(session);
    }
  }
});
