import assert from "node:assert/strict";
import test from "node:test";
import { liveExchange } from "./support/live-exchange.js";

test("live Claude reports its application, model and native terminal event", { skip: process.platform !== "win32" }, async (t) => {
  const { receipt, exchange, frames } = await liveExchange(t, "claude", "PARA_MEDIATED_LIVE_OK");
  assert.equal(receipt.application.id, "claude");
  assert.match(receipt.application.version, /^\d+\.\d+\.\d+/);
  assert.match(receipt.model.id, /^claude-/);
  assert.deepEqual(receipt.delivery_stages, ["rendered", "adapter_emitted"]);
  assert.equal("application_id" in exchange.trace.raw, false);
  assert.ok(frames.some((frame) => frame.type === "result"));
});
