import { realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import { verifyPacketHistory } from "./packet-history.ts";
import { claudeArgs, claudeObservation, MODEL } from "./claude.ts";
import { packetProfile } from "./packet-profile.ts";
import type { Adapter } from "./protocol.ts";
import type { Acceptance } from "./records.ts";
import { route } from "./snapshot.ts";
import { check } from "./validation.ts";

const VERSION = "2.1.345";
export const PROFILE = `claude/${VERSION}/${MODEL}/xhigh/packet-v1`;

// The only fresh target this profile can address is derived from a writer-minted
// exchange. The ledger id binds it to the canonical workspace, even on a shared
// Claude installation. Never accept an imported conversation as an origin.
function freshId(a: Acceptance, store: string) {
  const hex = semanticSha256(["claude-origin-v1", store, a.ledger_id, a.exchange_id,
    a.binding.receiver, a.binding.profile_id]);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Reading or recovering an assignment must work even when the CLI is offline. */
export function deferredClaudeProfile(root: string, executable: string): Adapter {
  let profile: ReturnType<typeof claudeProfile> | undefined;
  const get = () => profile ??= claudeProfile(root, executable);
  return {
    ready: intent => get().ready(intent),
    reserveNative: (acceptance, ledger) => get().reserveNative(acceptance, ledger),
    run: (acceptance, signal) => get().run(acceptance, signal),
  };
}

export function claudeProfile(root: string, executable: string) {
  check(process.platform === "win32" && isAbsolute(executable) && process.env.USERPROFILE,
    "UNSUPPORTED_PROFILE", "The qualified Claude packet profile requires a Windows host binding");
  const target = route(root);
  const cwd = join(target.dir, "packet");
  const store = semanticSha256(["claude-default-v1", realpathSync.native(process.env.USERPROFILE), cwd]);
  return {
    ...packetProfile(root, executable, {
      application: "claude", profile: PROFILE, directory: "packet", model: MODEL, version: VERSION + " (Claude Code)",
      prepare(a) {
        const expectedSession = a.continuation.mode === "native_resume"
          ? a.continuation.conversation_id : freshId(a, store);
        return { args: claudeArgs(a, expectedSession),
          observe: run => claudeObservation(a, { ...run, expectedSession, storeId: store }) };
      },
    }),
    reserveNative(a, ledger) {
      check(a.ledger_id === target.ledger_id, "WORKSPACE_MISMATCH", "Profile is bound to a different workspace");
      verifyPacketHistory(a, ledger, { application: "claude", profile: PROFILE, model: MODEL, store,
        owns: (origin, id) => id === freshId(origin, store) });
    },
  } satisfies Adapter;
}
