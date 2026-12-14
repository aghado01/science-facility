import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { workspace } from "./support/assignment-fixture.js";
import { connectLive } from "./support/live-server.js";

const reviewers = ["codex", "claude", "agy"];
const models = ["gpt-6.3-astra", "claude-opus-5-5", "gemini-4-neon-high"];
const evidence = [
  "Each packet contains k ordered 64-symbol blocks (1 <= k <= 65535). Every block has counts A..F = 30,16,8,5,3,2 in arbitrary order. Counts and alphabet are shared. Blocks may differ.",
  "All formats begin with unsigned 16-bit k. H adds six 3-bit canonical binary prefix lengths 1,2,3,4,5,5 for A..F once then encodes symbols.",
  "R uses a fixed-width lexicographic rank per block. J uses one fixed-width lexicographic rank over the ordered packet. Both use minimum sufficient widths and no other header.",
  "Every format is MSB-first, with zero padding to a byte boundary only at packet end. The format is known externally.",
  "Claim: as soon as J saves even one bit over R, it saves a byte, and from then on it always saves bytes.",
].join("\n");
const question = "Audit the claim. Find the first bit and byte savings, check persistence through k=10, and show decisive widths and byte counts. Explain lossless decoding and in what sense H is optimal. Give checkable math in <=180 words. No tools or files.";
const critique = "Audit the quoted peer and your earlier answer independently. Correct any errors in either, or identify a concrete limit. Show decisive numbers and how to verify them without rounding risk. <=140 words. No tools or files.";
const binary = name => execFileSync("where.exe", [name + ".exe"], { encoding: "utf8" }).trim().split(/\r?\n/)[0];

async function call(client, name, args) {
  const r = await client.callTool({ name, arguments: args });
  assert.notEqual(r.isError, true, r.content[0].text);
  return r.structuredContent;
}

async function round(client, packets) {
  const jobs = [];
  for (const fields of packets) {
    const next = jobs.length && !fields.resume_from ? { ...fields, peer_of: jobs[0].receipt.exchange_id } : fields;
    const operation = next.peer_of || next.resume_from ? "continue" : "submit";
    const packet = { ...await call(client, "assignment_prepare", { operation }), ...next, deadline_ms: 480000 };
    const receipt = await call(client, "assignment_submit", packet);
    jobs.push({ packet, receipt });
  }
  return Promise.all(jobs.map(async ({ packet, receipt }) => {
    const deadline = Date.now() + packet.deadline_ms + 15000;
    let done = receipt;
    while (done.status === "pending" && Date.now() < deadline) {
      done = await call(client, "assignment_status", { attempt: packet.attempt, wait_ms: 15000 });
    }
    assert.equal(done.status, "completed", JSON.stringify(done));
    assert.equal(done.exchange_id, receipt.exchange_id);
    const { result } = await call(client, "assignment_read", {
      query: { op: "read", exchange_id: done.exchange_id, selector: "reply", maxBytes: 8192 },
    });
    assert.equal(result.next_offset, null);
    return { packet, done, quote: { exchange_id: done.exchange_id, sha256: result.sha256, start: 0, end: result.bytes } };
  }));
}

test("three independent CLI histories resume after restart for a cyclic peer challenge",
  { skip: process.platform !== "win32" }, async t => {
    const root = process.env.PARA_TRIAD_WORKSPACE || workspace(t);
    if (process.env.PARA_TRIAD_WORKSPACE) mkdirSync(root);
    const env = { PARA_ASSIGNMENT_CLAUDE: binary("claude"), PARA_ASSIGNMENT_AGY: binary("agy"),
      PARA_ASSIGNMENT_CODEX: binary("codex"), PARA_ASSIGNMENT_RESUME: reviewers.join(","),
      PARA_ASSIGNMENT_SENDER: process.env.PARA_ASSIGNMENT_SENDER || "test-host" };
    const connect = async options => {
      const host = await connectLive("triad", root, options);
      t.after(() => host.close());
      return host;
    };
    const host = await connect(env);
    const first = await round(host, reviewers.map((reviewer, i) => i ? { reviewer } : { reviewer, question, evidence }));
    await host.close();
    const next = await connect(env);
    const second = await round(next, reviewers.map((reviewer, i) => ({ reviewer, evidence, question: critique,
      resume_from: first[i].done.exchange_id, challenge: first[(i + 1) % reviewers.length].quote })));
    await next.close();

    const reader = await connect({ PARA_ASSIGNMENT_CLAUDE: "offline", PARA_ASSIGNMENT_AGY: "offline",
      PARA_ASSIGNMENT_CODEX: "offline", PARA_ASSIGNMENT_RESUME: reviewers.join(","), PARA_ASSIGNMENT_SENDER: env.PARA_ASSIGNMENT_SENDER });
    const assignment_id = first[0].done.assignment_id;
    const { result: { items } } = await call(reader, "assignment_read", { query: { op: "list", assignment_id } });
    assert.equal(items.length, 6);
    assert.equal(new Set(items.slice(0, 3).map(x => x.prompt_sha256)).size, 1);
    assert.deepEqual(items.map(x => x.observed_model), [...models, ...models]);
    assert.equal(new Set(items.map(x => x.binding.receiver.session_id)).size, 3);
    for (const [i, { packet, done }] of second.entries()) {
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
    console.log("PARA_LIVE_EVIDENCE", JSON.stringify({ assignment_id, sha256: output.sha256,
      exchanges: items.map(x => ({ id: x.exchange_id, model: x.observed_model, relation: x.session_relation, usage: x.usage })) }));
  });
