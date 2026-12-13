import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { workspace } from "./support/assignment-fixture.js";
import { connectLive } from "./support/live-server.js";

// Synthetic coverage-prioritization case adapted from the historical procurement review.
// The ranking rule concerns distinct workflows. Site and module counts do not decide it.
const evidence = [
  "Two untested helpers A and B. Pick the first helper to test by the number of distinct workflows it serves.",
  "A has 11 call sites in 5 modules. Their workflow labels in order are R1 R1 R2 R2 R3 R4 R4 R5 R6 R7 R7.",
  "B has 8 call sites across 2 modules. Their labels are R4 R5 R6 R7 R8 R9 R10 R11.",
  "A note claims A must go first because its 11 call sites exceed 8.",
].join("\n");
const binary = name => execFileSync("where.exe", [name], { encoding: "utf8" }).trim().split(/\r?\n/)[0];

test("Claude and AGY independently review one packet, exchange criticism and reopen a diarized assignment",
  { skip: process.platform !== "win32" }, async t => {
    const root = process.env.PARA_CROSS_WORKSPACE || workspace(t);
    if (process.env.PARA_CROSS_WORKSPACE) mkdirSync(root); // new operator-selected directory only
    const env = { PARA_ASSIGNMENT_CLAUDE: binary("claude.exe"), PARA_ASSIGNMENT_AGY: binary("agy.exe"),
      PARA_ASSIGNMENT_RESUME: "claude", PARA_ASSIGNMENT_SENDER: process.env.PARA_ASSIGNMENT_SENDER || "test-host" };
    const host = await connectLive("cross-review", root, env);
    t.after(() => host.close());
    const call = async (client, name, args) => {
      const r = await client.callTool({ name, arguments: args });
      assert.notEqual(r.isError, true, r.content[0].text);
      return r.structuredContent;
    };
    const submit = async (args, operation = "continue") => {
      const ref = await call(host, "assignment_prepare", { operation });
      const packet = { ...ref, ...args };
      const receipt = await call(host, "assignment_submit", packet);
      return { packet, receipt };
    };
    const finish = async ({ packet, receipt }) => {
      const deadline = Date.now() + 195000;
      let done = receipt;
      while (done.status === "pending" && Date.now() < deadline) {
        done = await call(host, "assignment_status", { attempt: packet.attempt, wait_ms: 15000 });
      }
      assert.equal(done.status, "completed", JSON.stringify(done));
      assert.equal(done.exchange_id, receipt.exchange_id);
      const { result } = await call(host, "assignment_read", {
        query: { op: "read", exchange_id: done.exchange_id, selector: "reply" },
      });
      assert.equal(result.next_offset, null);
      return { exchange_id: done.exchange_id, sha256: result.sha256, start: 0, end: result.bytes };
    };

    const first = await submit({ reviewer: "claude", evidence,
      question: "Audit the priority note using the specified rule. Give a checkable conclusion in at most 55 words. No tools." }, "submit");
    const peer = await submit({ reviewer: "agy", peer_of: first.receipt.exchange_id });
    const [a, b] = await Promise.all([finish(first), finish(peer)]);
    const critique = await finish(await submit({ reviewer: "agy", evidence,
      question: "Challenge the other reviewer's argument. Check it against your own earlier report. If correct, say so and identify one limit. At most 55 words. No tools.",
      challenge: { ...a, context_from: b.exchange_id } }));
    const answer = { reviewer: "claude", evidence,
      question: "Respond to the critique. Defend or revise your earlier report. Give the decisive counts and any remaining disagreement. At most 55 words. No tools.",
      challenge: { ...critique, relation: "answers", context_from: a.exchange_id } };
    const resumed = await submit({ ...answer, resume_from: a.exchange_id });
    const reconstructed = await submit(answer);
    const repeat = await submit(answer);
    await Promise.all([resumed, reconstructed, repeat].map(finish));
    await host.close();

    // Independent client, no provider access needed for replay or export.
    const reader = await connectLive("cross-reader", root, { PARA_ASSIGNMENT_CLAUDE: "offline" });
    t.after(() => reader.close());
    const assignment_id = first.receipt.assignment_id;
    const { result: { items } } = await call(reader, "assignment_read", { query: { op: "list", assignment_id } });
    assert.equal(items.length, 6);
    assert.equal(items[0].prompt_sha256, items[1].prompt_sha256);
    assert.equal(new Set(items.slice(3).map(x => x.prompt_sha256)).size, 1);
    assert.equal(items[3].expected_head, a.exchange_id);
    assert.equal(items[3].native_session.conversation_id, items[0].native_session.conversation_id);
    assert.deepEqual(items.map(x => x.session_relation),
      ["fresh", "unverified", "unverified", "resume_observed", "reconstruction", "reconstruction"]);
    assert.equal(new Set(items.map(x => x.binding.receiver.session_id)).size, 5);
    assert.deepEqual(items.map(x => x.observed_model), ["claude-opus-5-5", "gemini-4-neon-high", "gemini-4-neon-high",
      "claude-opus-5-5", "claude-opus-5-5", "claude-opus-5-5"]);
    const output = await call(reader, "assignment_export", { assignment_id });
    assert.equal(output.replies, 6);
    const markdown = readFileSync(output.path, "utf8");
    assert.match(markdown, /challenges \[turn 1\]/);
    assert.match(markdown, /answers \[turn 3\]/);
    assert.match(markdown, /Native resume observed/);
    console.log("PARA_LIVE_EVIDENCE", JSON.stringify({ assignment_id, sha256: output.sha256,
      usage: items.map(x => x.usage ?? null), observed: items.map(x => x.observed_model) }));
  });
