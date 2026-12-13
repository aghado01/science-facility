import { realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import type { LedgerReader } from "./assembler.ts";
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

/** Native evidence for an accepted turn, only once it is settled and verified in this conversation. */
function confirmedNative(row: Acceptance, a: Acceptance, conversation: string, ledger: LedgerReader, store: string) {
  const mode = row.continuation.mode;
  const seen = ledger.summary(row.exchange_id);
  return row.native_lease_generation === row.writer_generation &&
    row.binding.assignment_id === a.binding.assignment_id && row.binding.profile_id === PROFILE &&
    row.binding.application_id === "claude" && seen?.status === "completed" &&
    seen.session_relation === (mode === "native_resume" ? "resume_observed" : mode) &&
    seen.native_stop_confirmed && seen.observed_model === MODEL &&
    seen.native?.store_id === store && seen.native.conversation_id === conversation
    ? seen.native : undefined;
}

function checkOrigin(a: Acceptance, ledger: LedgerReader, store: string) {
  const requested = a.continuation;
  if (requested.mode !== "native_resume") return;
  const b = a.binding;
  const conversation = requested.conversation_id;
  const accepted = ledger.rows().filter((row): row is Acceptance =>
    row.record_type === "exchange_acceptance" && row.exchange_id !== a.exchange_id &&
    row.binding.receiver.session_id === b.receiver.session_id);
  const origin = accepted[0];
  check(a.operation === "continue" && origin && origin.continuation.mode !== "native_resume" &&
    requested.store_id === store && conversation === freshId(origin, store) &&
    confirmedNative(origin, a, conversation, ledger, store),
    "RESUME_UNKNOWN", "Resume requires a confirmed origin in this assignment, profile and native store");

  // Records and internal requests that predate head pinning carry no expectation.
  if (requested.expected_head === undefined) return;
  const head = accepted.at(-1);
  // Pending work counts: acceptance alone advances the head.
  check(head?.exchange_id === requested.expected_head,
    "HEAD_ADVANCED", "The expected head is not the latest accepted exchange in this receiver session");
  // Sender and collaboration are request provenance, not receiver identity, so neither is compared.
  check(head && (head === origin || head.continuation.mode === "native_resume") &&
    head.binding.lane_id === b.lane_id &&
    head.binding.receiver.participant_id === b.receiver.participant_id &&
    confirmedNative(head, a, conversation, ledger, store)?.turn_id,
    "RESUME_UNKNOWN", "Resume requires a completed and verified native head");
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
      checkOrigin(a, ledger, store);
    },
  } satisfies Adapter;
}
