import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const reviewers = ["codex", "claude", "agy"];
const models = ["gpt-6.3-astra", "claude-opus-5-5", "gemini-4-neon-high"];
const words = ["RED", "GREEN", "BLUE"];
const question = "Remember the supplied label. Reply exactly RED GREEN BLUE. No tools.";
const follow = "Reply only with the earlier label, one space, then the quoted word. No tools.";

async function call(client, name, args) {
  const r = await client.callTool({ name, arguments: args });
  assert.notEqual(r.isError, true, r.content[0].text);
  return r.structuredContent;
}

async function finish(client, packet, receipt) {
  let done = receipt;
  while (done.status === "pending") {
    done = await call(client, "assignment_status", { attempt: packet.attempt, wait_ms: 15000 });
  }
  assert.equal(done.status, "completed", JSON.stringify(done));
  assert.equal(done.exchange_id, receipt.exchange_id);
  const { result } = await call(client, "assignment_read", {
    query: { op: "read", exchange_id: done.exchange_id, selector: "reply", maxBytes: 256 },
  });
  assert.equal(result.next_offset, null);
  return { packet, done, result };
}

async function round(client, fields) {
  const jobs = [];
  let admissionError;
  try {
    for (const [i, reviewer] of reviewers.entries()) {
      const next = fields(i, jobs[0]?.receipt.exchange_id);
      const operation = next.resume_from || next.peer_of ? "continue" : "submit";
      const packet = { ...await call(client, "assignment_prepare", { operation }), reviewer, ...next };
      const receipt = await call(client, "assignment_submit", packet);
      jobs.push({ packet, receipt });
    }
  } catch (error) {
    admissionError = error;
  }
  // A failed sibling must not tear down the host while accepted turns are running.
  const results = await Promise.allSettled(jobs.map(j => finish(client, j.packet, j.receipt)));
  if (admissionError) throw admissionError;
  return results.map(r => {
    if (r.status === "rejected") throw r.reason;
    return r.value;
  });
}

// Only round one contains the random label. Each resumed thread gets a different
// single-word byte range from its neighbour's reply, never the full reply or label.
export async function exerciseTriad(connect) {
  const label = randomBytes(4).toString("hex");
  const host = await connect(false);
  const first = await round(host, (i, initial) => i ? { peer_of: initial } : { question, evidence: label });
  await host.close();
  for (const { result } of first) assert.equal(result.text.trim(), words.join(" "));

  const next = await connect(false);
  const second = await round(next, i => {
    const peer = first[(i + 1) % first.length];
    const start = Buffer.from(peer.result.text).indexOf(words[i]);
    return { question: follow, evidence: "", resume_from: first[i].done.exchange_id,
      challenge: { exchange_id: peer.done.exchange_id, sha256: peer.result.sha256, start, end: start + words[i].length } };
  });
  await next.close();

  const reader = await connect(true);
  const assignment_id = first[0].done.assignment_id;
  const { result: { items } } = await call(reader, "assignment_read", { query: { op: "list", assignment_id } });
  assert.equal(items.length, 6);
  assert.equal(new Set(items.slice(0, 3).map(x => x.prompt_sha256)).size, 1);
  assert.deepEqual(items.map(x => x.observed_model), [...models, ...models]);
  assert.equal(new Set(items.map(x => x.binding.receiver.session_id)).size, 3);
  for (const [i, { packet, done, result }] of second.entries()) {
    assert.equal(result.text.trim(), label + " " + words[i]);
    const { result: prompt } = await call(reader, "assignment_read", {
      query: { op: "read", exchange_id: done.exchange_id, selector: "prompt", maxBytes: 512 },
    });
    assert.equal(prompt.next_offset, null);
    assert.equal(prompt.text, follow + "\n\nSupplied evidence\n\n\nChallenged report passage\n" + words[i]);
    assert.ok(!prompt.text.includes(label));
    assert.deepEqual(await call(reader, "assignment_submit", packet), done);
    const a = items[i], b = items[i + 3];
    assert.equal(a.session_relation, "fresh");
    assert.equal(b.session_relation, "resume_observed");
    assert.equal(b.expected_head, a.exchange_id);
    assert.equal(a.native_session.conversation_id, b.native_session.conversation_id);
    assert.ok(a.usage && b.usage);
  }
  const output = await call(reader, "assignment_export", { assignment_id });
  assert.equal(output.replies, 6);
  const markdown = readFileSync(output.path, "utf8");
  for (const n of [2, 3, 1]) assert.ok(markdown.includes("challenges [turn " + n + "]"));
  return { assignment_id, sha256: output.sha256,
    exchanges: items.map(x => ({ id: x.exchange_id, model: x.observed_model, relation: x.session_relation, usage: x.usage })) };
}
