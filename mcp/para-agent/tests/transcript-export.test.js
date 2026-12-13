import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { exportTranscript, exportWorkspaceTranscript } from "../src/transcript-export.ts";
import { reconstruct } from "../src/v3/reconstruction.ts";
import { AssignmentService } from "../src/v3/service.ts";
import { route } from "../src/v3/snapshot.ts";
import { completion, request, workspace } from "./support/assignment-fixture.js";

const rows = JSON.parse(readFileSync(new URL("./fixtures/transcript-v3/interleaved.json", import.meta.url)));
const script = fileURLToPath(new URL("../scripts/export-transcript.mjs", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8", windowsHide: true });

test("the timeline preserves interleaving and each acceptance retains its own outcome", () => {
  const { markdown, turns, replies } = reconstruct(rows).transcript();
  assert.equal(turns, 2);
  assert.equal(replies, 1);
  assert.deepEqual([...markdown.matchAll(/^\| .*? \| \[(\d+)\]\(#turn-\d+\) \| (Prompt|Final reply|interrupted) \|/gm)]
    .map(m => [m[1], m[2]]), [["1","Prompt"], ["2","Prompt"], ["2","Final reply"], ["1","interrupted"]]);
  const [, first, second] = markdown.split(/^## Turn \d+$/m);
  assert.match(first, /Check finding 11/);
  assert.match(first, /WRITER_INTERRUPTED/);
  assert.doesNotMatch(first, /No path/);
  assert.match(second, /What does the supplied graph say/);
  assert.match(second, /@C\/fixture-model#[a-f0-9]{8}/);
  assert.match(second, /No path to the caller in r2/);
  assert.doesNotMatch(markdown, /verifier_sha256|key_sha256|\.trace|writer_generation/);
  const subset = reconstruct(rows, ["X1"]).transcript();
  assert.equal(subset.turns, 1);
  assert.doesNotMatch(subset.markdown, /What does the supplied graph|fixture-model|No path/);
  const pending = reconstruct(rows.slice(0, 3)).transcript();
  assert.equal(pending.replies, 0);
  assert.match(pending.markdown, /pending/);
  assert.doesNotMatch(pending.markdown, /WRITER_INTERRUPTED|No path/);
});

test("saved JSONL and row arrays give identical, reproducible Markdown without overwriting edits", t => {
  const root = workspace(t);
  const array = join(root, "export.json"), lines = join(root, "export.jsonl"), out = join(root, "Review notes.md");
  writeFileSync(array, JSON.stringify(rows));
  writeFileSync(lines, rows.map(row => JSON.stringify(row) + "\n").join(""));
  const cli = run(array, "--assignment", "review", "--out", out);
  assert.equal(cli.status, 0, cli.stderr);
  const receipt = JSON.parse(cli.stdout);
  assert.deepEqual(exportTranscript(lines, "review", out), receipt);
  assert.equal(readFileSync(out).length, receipt.bytes);
  writeFileSync(lines, rows.map(row => JSON.stringify(row)).join("\r\n"));
  assert.deepEqual(exportTranscript(lines, "review", out), receipt);
  assert.throws(() => exportTranscript(lines, "elsewhere"), { code: "SOURCE_UNAVAILABLE" });
  writeFileSync(out, "operator's notes");
  assert.throws(() => exportTranscript(lines, "review", out), { code: "EXPORT_EXISTS" });
  assert.equal(readFileSync(out, "utf8"), "operator's notes");
  const bad = join(root, "bad.md");
  appendFileSync(lines, '{"private text":');
  const failed = run(lines, "--out", bad);
  assert.notEqual(failed.status, 0);
  assert.doesNotMatch(failed.stderr, /private text/);
  assert.equal(existsSync(bad), false);
});

test("live exports respect publication, distinguish sessions and retain long Unicode and fenced blocks", async t => {
  const root = workspace(t), paths = route(root);
  assert.throws(() => exportWorkspaceTranscript(root), { code: "NO_PUBLICATION" });
  assert.equal(existsSync(paths.dir), false);
  const service = new AssignmentService(root, {
    async ready() {},
    async run(a) {
      const result = completion(a);
      result.model = { id: "same-model", source: result.records[0].source };
      return result;
    },
  });
  const prompts = ["🧪".repeat(18000) + "\n\n```ts\n## Turn 777\n```", "Unrelated work"];
  const receipts = [];
  for (const [i, prompt] of prompts.entries()) {
    const q = request("instance-" + i, prompt);
    q.intent.binding.receiver.participant_id = "researcher";
    const accepted = await service.submit(q);
    const done = await service.wait(accepted.exchange_id, q.credential, 5000);
    assert.equal(done.status, "completed");
    receipts.push(done);
  }
  appendFileSync(paths.journal, '{"unpublished":"private tail"}\n');
  const report = exportWorkspaceTranscript(root);
  assert.deepEqual(exportTranscript(paths.journal), report);
  const text = readFileSync(report.path, "utf8");
  assert.equal(new Set(text.match(/@researcher\/same-model#[a-f0-9]+/g)).size, 2);
  assert.equal(text.match(/🧪/gu).length, 36000);
  assert.match(text, /> ```ts\n> ## Turn 777\n> ```/);
  assert.doesNotMatch(text, /^## Turn 777|private tail/m);
  const first = exportWorkspaceTranscript(root, receipts[0].assignment_id);
  assert.equal(first.turns, 1);
  assert.doesNotMatch(readFileSync(first.path, "utf8"), /Unrelated work/);
  const damaged = readFileSync(paths.journal);
  damaged[1] ^= 1;
  writeFileSync(paths.journal, damaged);
  assert.throws(() => exportWorkspaceTranscript(root), { code: "PUBLISHED_DIGEST_MISMATCH" });
});
