import assert from "node:assert/strict";
import { registerRecallTest } from "./support/live-recall.js";

registerRecallTest({
  reviewer: "codex", model: "gpt-6.3-astra", handles: /@codex-cli\/gpt-6\.3-astra#[a-f0-9]+/g,
  verify(items) {
    const [a, , c] = items;
    assert.ok(items.every(x => x.native_session.turn_id && x.usage?.scope === "codex_turn"));
    assert.equal(new Set(items.map(x => x.native_session.turn_id)).size, 3);
    assert.equal(c.expected_turn_id, a.native_session.turn_id);
  },
});
