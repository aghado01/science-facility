// Real tool registration over stdio. Only the adapter and delivery barrier are fixtures.
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { registerAssignments } from "../../src/assignment-tools.ts";
import { McpServer, StdioServerTransport } from "../../src/deps.ts";
import { completion } from "./assignment-fixture.js";

const [root, mode] = process.argv.slice(2);
const server = new McpServer({ name: "public-assignment-fixture", version: "1" });
const transport = new StdioServerTransport();
async function released() {
  const deadline = Date.now() + 15000;
  while (!existsSync(join(root, "release"))) {
    if (Date.now() > deadline) throw new Error("fixture timed out waiting for release");
    await delay(10);
  }
}
if (mode === "pause") {
  const send = transport.send.bind(transport);
  let drop = true;
  transport.send = async (message, options) => {
    if (drop && message.result?.structuredContent?.status === "pending") {
      drop = false;
      await released();
      return;
    }
    return send(message, options);
  };
}

registerAssignments(server, root, {
  async ready() {
    if (mode === "offline") throw new Error("private host failure " + root);
  },
  async run(a) {
    appendFileSync(join(root, "launches"), a.exchange_id + "\n");
    if (mode === "pause") await released();
    const obs = completion(a);
    if (a.continuation.mode === "reconstruction") obs.session_relation = "reconstruction";
    return obs;
  },
}, mode === "cross" ? {
  sender: "codex",
  resume: "codex",
  codex: {
    async ready() {},
    reserveNative() {},
    async run(a) {
      appendFileSync(join(root, "launches"), a.exchange_id + "\n");
      const obs = completion(a);
      if (a.continuation.mode === "native_resume") obs.session_relation = "resume_observed";
      obs.model = { id: a.requested_model, source: obs.native.source };
      obs.usage = { scope: "codex_turn", source: obs.model.source, tokens: { output: 7 } };
      return obs;
    },
  },
  agy: {
    async ready() {},
    async run(a) {
      appendFileSync(join(root, "launches"), a.exchange_id + "\n");
      const obs = completion(a);
      obs.native.store_id = obs.native.turn_id = null;
      obs.session_relation = "unverified";
      obs.model = { id: a.requested_model, source: obs.native.source };
      return obs;
    },
  },
} : {});
await server.connect(transport);
