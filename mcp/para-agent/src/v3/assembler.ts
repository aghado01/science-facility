import { semanticSha256 } from "../client-integration/semantic-json.js";
import { ConversationGate } from "../conversation-gate.js";
import { assertLineage } from "./qualification.ts";
import type { Acceptance, Address, Entry, Header, LedgerRow, Marker, Terminal } from "./records.ts";
import { assertAcceptance, assertCitations, assertMarker, assertRow, assertTerminal, check } from "./validation.ts";
import { projectEntry, readContribution, type ReadContributionOptions } from "./views.ts";

export type Observation = Omit<Terminal, "record_type" | "schema_version" | "ledger_id" | "exchange_id" |
  "acceptance_sha256" | "binding" | "exchange_index">;
type Lease = ReturnType<ConversationGate["acquire"]>;

function nativeKey(a: Acceptance, id: { store_id: string | null; conversation_id: string }) {
  check(id.store_id, "NATIVE_INCOMPLETE", "An unscoped native identifier cannot be registered");
  return JSON.stringify([a.binding.application_id, id.store_id, id.conversation_id]);
}

/**
 * Single-writer v3 assembly and replay. Acceptances and terminal pairs are
 * ordered by publication. This layer performs no I/O and grants no dispatch right.
 */
export class WorkspaceTranscript {
  readonly #header: Header;
  readonly #rows: LedgerRow[];
  readonly #entries = new Map<string, Entry>();
  readonly #gate = new ConversationGate();
  readonly #leases = new Map<string, Lease>();
  readonly #lanes = new Map<string, string>();
  readonly #sessions = new Map<string, string>();
  readonly #participants = new Map<string, string>();
  readonly #native = new Map<string, string>();
  readonly #heads = new Map<string, string>();
  readonly #assignments = new Map<string, string>();
  readonly #keys = new Map<string, string>();
  #nextIndex = 0;

  constructor(header: Header) {
    assertRow(header);
    check(header.record_type === "transcript_header", "HEADER_REQUIRED", "The first row must be a v3 header");
    this.#header = structuredClone(header);
    this.#rows = [this.#header];
  }

