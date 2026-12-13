import { semanticSha256 } from "../client-integration/semantic-json.js";
import { sha256Utf8 } from "../schema-validation.js";
import { WorkspaceTranscript } from "./assembler.ts";
import { traceCitation, type TimedEntry } from "./citation-history.ts";
import { compareExchanges, describeExchange } from "./comparison.ts";
import { renderTranscript } from "./markdown.ts";
import type { Address, Entry, LedgerRow } from "./records.ts";
import { readPublished } from "./snapshot.ts";
import { check } from "./validation.ts";
import { readBody, readContribution, type ReadContributionOptions } from "./views.ts";

type ListPage = { offset?: number; limit?: number };
type Phase = "acceptance" | "terminal";
export type Query = { snapshot_id?: string } & (
  | ({ op: "list"; assignment_id?: string } & ListPage)
  | ({ op: "references" | "inputs" | "diagnostics" | "omissions"; exchange_id: string } & ListPage)
  | ({ op: "rejected"; exchange_id: string; diagnostic: number } & ListPage)
  | ({ op: "read"; address: Address } & ReadContributionOptions)
  | ({ op: "input" | "omission"; exchange_id: string; index: number } & ReadContributionOptions)
  | ({ op: "quote"; exchange_id: string; phase: Phase; index: number } & ReadContributionOptions)
  | ({ op: "quote"; exchange_id: string; phase: "diagnostic"; diagnostic: number; index: number } & ReadContributionOptions)
  | { op: "compare"; earlier: string; later: string }
);

function list<T>(query: ListPage, total: number, item: (index: number) => T) {
  const { offset = 0, limit = 20 } = query;
  check(Number.isSafeInteger(offset) && offset >= 0 && offset <= total &&
    Number.isSafeInteger(limit) && limit >= 1 && limit <= 100, "INVALID_PAGE", "Invalid page bounds");
  const end = Math.min(offset + limit, total);
  return { offset, total, next_offset: end < total ? end : null,
    items: Array.from({ length: end - offset }, (_, i) => item(offset + i)) };
}

