import { createHash } from "node:crypto";
import type { TerminalOutcome } from "../normalized-record.ts";
import type { Citation, Entry, Header } from "./records.ts";
import { contribution } from "./views.ts";

/** Zero-based journal row ordinals. `committed` is the marker row that published the terminal. */
export interface TimedEntry {
  entry: Entry;
  accepted: number;
  committed?: number;
}

type Phase = "acceptance" | "terminal";

type Now =
  | { state: "pending" | "absent" | "inaccessible" }
  | {
      state: "available";
      sha256: string;
      bytes: number;
      step: number;
      role: "sender" | "receiver";
      exchange_status: "pending" | TerminalOutcome;
      /** Present only when the citation was resolved at publication. */
      digest_match?: boolean;
    };

/** Reads only published edges. Rejected claims live in diagnostics and are never consulted. */
function publishedCitation(source: TimedEntry, phase: Phase, index: number): { citation: Citation; ordinal: number } {
  const { acceptance, terminal } = source.entry;
  const citation = phase === "acceptance" ? acceptance.citations[index] : terminal?.claims[index];
  const ordinal = phase === "acceptance" ? source.accepted : source.committed;
  if (citation === undefined || ordinal === undefined) {
    throw new RangeError(`no published ${phase} citation at index ${index}`);
  }
  return { citation, ordinal };
}

/** Only rows strictly before the citing row count, so an exchange never precedes itself. */
function exchangeBefore(target: TimedEntry | undefined, ordinal: number): "pending" | "terminal" | "absent" {
  if (target === undefined || target.accepted >= ordinal) return "absent";
  return target.committed !== undefined && target.committed < ordinal ? "terminal" : "pending";
}

function currentState(target: TimedEntry | undefined, citation: Citation): Now {
  if (target === undefined) return { state: "absent" };
  // A terminal row without its marker has not been published.
  const entry: Entry = target.committed === undefined ? { acceptance: target.entry.acceptance } : target.entry;
  const found = contribution(entry, citation.target.selector);
  if (found === null) return { state: entry.terminal ? "absent" : "pending" };

  const bytes = Buffer.from(found.text, "utf8");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    state: "available",
    sha256,
    bytes: bytes.length,
    step: found.step,
    role: found.step === 0 ? "sender" : "receiver",
    exchange_status: entry.terminal?.status ?? "pending",
    ...(citation.target_sha256 !== null && { digest_match: citation.target_sha256 === sha256 }),
  };
}

/**
 * Separates what a citation established when published from what this reader can see now.
 * The caller must already have authorized `source`. "inaccessible" describes this reader's
 * access, not what the citing author could read.
 */
export function traceCitation(
  header: Header,
  visible: ReadonlyMap<string, TimedEntry>,
  source: TimedEntry,
  phase: Phase,
  index: number,
  canRead: (exchangeId: string) => boolean,
) {
  const { citation, ordinal } = publishedCitation(source, phase, index);
  const { relation, target, target_sha256, excerpt } = citation;

  // Check access before lookup, so a denied exchange looks the same whether or not it exists.
  const readable = target.workspace_id === header.workspace_id
    && target.ledger_id === header.ledger_id
    && canRead(target.exchange_id);
  const found = readable ? visible.get(target.exchange_id) : undefined;
  const now: Now = readable ? currentState(found, citation) : { state: "inaccessible" };

  return {
    phase,
    index,
    relation,
    target: { ...target },
    target_sha256,
    excerpt: excerpt
      ? { start: excerpt.start, end: excerpt.end, bytes: excerpt.content.bytes, sha256: excerpt.content.sha256 }
      : null,
    at_publication: {
      // The recorded digest alone decides this. Later availability never changes it.
      resolution: target_sha256 === null ? "unresolved" as const : "verified" as const,
      exchange: readable ? exchangeBefore(found, ordinal) : "inaccessible" as const,
    },
    now,
  };
}
