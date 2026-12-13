import { createHash } from "node:crypto";
import type { TimedEntry } from "./citation-history.ts";
import type { Endpoint, Entry } from "./records.ts";
import { check } from "./validation.ts";
import { contribution } from "./views.ts";

// Keep participant-controlled identifiers on one line and inside their own code span.
function label(value: string) {
  return "`" + value.replace(/[\p{Cc}\p{Zl}\p{Zp}`|]/gu,
    c => "\\u{" + c.codePointAt(0)?.toString(16) + "}") + "`";
}

function speakers(turns: readonly TimedEntry[]) {
  const names = new Map<string, string>();
  const owners = new Map<string, string>();
  const key = (id: string, session: string) => JSON.stringify([id, session]);
  function name(id: string, session: string, model?: string) {
    const k = key(id, session);
    const digest = createHash("sha256").update(k).digest("hex");
    const base = "@" + id + (model ? "/" + model : "");
    let size = 8;
    let handle = base + "#" + digest.slice(0, size);
    while (owners.has(handle) && owners.get(handle) !== k) {
      size += 4;
      check(size <= digest.length, "HANDLE_COLLISION", "Instance handle collision");
      handle = base + "#" + digest.slice(0, size);
    }
    owners.set(handle, k);
    return label(handle);
  }
  function receiver(entry: Entry) {
    const { participant_id, session_id } = entry.acceptance.binding.receiver;
    const model = entry.terminal?.model?.id;
    const display = name(participant_id, session_id, model);
    if (model) return display;
    const wanted = entry.acceptance.requested_model;
    return display + (wanted ? " (requested " + label(wanted) + ")" : " (model unreported)");
  }
  for (const { entry } of turns) {
    const { participant_id, session_id } = entry.acceptance.binding.receiver;
    const k = key(participant_id, session_id);
    if (!names.has(k) || entry.terminal?.model) names.set(k, receiver(entry));
  }
  function sender(endpoint: Endpoint) {
    if (endpoint.strength === "unknown") return "Unidentified sender";
    const { participant_id, session_id } = endpoint;
    const handle = session_id
      ? names.get(key(participant_id, session_id)) ?? name(participant_id, session_id)
      : label("@" + participant_id);
    return handle + (endpoint.strength === "asserted" ? " (asserted)" : "");
  }
  return { receiver, sender };
}

// Quote every line, including blank lines. Embedded Markdown and fenced code stay
// within their own speaker's contribution. The underlying transcript owns the bytes.
function quote(text: string) {
  return text.replace(/\r\n?/g, "\n").split("\n").map(line => line ? "> " + line : ">").join("\n");
}

const utc = (iso: string) => new Date(iso).toISOString().replace("T", " ").replace("Z", "");

export function renderTranscript(timeline: readonly TimedEntry[], snapshot: string, assignment?: string) {
  const turns = assignment === undefined ? timeline
    : timeline.filter(t => t.entry.acceptance.binding.assignment_id === assignment);
  check(turns.length, "SOURCE_UNAVAILABLE", "No exchanges in this selection");
  const { sender, receiver } = speakers(turns);
  const numbers = new Map(turns.map(({ entry }, i) => [entry.acceptance.exchange_id, i + 1]));
  const events: { order: number; line: string }[] = [];
  const sections: string[] = [];
  const references = ["| Turn | Assignment | Exchange |", "| ---: | --- | --- |"];
  let replies = 0;
  for (const [i, { entry, accepted, committed }] of turns.entries()) {
    const { acceptance: a, terminal: t } = entry;
    const from = sender(a.binding.sender), to = receiver(entry);
    const reply = contribution(entry, "reply");
    const n = i + 1;
    const link = "[" + n + "](#turn-" + n + ")";
    const phase = t ? (reply ? "Final reply" : t.status) : "pending";
    events.push({ order: accepted, line: `| ${utc(a.accepted_at)} | ${link} | Prompt | ${from} → ${to} |` });
    if (t && committed !== undefined) {
      events.push({ order: committed, line: `| ${utc(t.exchange_end)} | ${link} | ${phase} | ${to} |` });
    }
    const context = a.citations.map(c => {
      const target = numbers.get(c.target.exchange_id);
      const part = c.target.selector === "prompt" ? " prompt from" : "";
      return c.relation + part + " " + (target ? `[turn ${target}](#turn-${target})` : label(c.target.exchange_id));
    });
    if (a.continuation.mode === "native_resume" && a.continuation.expected_head) {
      const head = numbers.get(a.continuation.expected_head);
      if (head) context.push(`expected prior [turn ${head}](#turn-${head})`);
    }
    references.push(`| ${link} | ${label(a.binding.assignment_id)} | ${label(a.exchange_id)} |`);
    const mode = { fresh: "Fresh session", native_resume: "Native resume", reconstruction: "Reconstructed context" }[a.continuation.mode];
    const history = !t ? mode + " requested"
      : t.session_relation === "unverified" ? mode + " requested · continuity unverified"
      : t.session_relation === "resume_observed" ? "Native resume observed" : mode;
    sections.push(`## Turn ${n}`, [history, ...context].join(" · "),
      `**${from}** · Prompt · ${utc(a.accepted_at)} UTC`, quote(a.prompt.text));
    if (reply && t) {
      replies++;
      sections.push(`**${to}** · Final reply · ${utc(t.exchange_end)} UTC`, quote(reply.text));
    } else {
      const failure = t?.failure_code ? " · " + label(t.failure_code) : "";
      const end = t ? " · " + utc(t.exchange_end) + " UTC" : "";
      sections.push(`**${to}** · ${phase}${failure}${end}`, "_No final reply in this snapshot._");
    }
  }
  const schedule = events.sort((a, b) => a.order - b.order).map(e => e.line);
  const markdown = [
    "# Conversation transcript",
    assignment === undefined ? "All published assignments" : "Assignment " + label(assignment),
    `**${turns.length} ${turns.length === 1 ? "prompt" : "prompts"}** · ${replies} final ${replies === 1 ? "reply" : "replies"} · Times in UTC`,
    "## Timeline",
    ["| Time (UTC) | Turn | Event | Participants |", "| --- | ---: | --- | --- |", ...schedule].join("\n"),
    "The timeline follows ledger order. Each prompt stays with its final reply below. Handles identify recorded instances.",
    ...sections, "## Exchange references", references.join("\n"), "Snapshot " + label(snapshot),
  ].join("\n\n") + "\n";
  return { markdown, turns: turns.length, replies };
}