// Rebuild publication order from validated rows. Deliberately retain no writer,
// gate, retry index, native files, credential or append/recovery interface.
function build(rows: LedgerRow[], allowed?: readonly string[]) {
  check(rows[0]?.record_type === "transcript_header", "HEADER_REQUIRED", "Expected a v3 ledger");
  const header = rows[0];
  check(allowed === undefined || (Array.isArray(allowed) && allowed.every(id => typeof id === "string")),
    "INVALID_ACCESS", "Expected an exchange allowlist");
  const scope = allowed === undefined ? null : new Set(allowed);
  const canRead = (id: string) => scope === null || scope.has(id);
  const visible = new Map<string, TimedEntry>();
  const entries = new Map<string, Entry>();
  for (const [ordinal, row] of rows.entries()) {
    if (row.record_type === "transcript_header" || !canRead(row.exchange_id)) continue;
    const id = row.exchange_id;
    if (row.record_type === "exchange_acceptance") {
      const entry = { acceptance: row };
      visible.set(id, { entry, accepted: ordinal });
      entries.set(id, entry);
    } else {
      const timed = visible.get(id)!;
      if (row.record_type === "exchange") timed.entry.terminal = row;
      else {
        timed.entry.marker = row;
        timed.committed = ordinal;
      }
    }
  }
  const timeline = [...visible.values()];
  const workspace_id = header.workspace_id, ledger_id = header.ledger_id;
  const snapshot_id = semanticSha256(["assignment-view-v1", header, timeline,
    scope === null ? null : [...scope].sort()]);
  const source = (id: string) => {
    const value = visible.get(id);
    check(value, "SOURCE_UNAVAILABLE", "No accessible exchange at this address");
    return value;
  };
  const rejected = (id: string, index: number) => {
    const diagnostics = source(id).entry.terminal?.diagnostics;
    check(Number.isSafeInteger(index) && index >= 0 && diagnostics?.[index],
      "INVALID_INDEX", "Unknown diagnostic");
    return diagnostics[index].rejected_claims ?? [];
  };

  function query(q: Query) {
    check(q && typeof q === "object", "INVALID_QUERY", "Expected a query");
    check(q.snapshot_id === undefined || q.snapshot_id === snapshot_id,
      "STALE_SNAPSHOT", "Reopen the view and restart pagination");
    if ("offset" in q && q.offset) {
      check(q.snapshot_id === snapshot_id || ("sha256" in q && typeof q.sha256 === "string" &&
        (q.op === "read" || q.op === "input" || q.op === "quote" || q.op === "omission")),
        "SNAPSHOT_REQUIRED", "Pin further pages to the snapshot or body digest");
    }
    switch (q.op) {
      case "list": {
        const selected = q.assignment_id === undefined ? timeline
          : timeline.filter(t => t.entry.acceptance.binding.assignment_id === q.assignment_id);
        return list(q, selected.length, i => describeExchange(selected[i]!.entry));
      }
      case "references": {
        const from = source(q.exchange_id);
        const n = from.entry.acceptance.citations.length;
        return list(q, n + (from.entry.terminal?.claims.length ?? 0), i =>
          traceCitation(header, visible, from, i < n ? "acceptance" : "terminal", i < n ? i : i - n, canRead));
      }
      case "inputs": {
        const inputs = source(q.exchange_id).entry.acceptance.inputs;
        return list(q, inputs.length, index => ({ index, sha256: inputs[index]!.sha256, bytes: inputs[index]!.bytes }));
      }
      case "diagnostics": {
        const diagnostics = source(q.exchange_id).entry.terminal?.diagnostics ?? [];
        return list(q, diagnostics.length, i => ({ code: diagnostics[i]!.code,
          rejected_count: diagnostics[i]!.rejected_claims?.length ?? 0 }));
      }
      case "rejected": {
        const claims = rejected(q.exchange_id, q.diagnostic);
        return list(q, claims.length, index => {
          const { relation, target, target_sha256, excerpt } = claims[index]!;
          // The rejected assertion may itself contain a false digest. Never
          // promote it or compare its target as if it were a published edge.
          return { index, status: "rejected", relation, target: { ...target }, target_sha256,
            excerpt: excerpt ? { start: excerpt.start, end: excerpt.end,
              claimed_sha256: excerpt.content.sha256, claimed_bytes: excerpt.content.bytes,
              sha256: sha256Utf8(excerpt.content.text), bytes: Buffer.byteLength(excerpt.content.text) } : null };
        });
      }
      case "omissions": {
        const gaps = source(q.exchange_id).entry.terminal?.trace.omissions ?? [];
        return list(q, gaps.length, index => ({ index, code: gaps[index]!.code,
          bytes: Buffer.byteLength(gaps[index]!.detail), sha256: sha256Utf8(gaps[index]!.detail) }));
      }
      case "compare": {
        const earlier = source(q.earlier), later = source(q.later);
        check(earlier.accepted < later.accepted, "INVALID_ORDER", "Compare in acceptance order");
        return compareExchanges(earlier.entry, later.entry,
          earlier.committed !== undefined && earlier.committed < later.accepted);
      }
      case "read": {
        check(q.address && typeof q.address.exchange_id === "string", "INVALID_ADDRESS", "Missing address");
        const page = readContribution(header, entries, q.address, q);
        check(page, "SOURCE_UNAVAILABLE", "No accessible contribution at this address");
        return page;
      }
      case "input":
      case "omission":
      case "quote": {
        const { acceptance, terminal } = source(q.exchange_id).entry;
        check(Number.isSafeInteger(q.index) && q.index >= 0, "INVALID_INDEX", "Expected a nonnegative index");
        // A quotation belongs to the citing exchange. Reading it grants no
        // additional rights on the original target, which may be inaccessible.
        let text: string | undefined;
        if (q.op === "input") text = acceptance.inputs[q.index]?.text;
        if (q.op === "omission") text = terminal?.trace.omissions[q.index]?.detail;
        if (q.op === "quote") {
          const claims = q.phase === "acceptance" ? acceptance.citations
            : q.phase === "terminal" ? terminal?.claims
            : q.phase === "diagnostic" ? rejected(q.exchange_id, q.diagnostic) : undefined;
          text = claims?.[q.index]?.excerpt?.content.text;
        }
        check(text !== undefined, "SOURCE_UNAVAILABLE", "No supplied bytes at this address");
        return readBody(text, q);
      }
      default: throw Object.assign(new Error("Unknown query"), { code: "INVALID_QUERY" });
    }
  }
  // Use exactly the visible entries from this snapshot, including pending turns.
  const transcript = (assignmentId?: string) => renderTranscript(timeline, snapshot_id, assignmentId);
  return Object.freeze({ workspace_id, ledger_id, snapshot_id, query, transcript });
}

/** Trusted hosts grant workspace access or provide a fixed subset, never via query arguments. */
export function openInvestigation(root: string, allowed?: readonly string[]) {
  const snapshot = readPublished(root);
  return snapshot && build(snapshot.rows(), allowed);
}

/**
 * Reopen a workspace-wide historical page within today's verified publication.
 * The row count alone cannot pin a view. Recompute its identity, and never
 * expose a terminal without the adjacent marker that committed it.
 */
export function openPublishedView(root: string, pin?: { rows: number; snapshot_id: string }) {
  const published = readPublished(root);
  if (!published) {
    check(!pin, "STALE_SNAPSHOT", "Publication is no longer available");
    return null;
  }
  const rows = published.rows();
  if (pin) {
    check(Number.isSafeInteger(pin.rows) && pin.rows > 0 && pin.rows <= rows.length &&
      rows[pin.rows - 1]?.record_type !== "exchange", "STALE_SNAPSHOT", "Invalid publication prefix");
    rows.length = pin.rows;
  }
  const view = build(rows);
  check(!pin || pin.snapshot_id === view.snapshot_id, "STALE_SNAPSHOT", "Publication prefix changed");
  return Object.freeze({ ...view, rows: rows.length });
}

/** A caller-supplied export is validated for consistency. It has no live publication guarantee. */
export function reconstruct(rows: readonly unknown[], allowed?: readonly string[]) {
  return build(WorkspaceTranscript.replay(rows).rows(), allowed);
}
