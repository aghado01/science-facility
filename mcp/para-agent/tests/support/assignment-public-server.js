// Real tool registration over stdio. Only the adapter and delivery barrier are fixtures.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { registerAssignments } from "../../src/assignment-tools.ts";
import { McpServer, StdioServerTransport } from "../../src/deps.ts";
import { completion } from "./assignment-fixture.js";
import { failure } from "../../src/v3/protocol.ts";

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

// Persist a single label per simulated native session across stdio host restarts.
const triad = {
  async ready() { if (mode === "triad-offline") throw new Error("offline"); },
  reserveNative() {},
  async run(a) {
    appendFileSync(join(root, "launches"), a.exchange_id + "\n");
    const file = join(root, a.binding.receiver.session_id + ".label");
    const resume = a.continuation.mode === "native_resume";
    const last = a.prompt.text.split("\n").at(-1);
    if (!resume) writeFileSync(file, last, { flag: "wx" });
    const obs = completion(a, resume ? readFileSync(file, "utf8") + " " + last : "RED GREEN BLUE\n");
    const app = a.binding.application_id;
    if (resume) obs.session_relation = "resume_observed";
    if (app === "agy") {
      const input = resume ? a.continuation.expected_input_step : 0;
      obs.native.turn_id = null;
      obs.native.steps = { input, response: input + 1, input_frame: 1, response_frame: 2 };
      obs.native.source.frame_index = 3;
      obs.trace.raw.frame_count = 4;
    }
    obs.model = { id: a.requested_model, source: obs.native.source };
    const scope = { codex: "codex_turn", agy: "agy_result", claude: "claude_model_since_last_result" }[app];
    obs.usage = { scope, source: obs.native.source, tokens: { output: 3 } };
    return obs;
  },
};
const simulated = mode === "triad" || mode === "triad-offline";
registerAssignments(server, root, simulated ? triad : {
  async ready() {
    if (mode === "offline") throw new Error("private host failure " + root);
  },
  async run(a, signal) {
    appendFileSync(join(root, "launches"), a.exchange_id + "\n");
    if (mode === "hold") {
      await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
      const expired = signal.reason?.code === "EXECUTION_TIMEOUT";
      return { ...failure(a, expired ? "EXECUTION_TIMEOUT" : "CANCELLED", expired ? "timeout" : "interrupted"),
        native_stop_confirmed: true };
    }
    if (mode === "pause") await released();
    const obs = completion(a);
    if (a.continuation.mode === "reconstruction") obs.session_relation = "reconstruction";
    return obs;
  },
}, simulated ? { agy: triad, codex: triad, resume: "claude,agy,codex" } : mode === "cross" ? {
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
