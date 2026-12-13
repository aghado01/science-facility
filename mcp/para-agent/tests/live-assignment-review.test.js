import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { prepareCapability } from "../src/v3/protocol.ts";
import { readPublished, route } from "../src/v3/snapshot.ts";
import { connect } from "./support/assignment-peer.js";
import { workspace } from "./support/assignment-fixture.js";

// Read every page, pinning subsequent reads to the first digest.
async function readText(peer, address) {
  let text = "", sha256;
  for (let offset = 0; offset !== null;) {
    const page = await peer("read", { address, options: { offset, sha256, maxBytes: 256 } });
    assert.ok(!page.error && page.total_bytes <= 65536 && page.offset === offset);
    sha256 ??= page.sha256;
    text += page.text;
    offset = page.next_offset;
  }
  return { address, text, sha256 };
}

async function finish(peer, accepted, credential) {
  assert.equal(accepted.status, "pending", JSON.stringify(accepted));
  const deadline = Date.now() + 195000;
  while (Date.now() < deadline) {
    const result = await peer("inspect", { id: accepted.exchange_id, credential });
    if (result.status === "pending") {
      await delay(350);
      continue;
    }
    assert.equal(result.status, "completed", JSON.stringify(result));
    assert.equal(result.native_stop_confirmed, true);
    return result;
  }
  assert.fail("Claude did not reach a terminal status before the test deadline");
}

