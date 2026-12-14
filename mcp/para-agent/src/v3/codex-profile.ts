import { closeSync, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { basename, join, relative, isAbsolute } from "node:path";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import { CODEX_ID, CODEX_MODEL, CODEX_PROFILE, CODEX_VERSION, codexPacket } from "./codex.ts";
import { isFrame, type Frame } from "./packet-frames.ts";
import { packetProfile } from "./packet-profile.ts";
import { originReceipt, verifyPacketHistory } from "./packet-history.ts";
import type { Adapter } from "./protocol.ts";
import type { Acceptance } from "./records.ts";
import { route } from "./snapshot.ts";
import { check } from "./validation.ts";

// The configured thread model is not execution telemetry. Only accept a usage
// record for this exact thread and turn, from its host-owned rollout.
export function codexUsage(home: string, path: string, thread: string, turn: string): Frame | undefined {
  try {
    const root = realpathSync.native(join(home, "sessions"));
    const file = realpathSync.native(path);
    const local = relative(root, file);
    if (!CODEX_ID.test(thread) || !CODEX_ID.test(turn) || isAbsolute(local) || local.startsWith("..") ||
      !basename(file).endsWith("-" + thread + ".jsonl")) return;
    const fd = openSync(file, "r");
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1) return;
      const buf = Buffer.alloc(Math.min(stat.size, 4 * 1024 * 1024));
      const bytes = readSync(fd, buf, 0, buf.length, stat.size - buf.length);
      const lines = buf.toString("utf8", 0, bytes).split("\n");
      if (stat.size > bytes) lines.shift();
      for (const line of lines.reverse()) {
        if (!line.includes('"token_usage_record"') || !line.includes(turn)) continue;
        const row: unknown = JSON.parse(line);
        if (!isFrame(row) || row.type !== "token_usage_record" || !isFrame(row.payload)) continue;
        const p = row.payload;
        if (p.thread_id === thread && p.turn_id === turn) {
          return { thread_id: thread, turn_id: turn, model: p.model, turn_token_usage: p.turn_token_usage };
        }
      }
    } finally { closeSync(fd); }
  } catch { /* Absence of scoped telemetry cannot authenticate a model. */ }
  return undefined;
}

function codexProfile(root: string, executable: string) {
  check(process.env.USERPROFILE, "UNSUPPORTED_PROFILE", "Codex requires a local profile");
  const home = realpathSync.native(join(process.env.USERPROFILE, ".codex"));
  const store = semanticSha256(["codex-default-v1", home]);
  const target = route(root);
  const folder = join(home, "para-agent", "codex-origins");
  function receipt(a: Acceptance, id: string, mode: "check" | "claim" = "check") {
    if (!CODEX_ID.test(id)) return false;
    const proof = semanticSha256(["codex-origin-v1", store, id, a]);
    return originReceipt(folder, store, id, proof, mode);
  }
  const packet = packetProfile(root, executable, {
    application: "codex", profile: CODEX_PROFILE, directory: "codex-packet", model: CODEX_MODEL,
    version: "codex-cli " + CODEX_VERSION,
    prepare: (a, cwd) => codexPacket(a, cwd, { home, store, usage: (path, id, turn) => codexUsage(home, path, id, turn) }),
  });
  return {
    ...packet,
    reserveNative(a, ledger) {
      check(a.ledger_id === target.ledger_id, "WORKSPACE_MISMATCH", "Different workspace");
      if (a.continuation.mode !== "native_resume") return;
      check(a.continuation.expected_head && a.continuation.expected_turn_id, "RESUME_UNKNOWN", "Missing native head");
      verifyPacketHistory(a, ledger, { application: "codex", profile: CODEX_PROFILE, model: CODEX_MODEL,
        store, owns: receipt });
    },
    async run(a, signal) {
      const result = await packet.run(a, signal);
      if (a.continuation.mode !== "native_resume" && result.native && result.status === "completed" &&
        !receipt(a, result.native.conversation_id, "claim")) {
        result.session_relation = "unverified";
        result.diagnostics = [{ code: "CODEX_ORIGIN_UNAVAILABLE" }];
      }
      return result;
    },
  } satisfies Adapter;
}

export function deferredCodexProfile(root: string, executable: string): Adapter {
  let profile: ReturnType<typeof codexProfile> | undefined;
  const get = () => profile ??= codexProfile(root, executable);
  return {
    ready: intent => get().ready(intent),
    reserveNative: (acceptance, ledger) => get().reserveNative(acceptance, ledger),
    run: (acceptance, signal) => get().run(acceptance, signal),
  };
}
