import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { liveExchange } from "./support/live-exchange.js";
import { checkLiveReconstruction } from "./support/live-reconstruction.js";

test("live Codex delegate and scrutinize preserve the native final reply", { skip: process.platform !== "win32" }, async (t) => {
  const { final, frames, exchange } = await liveExchange(t, "codex", "PARA_CODEX_LIVE_OK", {
    // Satisfy Codex's Git workspace requirement without bypassing it.
    prepareWorkspace: (cwd) => execFileSync("git", ["init", "--quiet", "--template="], { cwd, windowsHide: true }),
  });
  const message = frames.findLast(({ type, item }) => type === "item.completed" && item?.type === "agent_message");
  assert.ok(message?.item.text === final.record.text, "full step differs from Codex's native agent message");
  assert.ok(frames.some(({ type }) => type === "turn.completed"));
  checkLiveReconstruction("codex", exchange, frames, message.item.text);
});
