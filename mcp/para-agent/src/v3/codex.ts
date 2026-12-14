import { realpathSync } from "node:fs";
import type { NativeChannel, NativeDialog } from "../native-client.ts";
import type { Acceptance } from "./records.ts";
import { isFrame, packetObservation, type PacketRun, type Frame } from "./packet-frames.ts";
import { check } from "./validation.ts";

export const CODEX_VERSION = "0.177.1";
export const CODEX_MODEL = "gpt-6.3-astra";
export const CODEX_PROFILE = `codex/${CODEX_VERSION}/${CODEX_MODEL}/medium/app-server-v1`;
export const CODEX_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
export const codexArgs = () => ["app-server", "--stdio", "-c", "project_doc_max_bytes=0",
  "-c", 'web_search="disabled"', "-c", "features.multi_agent=false", "-c", "features.apps=false", "-c", "features.plugins=false"];

export interface CodexStore {
  home: string;
  store: string;
  usage(path: string, thread: string, turn: string): Frame | undefined;
}

function disabled(entries: unknown) {
  return Object.fromEntries(Object.keys(isFrame(entries) ? entries : {}).map(name => [name, { enabled: false }]));
}

function object(value: unknown): Frame {
  check(isFrame(value), "CODEX_PROTOCOL", "Expected a protocol object");
  return value;
}

