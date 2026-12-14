import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { semanticSha256 } from "../client-integration/semantic-json.js";
import type { LedgerReader } from "./assembler.ts";
import type { Acceptance } from "./records.ts";
import { check } from "./validation.ts";

interface HistoryProfile {
  application: "agy" | "claude" | "codex";
  profile: string;
  model: string;
  store: string;
  owns(origin: Acceptance, conversation: string): boolean;
}

// For provider-assigned IDs the first workspace claims the conversation once.
// Profiles supply their own proof material, including any native file identity.
export function originReceipt(folder: string, store: string, id: string, proof: string, mode: "claim" | "check") {
  const path = join(folder, semanticSha256([store, id]) + ".sha256");
  try {
    if (mode === "claim") mkdirSync(folder, { recursive: true, mode: 0o700 });
    if (realpathSync.native(folder) !== folder) return false;
    if (mode === "claim") {
      writeFileSync(path, proof, { flag: "wx", mode: 0o600, flush: true });
      return true;
    }
    const info = lstatSync(path);
    return info.isFile() && info.nlink === 1 && info.size === proof.length && readFileSync(path, "utf8") === proof;
  } catch { return false; }
}

/** Under the workspace writer, after retry recovery and before publishing a new turn. */
export function verifyPacketHistory(a: Acceptance, ledger: LedgerReader, profile: HistoryProfile) {
  const requested = a.continuation;
  if (requested.mode !== "native_resume") return;
  const b = a.binding;
  const conversation = requested.conversation_id;
  const accepted = ledger.rows().filter((row): row is Acceptance =>
    row.record_type === "exchange_acceptance" && row.exchange_id !== a.exchange_id &&
    row.binding.receiver.session_id === b.receiver.session_id);
  function confirmed(row: Acceptance) {
    const mode = row.continuation.mode;
    const seen = ledger.summary(row.exchange_id);
    return row.native_lease_generation === row.writer_generation &&
      row.binding.assignment_id === b.assignment_id && row.binding.profile_id === profile.profile &&
      row.binding.application_id === profile.application && seen?.status === "completed" &&
      seen.session_relation === (mode === "native_resume" ? "resume_observed" : mode) &&
      seen.native_stop_confirmed && seen.observed_model === profile.model &&
      seen.native?.store_id === profile.store && seen.native.conversation_id === conversation
      ? seen.native : undefined;
  }
  const origin = accepted[0];
  check(a.operation === "continue" && origin && origin.continuation.mode !== "native_resume" &&
    requested.store_id === profile.store && confirmed(origin) && profile.owns(origin, conversation),
    "RESUME_UNKNOWN", "Resume requires a confirmed origin in this assignment, profile and native store");

  // Internal Claude requests made before head pinning are still supported.
  if (profile.application === "claude" && requested.expected_head === undefined) return;
  const head = accepted.at(-1);
  check(requested.expected_head && head?.exchange_id === requested.expected_head,
    "HEAD_ADVANCED", "The expected head is not the latest accepted exchange in this receiver session");
  const native = confirmed(head);
  check((head === origin || head.continuation.mode === "native_resume") && head.binding.lane_id === b.lane_id &&
    head.binding.receiver.participant_id === b.receiver.participant_id && native &&
    (profile.application === "agy"
      ? native.steps && native.steps.response + 1 === requested.expected_input_step
      : native.turn_id && (profile.application !== "codex" || native.turn_id === requested.expected_turn_id)),
    "RESUME_UNKNOWN", "Resume requires a completed and verified native head");
}
