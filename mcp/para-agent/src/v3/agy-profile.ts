import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import { agyArgs, agyObservation, AGY_CONVERSATION, AGY_MODEL, AGY_PROFILE, AGY_VERSION } from "./agy.ts";
import { verifyPacketHistory } from "./packet-history.ts";
import { packetProfile } from "./packet-profile.ts";
import type { Adapter } from "./protocol.ts";
import type { Acceptance } from "./records.ts";
import { route } from "./snapshot.ts";
import { check } from "./validation.ts";

// AGY assigns a UUID after admission. A single create-only receipt in the native
// store's namespace binds the origin to one workspace writer. No prompts or tokens.
function nativeStore(home: string) {
  let directory: string;
  try {
    directory = realpathSync.native(join(home, ".gemini", "antigravity-cli", "conversations"));
  } catch {
    return undefined;
  }
  const store = semanticSha256(["agy-default-v1", directory]);
  const folder = join(dirname(dirname(directory)), "para-agent", "agy-origins");
  function receipt(a: Acceptance, id: string, mode: "claim" | "check") {
    if (!AGY_CONVERSATION.test(id)) return false;
    try {
      const db = lstatSync(join(directory, id + ".db"), { bigint: true });
      if (!db.isFile() || db.nlink !== 1n) return false;
      const proof = semanticSha256(["agy-origin-v1", store, id, String(db.dev), String(db.ino), String(db.birthtimeNs), a]);
      const path = join(folder, semanticSha256([store, id]) + ".sha256");
      if (mode === "claim") mkdirSync(folder, { recursive: true, mode: 0o700 });
      if (realpathSync.native(folder) !== folder) return false;
      if (mode === "claim") {
        writeFileSync(path, proof, { flag: "wx", mode: 0o600, flush: true });
        return true;
      }
      const info = lstatSync(path);
      return info.isFile() && info.nlink === 1 && info.size === proof.length && readFileSync(path, "utf8") === proof;
    } catch {
      return false;
    }
  }
  return { store, owns: (a: Acceptance, id: string) => receipt(a, id, "check"),
    claim: (a: Acceptance, id: string) => receipt(a, id, "claim") };
}

function agyProfile(root: string, executable: string) {
  const home = process.env.USERPROFILE;
  check(home, "UNSUPPORTED_PROFILE", "AGY requires a Windows profile");
  const target = route(root);
  return {
    ...packetProfile(root, executable, {
      application: "agy", profile: AGY_PROFILE, directory: "agy-packet", model: AGY_MODEL, version: AGY_VERSION,
      prepare: a => ({
        args: agyArgs(a),
        observe(run) {
          const scope = nativeStore(home);
          const result = agyObservation(a, run, scope?.store);
          if (a.continuation.mode === "native_resume" || !result.native) return result;
          if (!scope || (result.session_relation !== "unverified" && !scope.claim(a, result.native.conversation_id))) {
            result.session_relation = "unverified";
            result.diagnostics = [{ code: "AGY_ORIGIN_UNAVAILABLE" }];
          }
          return result;
        },
      }),
    }),
    reserveNative(a, ledger) {
      check(a.ledger_id === target.ledger_id, "WORKSPACE_MISMATCH", "Profile is bound to a different workspace");
      if (a.continuation.mode !== "native_resume") return;
      check(a.continuation.expected_head && a.continuation.expected_input_step, "RESUME_UNKNOWN", "Missing AGY head");
      const scope = nativeStore(home);
      check(scope, "RESUME_UNKNOWN", "AGY store unavailable");
      verifyPacketHistory(a, ledger, { application: "agy", profile: AGY_PROFILE, model: AGY_MODEL,
        store: scope.store, owns: scope.owns });
    },
  } satisfies Adapter;
}

export function deferredAgyProfile(root: string, executable: string): Adapter {
  let profile: ReturnType<typeof agyProfile> | undefined;
  const get = () => profile ??= agyProfile(root, executable);
  return {
    ready: intent => get().ready(intent),
    reserveNative: (acceptance, ledger) => get().reserveNative(acceptance, ledger),
    run: (acceptance, signal) => get().run(acceptance, signal),
  };
}