// One app-server per exchange. The handshake, optional native head check and
// inventory check must all complete before the sole prompt-bearing write.
export function codexPacket(a: Acceptance, cwd: string, store: CodexStore) {
  const resume = a.continuation.mode === "native_resume" ? a.continuation : undefined;
  if (resume) check(CODEX_ID.test(resume.conversation_id) && resume.store_id === store.store &&
    resume.expected_head && resume.expected_turn_id && a.native_lease_generation === a.writer_generation,
    "RESUME_UNKNOWN", "Missing Codex native reservation");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let tail = "", thread = "", turn = "", path = "";
  let wanted = 0, started = false, completed = false, inputSeen = false;
  let answer: string | undefined;
  let resultIndex = -1, usageIndex = -1;
  let usage: Frame | undefined;
  const evidence: string[] = [];
  let channel: NativeChannel;
  function send(id: number, method: string, params: Frame) {
    wanted = id;
    channel.send(Buffer.from(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"), method === "turn/start");
  }
  function inventory() {
    send(5, "mcpServerStatus/list", { threadId: thread, limit: 100 });
  }
  function onResponse(msg: Frame) {
    check(wanted > 0 && msg.id === wanted && !msg.method, "CODEX_PROTOCOL", "Unexpected app-server reply");
    check(!msg.error, "CODEX_REQUEST_FAILED", "App-server rejected a request");
    const r = object(msg.result);
    const id = wanted;
    wanted = 0;
    switch (id) {
      case 1:
        check(typeof r.codexHome === "string" && realpathSync.native(r.codexHome) === store.home,
          "CODEX_STORE", "Unexpected Codex home");
        channel.send(Buffer.from('{"jsonrpc":"2.0","method":"initialized"}\n'));
        send(2, "config/read", { cwd, includeLayers: false });
        break;
      case 2: {
        // Disabling a server requires its name. Never persist the configuration response.
        const settings = object(r.config);
        const config = { mcp_servers: disabled(settings.mcp_servers), plugins: disabled(settings.plugins),
          project_doc_max_bytes: 0, web_search: "disabled", model_reasoning_effort: "medium",
          features: { multi_agent: false, apps: false, plugins: false } };
        send(3, resume ? "thread/resume" : "thread/start", {
          model: CODEX_MODEL, cwd, sandbox: "read-only", approvalPolicy: "never", config,
          developerInstructions: "Act as an independent reviewer. Use only the supplied packet and this thread's earlier turns. Do not use tools, files, network, or delegation.",
          ...(resume ? { threadId: resume.conversation_id, excludeTurns: true } : { ephemeral: false }),
        });
        break;
      }
      case 3: {
        const t = object(r.thread), sandbox = object(r.sandbox);
        check(t.cliVersion === CODEX_VERSION && r.model === CODEX_MODEL && r.reasoningEffort === "medium" &&
          t.ephemeral === false && r.approvalPolicy === "never" && sandbox.type === "readOnly" &&
          sandbox.networkAccess === false && r.cwd === cwd && t.cwd === cwd,
          "CODEX_PROFILE", "Unexpected thread settings");
        check(typeof t.id === "string" && CODEX_ID.test(t.id) && typeof t.path === "string" &&
          (!resume || t.id === resume.conversation_id), "CODEX_THREAD", "Codex thread mismatch");
        thread = t.id;
        path = t.path;
        if (resume) send(4, "thread/turns/list", { threadId: thread, limit: 1 });
        else inventory();
        break;
      }
      case 4: {
        const head = Array.isArray(r.data) && r.data.length === 1 ? r.data[0] : null;
        check(resume && isFrame(head) && head.id === resume.expected_turn_id && head.status === "completed",
          "CODEX_HEAD_DIVERGED", "The native thread has advanced or cannot be verified");
        inventory();
        break;
      }
      case 5:
        check(Array.isArray(r.data) && !r.nextCursor && r.data.every(server => isFrame(server) &&
          server.runtimeStatus === "disabled" && isFrame(server.tools) && !Object.keys(server.tools).length),
          "CODEX_MCP_ACTIVE", "Reviewer must have no active MCP servers");
        send(6, "turn/start", { threadId: thread, effort: "medium",
          input: [{ type: "text", text: a.prompt.text, text_elements: [] }] });
        break;
      case 6: {
        const id = object(r.turn).id;
        check(typeof id === "string" && CODEX_ID.test(id) && id !== resume?.expected_turn_id,
          "CODEX_TURN", "Missing new Codex turn identity");
        turn = id;
        break;
      }
    }
  }

  function onMessage(msg: Frame, line: string) {
    if (msg.id !== undefined) {
      check(!msg.method, "CODEX_TOOL_REQUEST", "Interactive requests are unsupported");
      return onResponse(msg);
    }
    const method = msg.method;
    check(typeof method === "string", "CODEX_PROTOCOL", "Malformed notification");
    if (method === "model/rerouted" || method === "error") {
      check(false, "CODEX_TURN_ERROR", "Rerouted or failed Codex turn");
    }
    if (!["turn/started", "turn/completed", "item/started", "item/completed"].includes(method)) return;
    const p = object(msg.params);
    check(thread && p.threadId === thread && turn && !completed, "CODEX_THREAD", "Uncorrelated event");
    if (method.startsWith("turn/")) {
      const t = object(p.turn);
      check(t.id === turn, "CODEX_TURN", "Mismatched Codex turn");
      if (method === "turn/started") {
        check(!started && t.status === "inProgress", "CODEX_SEQUENCE", "Unexpected turn start");
        started = true;
        return;
      }
      check(started && inputSeen && answer && t.status === "completed" && !t.error,
        "CODEX_INCOMPLETE", "Missing final answer or failed turn");
      // The native terminal can repeat private items. Keep just its public coordinates.
      evidence.push(JSON.stringify({ method, params: { threadId: thread, turn: { id: turn, status: t.status } } }));
      completed = true;
      channel.end();
      return;
    }
    check(started && p.turnId === turn, "CODEX_TURN", "Mismatched Codex item");
    const item = object(p.item);
    check(item.type === "userMessage" || item.type === "agentMessage" || item.type === "reasoning",
      "CODEX_TOOL_EVENT", "Unexpected tool or non-message event");
    if (method !== "item/completed") return;
    if (item.type === "userMessage") {
      const parts = item.content;
      check(!inputSeen && Array.isArray(parts) && parts.length === 1 && isFrame(parts[0]) &&
        parts[0].type === "text" && parts[0].text === a.prompt.text, "CODEX_INPUT", "Prompt echo mismatch");
      inputSeen = true;
      evidence.push(line);
    }
    if (item.type === "agentMessage" && item.phase === "final_answer") {
      check(inputSeen && answer === undefined && typeof item.text === "string" && item.text.trim(),
        "CODEX_FINAL", "Expected exactly one terminal answer");
      answer = item.text;
      resultIndex = evidence.push(line) - 1;
    }
  }
  const dialog: NativeDialog & { trace(): Buffer } = {
    start(port) {
      channel = port;
      send(1, "initialize", { clientInfo: { name: "para_agent", version: "0.1.0" } });
    },
    receive(chunk) {
      const lines = (tail + decoder.decode(chunk, { stream: true })).split("\n");
      tail = lines.pop()!;
      for (const line of lines) onMessage(object(JSON.parse(line)), line);
    },
    trace() {
      // This capture deliberately excludes configuration, history and private deltas.
      if (completed && usageIndex < 0) {
        usage = store.usage(path, thread, turn);
        if (usage) usageIndex = evidence.push(JSON.stringify(usage)) - 1;
      }
      return Buffer.from(evidence.map(s => s + "\n").join(""));
    },
  };
  return {
    args: codexArgs(), dialog,
    observe(run: PacketRun) {
      check(completed && !tail && !decoder.decode() && answer, "CODEX_INCOMPLETE", "App-server closed before completion");
      check(usage && usage.thread_id === thread && usage.turn_id === turn && usage.model === CODEX_MODEL,
        "CODEX_MODEL_UNVERIFIED", "No matching turn-level model observation");
      const counts = isFrame(usage.turn_token_usage) ? usage.turn_token_usage : {};
      const result = packetObservation(a, run, {
        provider: "CODEX", frames: evidence.length, init: usageIndex, result: resultIndex, usageFrame: usageIndex,
        model: usage.model, text: answer,
        relation: a.continuation.mode === "native_resume" ? "resume_observed" : a.continuation.mode,
        native: { store_id: store.store, conversation_id: thread, turn_id: turn },
        counts: { input: counts.input_tokens, output: counts.output_tokens, thinking: counts.reasoning_output_tokens,
          cache_read: counts.cached_input_tokens, cache_creation: counts.cache_write_input_tokens, total: counts.total_tokens },
      });
      result.trace.complete = false;
      result.trace.omissions.push({ code: "CODEX_SELECTED_EVIDENCE", detail: "Retained input echo, final answer, completion coordinates and turn usage." });
      return result;
    },
  };
}
