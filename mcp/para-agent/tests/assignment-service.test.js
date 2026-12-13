import test from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { appendFileSync, cpSync, existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { AssignmentService } from "../src/v3/service.ts";
import { WorkspaceTranscript } from "../src/v3/assembler.ts";
import { WorkspaceWriter } from "../src/v3/store.ts";
import { readPublished, route } from "../src/v3/snapshot.ts";
import { attemptReference, failure, makeAcceptance, prepare } from "../src/v3/protocol.ts";
import { completion, request, workspace } from "./support/assignment-fixture.js";

const ready = async () => {};
const normal = { ready, run: async a => completion(a) };
const wait = (s, r, q) => s.wait(r.exchange_id, q.credential, 3000);
const changeProof = q => ({ ...q.credential, secret: request().credential.secret });

test("receipt recovery needs only the saved reference and never takes ownership", async t => {
  const root = workspace(t), q = request();
  const ref = attemptReference(q);
  const peer = new AssignmentService(root, { ready: assert.fail, run: assert.fail }, { afterAcquire: assert.fail });
  const unavailable = { code: "ATTEMPT_UNAVAILABLE" };
  assert.throws(() => peer.recover(ref), unavailable);
  assert.equal(existsSync(route(root).dir), false);
  const writer = new AssignmentService(root, normal);
  const result = await wait(writer, await writer.submit(q), q);
  q.credential.secret = "mutated";
  q.intent.prompt.text = "irrelevant";
  assert.deepEqual(peer.recover(ref), result);
  assert.deepEqual(Object.keys(ref).sort(), ["credential", "operation"]);
  for (const bad of [
    undefined, {}, { credential: ref.credential }, { ...ref, operation: "continue" },
    { ...ref, credential: q.credential }, { ...ref, credential: { key: ref.credential.key } },
  ]) assert.throws(() => peer.recover(bad), unavailable);
  const elsewhere = new AssignmentService(workspace(t), normal);
  assert.throws(() => elsewhere.recover(ref), unavailable);
  assert.equal(JSON.stringify(result).includes(ref.credential.secret), false);
});

test("pending owner and peer waits replay only at entry and expiry when publication is unchanged", async t => {
  const root = workspace(t), q = request(), finish = Promise.withResolvers();
  const owner = new AssignmentService(root, {
    ready, async run(a) { await finish.promise; return completion(a); },
  });
  const peer = new AssignmentService(root, normal);
  const pending = await owner.submit(q);
  t.after(() => finish.resolve());
  const replay = t.mock.method(WorkspaceTranscript, "replay");
  const observe = s => s.wait(pending.exchange_id, q.credential, 175);
  assert.deepEqual(await Promise.all([observe(owner), observe(peer)]), [pending, pending]);
  assert.equal(replay.mock.callCount(), 4);
  assert.equal(peer.cancel(pending.exchange_id, q.credential), false);
  const local = wait(owner, pending, q), remote = wait(peer, pending, q);
  finish.resolve();
  const [a, b] = await Promise.all([local, remote]);
  assert.equal(a.status, "completed");
  assert.deepEqual(a, b);
});

test("detaching many owner waiters leaves the job live and releases signal listeners", async t => {
  const root = workspace(t), q = request(), finish = Promise.withResolvers();
  let launches = 0;
  const s = new AssignmentService(root, {
    ready, async run(a) { launches++; await finish.promise; return completion(a); },
  });
  const pending = await s.submit(q);
  t.after(() => finish.resolve());
  const id = pending.exchange_id;
  await assert.rejects(s.wait(id, changeProof(q), 500), { code: "FORBIDDEN" });
  const long = new AbortController();
  const remaining = s.wait(id, q.credential, 2 ** 32, long.signal);
  for (let i = 0; i < 12; i++) {
    const c = new AbortController();
    const gone = assert.rejects(s.wait(id, q.credential, 3000, c.signal), { name: "AbortError" });
    c.abort();
    await gone;
    assert.deepEqual(getEventListeners(c.signal, "abort"), []);
  }
  const second = wait(s, pending, q);
  const replay = t.mock.method(WorkspaceTranscript, "replay");
  finish.resolve();
  const results = await Promise.all([remaining, second]);
  assert.equal(replay.mock.callCount(), 1, "one verified snapshot serves both local waiters");
  assert.equal(results[0].status, "completed");
  assert.deepEqual(results[1], results[0]);
  assert.deepEqual(getEventListeners(long.signal, "abort"), []);
  assert.equal(launches, 1);
});

test("early waiter abort and reentrant readiness still produce a single launch and acceptance", async t => {
  const root = workspace(t);
  const original = request();
  const req = structuredClone(original);
  const gate = Promise.withResolvers(), running = Promise.withResolvers();
  const controller = new AbortController();
  let probes = 0, launches = 0, joined;
  const service = new AssignmentService(root, {
    async ready(intent) {
      probes++;
      if (probes === 1) joined = service.submit(original);
      intent.prompt.text = "readiness cannot change the submitted bytes";
      await gate.promise;
    },
    async run(a) {
      launches++;
      await running.promise;
      return completion(a);
    },
  });
  const lost = assert.rejects(service.submit(req, controller.signal), { name: "AbortError" });
  req.intent.prompt.text = "mutated by the caller";
  await tick();
  controller.abort();
  await lost;
  assert.equal(probes, 1);
  assert.equal(launches, 0);
  const changed = { ...request("B", "other"), credential: original.credential };
  await assert.rejects(service.submit(changed), { code: "IDEMPOTENCY_CONFLICT" });
  await assert.rejects(service.submit({ ...changed, credential: changeProof(original) }), { code: "FORBIDDEN" });
  gate.resolve();
  const result = await joined;
  assert.deepEqual(await service.submit(original), result);
  const id = result.exchange_id;
  const abort = new AbortController();
  const detached = assert.rejects(service.wait(id, original.credential, 3000, abort.signal), { name: "AbortError" });
  abort.abort();
  await detached;
  assert.equal((await service.wait(id, original.credential, 0)).status, "pending");
  assert.throws(() => service.cancel(id, changeProof(original)), { code: "FORBIDDEN" });
  const waiting = wait(service, result, original);
  running.resolve();
  const done = await waiting;
  assert.equal(done.status, "completed");
  assert.deepEqual(await service.submit(original), done);
  assert.equal(probes, 1);
  assert.equal(launches, 1);
  const bytes = readFileSync(route(root).journal, "utf8");
  for (const secret of Object.values(original.credential)) {
    assert.ok(!bytes.includes(secret));
    assert.ok(!JSON.stringify(done).includes(secret));
  }
  assert.equal(readPublished(root).rows()[1].prompt.text, original.intent.prompt.text);
});

test("host-bound retries authorize before disclosing intent or response", async t => {
  const root = workspace(t), q = request();
  const registration = { resolvePrincipal: p => p === "verified-A"
    ? { strength: "host_bound", participant_id: "A" } : undefined };
  const s = new AssignmentService(root, normal, registration);
  q.intent.binding.sender = { strength: "host_bound", participant_id: "A" };
  await assert.rejects(s.submit(q), { code: "FORBIDDEN" });
  assert.equal(existsSync(route(root).dir), false);
  q.credential = { key: "host-key", principal: "verified-A" };
  await assert.rejects(new AssignmentService(root, normal).submit(q), { code: "FORBIDDEN" });
  q.intent.binding.sender.participant_id = "C";
  await assert.rejects(s.submit(q), { code: "FORBIDDEN" });
  q.intent.binding.sender.participant_id = "A";
  const done = await wait(s, await s.submit(q), q);
  const other = { key: "host-key", principal: "verified-C" };
  const ref = attemptReference(q);
  assert.deepEqual(new AssignmentService(root, normal, registration).recover(ref), done);
  assert.throws(() => s.recover({ ...ref, credential: other }), { code: "ATTEMPT_UNAVAILABLE" });
  assert.throws(() => s.inspect(done.exchange_id, other), { code: "FORBIDDEN" });
  await assert.rejects(s.submit({ ...q, credential: other }), { code: "FORBIDDEN" });
  assert.deepEqual(await new AssignmentService(root, normal, registration).submit(q), done);
  for (const change of [
    { deadline_ms: 250 }, { report: "none" }, { inputs: [q.intent.prompt] },
    { binding: { ...q.intent.binding, profile_id: "other" } },
  ]) {
    await assert.rejects(s.submit({ ...q, intent: { ...q.intent, ...change } }), { code: "IDEMPOTENCY_CONFLICT" });
  }
});

test("preflight failure releases the lease, rejects unsupported modes and writes no acceptance", async t => {
  const root = workspace(t);
  const q = request();
  const service = new AssignmentService(root, { ready() { throw new Error("unavailable"); }, run: assert.fail });
  await assert.rejects(service.submit(q), /unavailable/);
  assert.equal(readPublished(root).rows().length, 1);
  const other = new AssignmentService(root, normal);
  const resume = { ...q.intent, continuation: { mode: "native_resume", conversation_id: "N", store_id: "S" } };
  await assert.rejects(other.submit({ ...q, intent: resume }), { code: "UNSUPPORTED_RESUME" });
  const orphan = { ...q.intent, operation: "continue", assignment_id: "orphan" };
  await assert.rejects(other.submit({ ...q, intent: orphan }), { code: "UNKNOWN_ASSIGNMENT" });
  assert.equal((await wait(other, await other.submit(q), q)).status, "completed");
});

test("distinct active lanes retain ownership until the last job finishes", async t => {
  const root = workspace(t);
  const gate = Promise.withResolvers();
  const s = new AssignmentService(root, { ready, async run(a) {
    if (a.binding.lane_id === "lane-B") await gate.promise;
    return completion(a);
  } });
  const b = request(), c = request("C");
  const first = await s.submit(b);
  await assert.rejects(s.submit(request()), { code: "CONVERSATION_BUSY" });
  const next = await s.submit(c);
  assert.equal((await wait(s, next, c)).status, "completed");
  assert.equal(WorkspaceWriter.tryOpen(root), null);
  gate.resolve();
  await wait(s, first, b);
  const writer = WorkspaceWriter.tryOpen(root);
  try {
    assert.equal(writer.ledger.summary(next.exchange_id).exchange_index, 0);
    assert.equal(writer.ledger.summary(first.exchange_id).exchange_index, 1);
  } finally { writer.close(); }
});

test("cancel requests termination and records an adapter-confirmed stop separately", async t => {
  const root = workspace(t), q = request();
  const service = new AssignmentService(root, { ready, async run(a, signal) {
    await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
    return { ...failure(a, "CANCELLED", "interrupted"), native_stop_confirmed: true };
  } });
  const r = await service.submit(q);
  assert.equal(service.cancel(r.exchange_id, q.credential), true);
  assert.equal(service.cancel(r.exchange_id, q.credential), false);
  const done = await wait(service, r, q);
  assert.equal(done.status, "interrupted");
  assert.equal(done.native_stop_confirmed, true);
  assert.equal(service.cancel(r.exchange_id, q.credential), false);
});

test("deadline quarantines an unresponsive execution and a late completion cannot replace it", async t => {
  const root = workspace(t), q = request();
  q.intent.deadline_ms = 10;
  const late = Promise.withResolvers();
  let launches = 0;
  const service = new AssignmentService(root, { ready, async run(a) {
    launches++;
    await late.promise;
    return completion(a);
  } });
  const r = await service.submit(q);
  const done = await wait(service, r, q);
  assert.equal(done.status, "timeout");
  assert.equal(done.native_stop_confirmed, false);
  late.resolve();
  await tick();
  assert.deepEqual(await service.submit(q), done);
  await assert.rejects(service.submit(request()), { code: "CONVERSATION_QUARANTINED" });
  assert.equal(launches, 1);
  assert.equal(readPublished(root).rows().length, 4);
});

test("readers never create storage or see unsynced tails, and writers reject tampered state", async t => {
  const root = workspace(t), q = request();
  const paths = route(root);
  assert.equal(readPublished(root), null);
  assert.deepEqual(readdirSync(root), []);
  const service = new AssignmentService(root, normal);
  const done = await wait(service, await service.submit(q), q);
  const stable = readFileSync(paths.journal);
  appendFileSync(paths.journal, '{"incomplete":');
  assert.equal(readPublished(root).summary(done.exchange_id).status, "completed");
  assert.throws(() => WorkspaceWriter.tryOpen(root), { code: "TORN_JOURNAL" });
  assert.ok(readFileSync(paths.journal).length > stable.length);
  const corrupt = Buffer.from(stable);
  corrupt[1] ^= 1;
  writeFileSync(paths.journal, corrupt);
  assert.throws(() => readPublished(root), { code: "PUBLISHED_DIGEST_MISMATCH" });
  assert.throws(() => WorkspaceWriter.tryOpen(root), { code: "PUBLISHED_DIGEST_MISMATCH" });
  writeFileSync(paths.journal, stable);
  const copied = workspace(t);
  cpSync(paths.dir, route(copied).dir, { recursive: true });
  assert.throws(() => WorkspaceWriter.tryOpen(copied), { code: "BOUNDARY_INVALID" });
  unlinkSync(route(copied).boundary);
  assert.throws(() => WorkspaceWriter.tryOpen(copied), { code: "WORKSPACE_MISMATCH" });
  unlinkSync(paths.boundary);
  assert.equal(readPublished(root), null);
  assert.deepEqual(await service.submit(q), done);
});

test("a peer revalidates the journal on expiry even when the marker is unchanged", async t => {
  const root = workspace(t), q = request();
  const w = WorkspaceWriter.tryOpen(root);
  const a = makeAcceptance(prepare(root, q), w.header, w.generation);
  try { w.accept(a); } finally { w.close(); }
  const peer = new AssignmentService(root, normal);
  const pending = peer.wait(a.exchange_id, q.credential, 100);
  const { journal } = route(root);
  const bytes = readFileSync(journal);
  bytes[1] ^= 1;
  writeFileSync(journal, bytes);
  await assert.rejects(pending, { code: "PUBLISHED_DIGEST_MISMATCH" });
});

test("a poisoned writer cannot dispatch after an ambiguous acceptance and recovers only once", t => {
  const root = workspace(t), q = request();
  const w = WorkspaceWriter.tryOpen(root, { afterAcceptanceSync() { throw new Error("publication failed"); } });
  const a = makeAcceptance(prepare(root, q), w.header, w.generation);
  try {
    assert.throws(() => w.accept({ ...a, writer_generation: "stale" }), { code: "WRITER_MISMATCH" });
    assert.throws(() => w.accept(a), /publication failed/);
    assert.throws(() => w.accept(a), { code: "WRITER_POISONED" });
    assert.equal(readPublished(root).summary(a.exchange_id), null);
  } finally { w.close(); }
  assert.throws(() => w.commit(a.exchange_id, completion(a)), { code: "WRITER_CLOSED" });
  for (let i = 0; i < 2; i++) {
    const recovered = WorkspaceWriter.tryOpen(root);
    try {
      assert.equal(recovered.ledger.summary(a.exchange_id).status, "interrupted");
      assert.equal(recovered.ledger.summary(a.exchange_id).failure_code, "WRITER_RECOVERY");
      assert.equal(recovered.ledger.rows().length, 4);
    } finally { recovered.close(); }
  }
});

test("a failed marker write reaches all local waiters and recovery repairs only the marker", async t => {
  const root = workspace(t), q = request(), finish = Promise.withResolvers();
  const fault = new Error("lost marker");
  let runs = 0;
  const s = new AssignmentService(root, {
    ready, async run(a) { runs++; await finish.promise; return completion(a); },
  }, { afterTerminalSync() { throw fault; } });
  const receipt = await s.submit(q);
  const waiting = Promise.all([1, 2].map(() => assert.rejects(wait(s, receipt, q), err => err === fault)));
  finish.resolve();
  await waiting;
  assert.throws(() => s.recover(attemptReference(q)), err => err === fault);
  const peer = new AssignmentService(root, normal);
  assert.deepEqual(peer.recover(attemptReference(q)), receipt);
  const repaired = await s.submit(q);
  assert.equal(repaired.exchange_id, receipt.exchange_id);
  assert.equal(repaired.status, "completed");
  assert.deepEqual(s.recover(attemptReference(q)), repaired);
  assert.equal(runs, 1);
  assert.equal(readPublished(root).rows().at(-1).recovered, true);
});

test("invalid adapter output terminalizes once without publishing an invented reply", async t => {
  const root = workspace(t), q = request();
  let launches = 0;
  const s = new AssignmentService(root, { ready, async run(a) {
    launches++;
    const result = completion(a);
    result.records[0].text = "unverified";
    return result;
  } });
  const failed = await wait(s, await s.submit(q), q);
  assert.equal(failed.status, "failed");
  assert.equal(failed.failure_code, "INVALID_ADAPTER_OBSERVATION");
  assert.deepEqual(await s.submit(q), failed);
  assert.equal(launches, 1);
  const published = readPublished(root);
  assert.equal(published.accept, undefined);
  assert.equal(published.summary(failed.exchange_id).reply_sha256, null);
  assert.equal(published.rows().length, 4);
});
