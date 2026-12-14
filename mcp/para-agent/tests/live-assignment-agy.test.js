import assert from "node:assert/strict";
import { registerRecallTest } from "./support/live-recall.js";

registerRecallTest({
  reviewer: "agy", model: "gemini-4-neon-high", handles: /@gemini\/gemini-4-neon-high#[a-f0-9]+/g,
  verify(items) {
    const [a, , c] = items;
    assert.ok(items.every(x => x.native_session.turn_id === null));
    assert.equal(c.native_session.steps.input, a.native_session.steps.response + 1);
    assert.equal(c.expected_input_step, c.native_session.steps.input);
  },
});
