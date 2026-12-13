import { createHash } from "node:crypto";
import type { AssemblyRecord } from "../normalized-record.ts";
import { DEFAULT_EXCERPT_BYTES, MAX_EXCERPT_BYTES } from "../transcript-views.ts";
import type { Address, Citation, Entry, Header, Selector, Terminal } from "./records.ts";

export type ViewErrorCode =
  | "WORKSPACE_MISMATCH"
  | "LEDGER_MISMATCH"
  | "INVALID_SELECTOR"
  | "INVALID_OFFSET"
  | "INVALID_BUDGET"
  | "DIGEST_MISMATCH";

export class ViewError extends Error {
  code: ViewErrorCode;
  constructor(code: ViewErrorCode, message: string) {
    super(message);
    this.name = "ViewError";
    this.code = code;
  }
}

export interface ReadContributionOptions {
  sha256?: string;
  offset?: number;
  maxBytes?: number;
}

export interface ContributionPage {
  address: Address;
  step: number;
  sha256: string;
  text: string;
  bytes: number;
  total_bytes: number;
  offset: number;
  next_offset: number | null;
}

function projectCitation(c: Citation) {
  const { relation, target, target_sha256, excerpt } = c;
  return {
    relation, target: structuredClone(target), target_sha256, unresolved: target_sha256 === null,
    ...(excerpt && { excerpt: { start: excerpt.start, end: excerpt.end,
      bytes: excerpt.content.bytes, sha256: excerpt.content.sha256 } }),
  };
}

function findFinalResponse(terminal?: Terminal) {
  const last = terminal?.records.at(-1);
  return terminal?.status === "completed" && last?._type === "response" && last.phase === "final"
    ? { step: terminal.records.length, text: last.text, sha256: last.content_sha256 }
    : null;
}

function payloadText(record: AssemblyRecord): string {
  if (record._type === "tool_call") return JSON.stringify(record.input);
  if (record._type === "tool_result") return JSON.stringify(record.result);
  return record.text;
}

function isContinuationByte(buf: Uint8Array, index: number): boolean {
  const b = buf[index];
  return b !== undefined && (b & 0xc0) === 0x80;
}

export function projectFacts(entry: Entry) {
  const { acceptance, terminal } = entry;
  const reply = findFinalResponse(terminal);
  return {
    exchange_id: acceptance.exchange_id,
    ledger_id: acceptance.ledger_id,
    accepted_at: acceptance.accepted_at,
    exchange_end: terminal ? terminal.exchange_end : null,
    binding: structuredClone(acceptance.binding),
    status: terminal ? terminal.status : "pending" as const,
    prompt_sha256: acceptance.prompt.sha256,
    reply_sha256: reply ? reply.sha256 : null,
    exchange_index: terminal ? terminal.exchange_index : null,
    requested_mode: acceptance.continuation.mode,
    requested_model: acceptance.requested_model ?? null,
    observed_model: terminal?.model?.id ?? null,
    native: structuredClone(terminal?.native ?? null),
    delivery_stages: terminal?.delivery.events.map(event => event.stage) ?? [],
    evidence: structuredClone(terminal?.evidence ?? null),
    session_relation: terminal ? terminal.session_relation : null,
    tool_coverage: terminal ? terminal.evidence.tools : null,
    record_count: 1 + (terminal?.records.length ?? 0),
    native_stop_confirmed: terminal ? terminal.native_stop_confirmed : null,
    report: terminal?.report ? { ...terminal.report } : null,
    failure_code: terminal?.failure_code ?? null,
  };
}

export function projectEntry(entry: Entry) {
  const { acceptance, terminal } = entry;
  return {
    ...projectFacts(entry),
    citations: acceptance.citations.map(projectCitation),
    claims: terminal ? terminal.claims.map(projectCitation) : [],
    diagnostics: terminal?.diagnostics?.map(d => ({
      code: d.code, rejected_count: d.rejected_claims?.length ?? 0,
    })) ?? [],
  };
}

/** Validated entries use a single step space, including the pending prompt. */
export function contribution(entry: Entry, selector: Selector) {
  if (selector === "prompt" || selector === 0) return { step: 0, text: entry.acceptance.prompt.text };
  if (selector === "reply") return findFinalResponse(entry.terminal);
  const record = entry.terminal?.records[selector - 1];
  return record ? { step: selector, text: payloadText(record) } : null;
}

export function readContribution(
  header: Header,
  entries: ReadonlyMap<string, Entry>,
  address: Address,
  options?: ReadContributionOptions,
): ContributionPage | null {
  if (address.workspace_id !== header.workspace_id) {
    throw new ViewError("WORKSPACE_MISMATCH", `address workspace '${address.workspace_id}' does not match ledger header`);
  }
  if (address.ledger_id !== header.ledger_id) {
    throw new ViewError("LEDGER_MISMATCH", `address ledger '${address.ledger_id}' does not match ledger header`);
  }
  const { selector } = address;
  const validSelector =
    selector === "prompt" ||
    selector === "reply" ||
    (typeof selector === "number" && Number.isSafeInteger(selector) && selector >= 0);
  if (!validSelector) throw new ViewError("INVALID_SELECTOR", `invalid contribution selector '${String(selector)}'`);

  const { offset, maxBytes } = pageBounds(options);
  const entry = entries.get(address.exchange_id);
  if (!entry) return null;
  const content = contribution(entry, selector);
  if (!content) return null;
  return {
    address: { workspace_id: header.workspace_id, ledger_id: header.ledger_id, exchange_id: address.exchange_id, selector },
    step: content.step,
    ...sliceBody(content.text, offset, maxBytes, options?.sha256),
  };
}

function pageBounds(options?: ReadContributionOptions) {
  const offset = options?.offset ?? 0;
  if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0) {
    throw new ViewError("INVALID_OFFSET", `invalid byte offset '${String(offset)}'`);
  }
  const maxBytes = options?.maxBytes ?? DEFAULT_EXCERPT_BYTES;
  if (typeof maxBytes !== "number" || !Number.isSafeInteger(maxBytes) || maxBytes < 4 || maxBytes > MAX_EXCERPT_BYTES) {
    throw new ViewError("INVALID_BUDGET", `maxBytes must be an integer in [4, ${MAX_EXCERPT_BYTES}]`);
  }

  return { offset, maxBytes };
}

/** Apply the same integrity checks and UTF-8 budgets to supplied inputs and quotations. */
export function readBody(text: string, options?: ReadContributionOptions) {
  const { offset, maxBytes } = pageBounds(options);
  return sliceBody(text, offset, maxBytes, options?.sha256);
}

function sliceBody(text: string, offset: number, maxBytes: number, expected?: string) {
  const buf = Buffer.from(text, "utf8");
  const total_bytes = buf.length;
  const sha256 = createHash("sha256").update(buf).digest("hex");
  if (expected !== undefined && expected !== sha256) {
    throw new ViewError("DIGEST_MISMATCH", `expected digest '${expected}', observed '${sha256}'`);
  }
  if (offset > total_bytes || (offset < total_bytes && isContinuationByte(buf, offset))) {
    throw new ViewError("INVALID_OFFSET", `offset ${offset} is out of range or not a UTF-8 scalar boundary`);
  }

  let end = Math.min(total_bytes, offset + maxBytes);
  if (end < total_bytes) {
    while (end > offset && isContinuationByte(buf, end)) end--;
  }
  return {
    sha256,
    text: buf.subarray(offset, end).toString("utf8"),
    bytes: end - offset,
    total_bytes,
    offset,
    next_offset: end < total_bytes ? end : null,
  };
}