test("live Claude packet: idle writer handoff, same-session challenge and fresh reconstruction",
  { skip: process.platform !== "win32" }, async t => {
    // Refuse a missing, inaccessible or occupied destination before spending any turns.
    const file = process.env.PARA_REVIEW_RECEIPT;
    const receipt = file ? openSync(file, "wx", 0o600) : undefined;
    if (receipt !== undefined) t.after(() => closeSync(receipt));
    // Node runs after hooks in registration order. Close both peers before
    // deleting the workspace, including when a check fails with a turn in flight.
    const cleanup = [];
    const scope = { after: fn => cleanup.unshift(fn) };
    t.after(async () => {
      const errors = [];
      for (const fn of cleanup) {
        try { await fn(); } catch (error) { errors.push(error); }
      }
      if (errors.length) throw new AggregateError(errors, "Live peer cleanup failed");
    });
    const root = workspace(scope);
    const binary = execFileSync("where.exe", ["claude.exe"], { encoding: "utf8" }).trim().split(/\r?\n/)[0];
    const [a, c] = await Promise.all(["A", "C"].map(id => connect(scope, root, "packet", binary, id)));
    const { dir, workspace_id, ledger_id } = route(root);
    const address = (r, selector) => ({ workspace_id, ledger_id, exchange_id: r.exchange_id, selector });
    const marker = randomBytes(6).toString("hex");
    const first = { credential: prepareCapability(),
      question: "Review this averaging algorithm for unequal shard sizes. No tools. Write exactly two plain lines. " +
        "Line one: Review " + marker + ". Line two starts with Finding 11 and gives severity, reason and numbers in under 45 words.",
      evidence: "r1. The coordinator takes the arithmetic mean of two shard means. " +
        "Target: mean over all rows. Shard A = [0]. Shard B = [12,12,12]." };
    const x1 = await finish(a, await a("submit", first), first.credential);
    const r1 = await readText(c, address(x1, "reply"));
    const index = r1.text.indexOf("Finding 11");
    assert.ok(index > 0, "expected an addressable Finding 11 after a header");
    const passage = r1.text.slice(index).trimEnd();
    const start = Buffer.byteLength(r1.text.slice(0, index));
    const end = start + Buffer.byteLength(passage);
    assert.ok(!passage.includes(marker));
    const challenge = { exchange_id: x1.exchange_id, sha256: r1.sha256, start, end };
    const question = "Challenge Finding 11 using the supplied revision. State which revision your conclusion covers. " +
      "Start with Finding 11, include the numerical answer and severity in under 55 words. No tools. " +
      "End with the previous Review header code only if available, otherwise write UNKNOWN.";
    const second = { credential: prepareCapability(), question,
      evidence: "r1 verified call graph: shard means → unweighted arithmetic mean. Shards [0] and [12,12,12]. " +
        "The author claims the reported result is already the mean over rows. Check that claim.",
      challenge: { ...challenge, mode: "native_resume" } };
    // A's MCP connection remains open and idle until C owns the second exchange.
    const accepted = await c("submit", second);
    assert.equal(accepted.status, "pending", JSON.stringify(accepted));
    const pending = await readText(a, address(accepted, "prompt"));
    const x2 = await finish(a, accepted, second.credential);
    assert.ok(pending.text.endsWith(passage));
    assert.ok(!pending.text.includes(marker));
    assert.deepEqual(await c("submit", second), x2);
    assert.equal((await a("inspect", { id: x2.exchange_id, credential: first.credential })).error, "FORBIDDEN");
    const third = { credential: prepareCapability(), question,
      evidence: "r2 changed call graph: sum of shard totals divided by total row count. " +
        "Shards [0] and [12,12,12]. Target: mean over rows. Does the earlier finding still apply?",
      challenge: { ...challenge, mode: "reconstruction" } };
    const x3 = await finish(a, await c("submit", third), third.credential);
    assert.equal((await a("stats")).launches, 1);
    assert.equal((await c("stats")).launches, 2);
    const ledger = readPublished(root);
    const rows = ledger.rows();
    assert.equal(rows.length, 10);
    const exchanges = [x1, x2, x3].map((r, index) => {
      const { exchange_id } = r;
      const entry = rows.find(row => row.record_type === "exchange_acceptance" && row.exchange_id === exchange_id);
      const terminal = rows.find(row => row.record_type === "exchange" && row.exchange_id === exchange_id);
      assert.equal(r.assignment_id, x1.assignment_id);
      assert.equal(entry.writer_generation, entry.native_lease_generation);
      assert.equal(entry.binding.sender.participant_id, index ? "C" : "A");
      assert.equal(entry.binding.sender.strength, "asserted");
      assert.equal(terminal.session_relation, ["fresh", "resume_observed", "reconstruction"][index]);
      const reply = ledger.read(address(r, "reply"), { sha256: terminal.report.sha256, maxBytes: 65536 });
      assert.equal(reply.bytes, terminal.report.bytes);
      assert.match(reply.text, /Finding 11/i);
      if (index) {
        const cite = entry.citations[0];
        assert.equal(cite.target_sha256, r1.sha256);
        assert.deepEqual(cite.target, r1.address);
        assert.equal(cite.excerpt.content.text, passage);
        assert.equal(cite.excerpt.start, start);
        assert.equal(cite.excerpt.end, end);
        assert.ok(entry.prompt.text.endsWith(passage) && entry.prompt.text.includes(entry.inputs[0].text));
        assert.ok(!entry.prompt.text.includes(marker));
      }
      const raw = terminal.trace.raw;
      const capture = readFileSync(join(dir, raw.relative_ref));
      assert.equal(createHash("sha256").update(capture).digest("hex"), raw.sha256);
      const frames = capture.toString("utf8").trimEnd().split("\n").map(line => JSON.parse(line));
      const result = frames[terminal.native.source.frame_index];
      assert.equal(result.uuid, terminal.native.turn_id);
      assert.equal(result.result, reply.text);
      assert.equal(result.session_id, terminal.native.conversation_id);
      assert.equal(terminal.delivery.events[0].evidence.ref, entry.prompt.sha256);
      return { summary: ledger.summary(exchange_id), writer_generation: entry.writer_generation,
        prompt: entry.prompt, inputs: entry.inputs, reply, raw, header_echo: reply.text.includes(marker),
        usage: { input_tokens: result.usage?.input_tokens, output_tokens: result.usage?.output_tokens,
          cache_read_input_tokens: result.usage?.cache_read_input_tokens,
          cache_creation_input_tokens: result.usage?.cache_creation_input_tokens } };
    });
    const [one, two, three] = exchanges;
    assert.notEqual(one.writer_generation, two.writer_generation);
    assert.deepEqual(one.summary.binding.receiver, two.summary.binding.receiver);
    assert.equal(one.summary.native.conversation_id, two.summary.native.conversation_id);
    assert.notEqual(one.summary.native.conversation_id, three.summary.native.conversation_id);
    assert.notEqual(one.summary.binding.receiver.session_id, three.summary.binding.receiver.session_id);
    assert.equal(new Set(exchanges.map(e => e.summary.native.turn_id)).size, 3);
    if (receipt !== undefined) {
      writeFileSync(receipt, JSON.stringify({
        challenge, passage, launches: { A: 1, C: 2 }, exchanges,
      }, null, 2) + "\n");
    }
  });