  /** Replay a published prefix. Pending acceptances stay pending. Never repair rows on read. */
  static replay(rows: readonly unknown[]) {
    const [header] = rows;
    assertRow(header);
    check(header.record_type === "transcript_header", "HEADER_REQUIRED", "Missing workspace header");
    const ledger = new WorkspaceTranscript(header);
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      assertRow(row);
      if (row.record_type === "exchange_acceptance") ledger.accept(row);
      else {
        check(row.record_type === "exchange", "ROW_ORDER", "Expected acceptance or terminal");
        const marker = rows[++i];
        check(marker !== undefined, "MARKER_REQUIRED", "Terminal must be published with its marker");
        assertRow(marker);
        check(marker.record_type === "exchange_terminal", "MARKER_REQUIRED", "Terminal must be published with its marker");
        ledger.#publish(structuredClone(row), structuredClone(marker));
      }
    }
    return ledger;
  }

  accept(row: Acceptance) {
    assertRow(row);
    check(row.record_type === "exchange_acceptance", "ACCEPTANCE_REQUIRED", "Expected an acceptance");
    assertAcceptance(this.#header, row);
    const { binding, continuation, exchange_id: id } = row;
    const { collaboration_id, assignment_id, receiver, sender, lane_id, application_id, profile_id } = binding;
    const session = receiver.session_id;
    const key = JSON.stringify([row.operation, row.retry.key_sha256]);
    const laneBinding = semanticSha256({ application_id, profile_id, receiver });
    check(!this.#entries.has(id) && !this.#keys.has(key), "DUPLICATE_ACCEPTANCE", "Repeated exchange or attempt");
    check((this.#assignments.get(assignment_id) ?? collaboration_id) === collaboration_id,
      "ASSIGNMENT_MISMATCH", "An assignment cannot change collaboration");
    // Assertions are evidence of a claim, never an authority to bind a session.
    const owners = new Map([[session, receiver.participant_id]]);
    if (sender.strength === "host_bound" && sender.session_id) {
      check(sender.session_id !== session || sender.participant_id === receiver.participant_id,
        "SESSION_OWNER_MISMATCH", "Sender and receiver disagree on the owner of a session");
      owners.set(sender.session_id, sender.participant_id);
    }
    for (const [history, owner] of owners) {
      check((this.#participants.get(history) ?? owner) === owner,
        "SESSION_OWNER_MISMATCH", "A verified session cannot change participants");
    }
    check((this.#lanes.get(lane_id) ?? laneBinding) === laneBinding &&
      (this.#sessions.get(session) ?? lane_id) === lane_id,
      "LANE_MISMATCH", "A session and lane must retain their execution binding");
    assertCitations(this.#header, this.#entries, row.citations);
    assertLineage(row, this.#entries);

    // Gate first so a second request to the occupied conversation reports busy.
    const lease = this.#gate.acquire(lane_id, { exchangeId: id });
    try {
      if (continuation.mode === "native_resume") {
        check(this.#native.get(nativeKey(row, continuation)) === session,
          "RESUME_UNKNOWN", "Requested history was not observed for this session");
        if (continuation.expected_head !== undefined) {
          check(this.#heads.get(session) === continuation.expected_head, "HEAD_ADVANCED", "Session head changed");
        }
        if (continuation.expected_input_step !== undefined) {
          const entry = continuation.expected_head && this.#entries.get(continuation.expected_head);
          const last = entry && entry.terminal;
          check(application_id === "agy" && last && last.status === "completed" && last.native_stop_confirmed &&
            last.session_relation !== "unverified" && last.native?.steps &&
            last.binding.assignment_id === assignment_id && last.native.steps.response + 1 === continuation.expected_input_step,
            "RESUME_UNKNOWN", "Step expectation must follow a verified AGY head");
        }
        if (application_id === "codex" || continuation.expected_turn_id !== undefined) {
          const head = continuation.expected_head && this.#entries.get(continuation.expected_head)?.terminal;
          check(application_id === "codex" && head && head.status === "completed" && head.native_stop_confirmed &&
            head.session_relation !== "unverified" && head.binding.assignment_id === assignment_id &&
            continuation.expected_turn_id && head.native?.turn_id === continuation.expected_turn_id,
            "RESUME_UNKNOWN", "Codex must continue from the accepted native turn");
        }
      } else {
        check(!this.#sessions.has(session), "SESSION_REUSE", "Fresh work requires a new session");
      }
      const copy = structuredClone(row);
      this.#entries.set(id, { acceptance: copy });
      this.#heads.set(session, id);
      this.#rows.push(copy);
      this.#assignments.set(assignment_id, collaboration_id);
      for (const [history, owner] of owners) this.#participants.set(history, owner);
      this.#sessions.set(session, lane_id);
      this.#lanes.set(lane_id, laneBinding);
      this.#keys.set(key, id);
      this.#leases.set(id, lease);
    } catch (error) {
      lease.release();
      throw error;
    }
  }

  commit(id: string, observation: Observation, { recovered = false } = {}) {
    const a = this.#entries.get(id)?.acceptance;
    check(a, "UNKNOWN_EXCHANGE", "A terminal requires an acceptance");
    const terminal: Terminal = {
      ...structuredClone(observation),
      record_type: "exchange", schema_version: 3, ledger_id: a.ledger_id, exchange_id: id,
      binding: a.binding, acceptance_sha256: semanticSha256(a), exchange_index: this.#nextIndex,
    };
    const marker: Marker = {
      record_type: "exchange_terminal", schema_version: 3, ledger_id: a.ledger_id, exchange_id: id,
      terminal_sha256: semanticSha256(terminal), status: terminal.status, recovered,
    };
    assertRow(terminal);
    assertRow(marker);
    this.#publish(terminal, marker);
    return structuredClone({ terminal, marker });
  }

  #publish(terminal: Terminal, marker: Marker) {
    const id = terminal.exchange_id;
    const entry = this.#entries.get(id), lease = this.#leases.get(id);
    check(entry && lease && !entry.terminal, "NO_PENDING_EXCHANGE", "Terminal requires an open exchange");
    const a = entry.acceptance;
    assertTerminal(a, terminal, this.#nextIndex);
    assertMarker(terminal, marker);
    assertCitations(this.#header, this.#entries, terminal.claims);
    const observed = terminal.native && terminal.session_relation !== "unverified"
      ? nativeKey(a, terminal.native) : undefined;
    const session = a.binding.receiver.session_id;
    if (observed) check((this.#native.get(observed) ?? session) === session,
      "NATIVE_ALIAS", "Native history already belongs to a different session");

    if (!terminal.native_stop_confirmed) lease.quarantine("native stop unconfirmed", terminal.exchange_end);
    else if (a.continuation.mode === "native_resume" && !observed) {
      lease.quarantine("native continuation unverified", terminal.exchange_end);
    } else lease.release();
    if (observed) this.#native.set(observed, session);
    this.#leases.delete(id);
    this.#entries.set(id, { acceptance: a, terminal, marker });
    this.#rows.push(terminal, marker);
    this.#nextIndex++;
  }

  get workspace_id() { return this.#header.workspace_id; }

  rows() { return structuredClone(this.#rows); }

  // The retry index is rebuilt from acceptances, never a second authority.
  findAttempt(operation: Acceptance["operation"], digest: string) {
    return this.#keys.get(JSON.stringify([operation, digest]));
  }

  authority(id: string) {
    const a = this.#entries.get(id)?.acceptance;
    return a && { workspace_id: this.#header.workspace_id, operation: a.operation, retry: structuredClone(a.retry) };
  }

  hasAssignment(id: string) { return this.#assignments.has(id); }

  summary(id: string) {
    const entry = this.#entries.get(id);
    return entry ? projectEntry(entry) : null;
  }

  read(address: Address, options?: ReadContributionOptions) {
    return readContribution(this.#header, this.#entries, address, options);
  }
}

/** Bound read methods only. Never hand a caller the writer's mutable assembler. */
export function reader(ledger: WorkspaceTranscript) {
  return Object.freeze({
    workspace_id: ledger.workspace_id,
    summary: ledger.summary.bind(ledger), read: ledger.read.bind(ledger), rows: ledger.rows.bind(ledger),
    findAttempt: ledger.findAttempt.bind(ledger), authority: ledger.authority.bind(ledger),
  });
}

export type LedgerReader = ReturnType<typeof reader>;
