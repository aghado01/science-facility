import assert from "node:assert/strict";
import test from "node:test";
import { liveExchange } from "./support/live-exchange.js";

test("live AGY delegate and scrutinize preserve the same native reply", { skip: process.platform !== "win32" }, async (t) => {
  const { exchange, frames } = await liveExchange(t, "agy", "PARA_AGY_OK");
  const terminal = frames.find((frame) => frame.event === "result")?.result;
  assert.equal(terminal?.status, "SUCCESS");
  assert.ok(terminal.conversation_id);
  assert.equal(exchange.records.at(-1).text, terminal.response);
});
