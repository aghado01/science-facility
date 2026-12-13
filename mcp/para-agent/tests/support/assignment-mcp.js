// Disposable trusted stdio peer for the process suites. Never registered by the public server.
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { McpServer, StdioServerTransport, z } from "../../src/deps.ts";
import { AssignmentService } from "../../src/v3/service.ts";
import { claudeProfile } from "../../src/v3/claude-profile.ts";
import { reviewRequest } from "../../src/v3/review.ts";
import { readPublished } from "../../src/v3/snapshot.ts";
import { completion } from "./assignment-fixture.js";

const [root, mode, binary, participant] = process.argv.slice(2);
const server = new McpServer({ name: "assignment-fixture", version: "1" });
const ready = Promise.withResolvers();
const finish = Promise.withResolvers();
let probes = 0, launches = 0, admissions = 0;
const profile = mode === "packet" ? claudeProfile(root, binary) : null;
const service = new AssignmentService(root, profile ? {
  ...profile,
  async run(a, signal) {
    launches++;
    return profile.run(a, signal);
  },
} : {
  async ready() {
    probes++;
    if (mode === "pause") await ready.promise;
  },
  async run(acceptance) {
    launches++;
    appendFileSync(join(root, "launches"), acceptance.exchange_id + "\n");
    if (mode === "after-launch") process.exit(31);
    if (mode === "pause") await finish.promise;
    return completion(acceptance);
  },
}, {
  afterAcceptanceSync() { if (mode === "before-launch") process.exit(32); },
  afterTerminalSync() { if (mode === "before-marker") process.exit(33); },
  afterAcquire() {
    if (mode !== "race") return;
    // Hold the lock through the competing admission, including its busy response.
    appendFileSync(join(root, "winners"), process.pid + "\n");
    const deadline = Date.now() + 15_000;
    const barrier = new Int32Array(new SharedArrayBuffer(4));
    while (!existsSync(join(root, "release"))) {
      if (Date.now() > deadline) throw new Error("race test barrier timed out");
      Atomics.wait(barrier, 0, 0, 10);
    }
  },
});

async function perform(op, data, signal) {
  if (profile && (op === "submit" || op === "drop")) {
    // No caller-supplied native ids, principals, bindings or raw intents in this mode.
    if (data.credential?.principal !== undefined) throw new Error("Expected a capability");
    data = reviewRequest(root, { strength: "asserted", participant_id: participant }, data);
  }
  switch (op) {
    case "submit": case "drop": {
      const result = await service.submit(data, signal);
      admissions++;
      // The client can cancel just this RPC after admission. No receipt reaches it.
      if (op === "drop" && !signal.aborted) {
        await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
      }
      return result;
    }
    case "stats": return { probes, launches, admissions };
    case "ready": ready.resolve(); return true;
    case "finish": finish.resolve(); return true;
    case "recover": return service.recover(data);
    case "inspect": return service.inspect(data.id, data.credential);
    case "wait": return service.wait(data.id, data.credential, data.ms, signal);
    case "read": {
      const snapshot = readPublished(root);
      return snapshot?.read(data.address ?? data, data.options) ?? null;
    }
    default: throw new Error("Unknown fixture operation");
  }
}

server.registerTool("exercise", { inputSchema: { op: z.string(), args: z.string() } },
  async ({ op, args }, { signal }) => {
    let value;
    try {
      value = await perform(op, JSON.parse(args), signal);
    } catch (error) {
      value = { error: error.code ?? "UNKNOWN", message: error.message };
    }
    return { content: [{ type: "text", text: JSON.stringify(value) }] };
  });
await server.connect(new StdioServerTransport());
