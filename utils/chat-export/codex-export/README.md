# Codex chat export

Exports a locally persisted Codex task into:

1. A canonical exchange-envelope JSONL intermediate representation.
2. Markdown with tunable structural, house, diarized, or dialogue formatting.

This directory is independent of `claude-export`. Codex-specific source
resolution and parsing sit above the client-agnostic contracts in `../shared`.

## Agent-facing export

Inside a Codex task:

```powershell
& "D:\aghado01\science-facility\utils\chat-export\codex-export\Export-CodexChat.ps1"
```

The `chat-export` skill runs the wrapper in the task's own PowerShell process.
Persistent MCP shells can lack `$env:CODEX_THREAD_ID`. If the variable is
missing, the wrapper requires an explicit `-ThreadId` and never guesses from
modification times. By default, Markdown is written to
`$env:JSO_EXPORT_DIR`, or `D:\aghado01\.discussion` when that variable is unset.
The exchanges JSONL and its `.jidx` remain in the returned working directory.

The wrapper returns:

```text
MarkdownPath
ExchangesPath
ThreadId
RolloutPath
SelectedSegmentId
WorkingDir
RunStamp
RunDir
NormalizeWhitespace
OutputEncoding
Stats
```

Agents should report those paths without reading the exported conversation back
into model context.

## Markdown controls

The default Markdown contains prompts, final replies and async questions.
It omits progress updates, tool data and markers. The equivalent command is

```powershell
& "$PWD\Export-CodexChat.ps1" `
    -Format Structural `
    -Exclude thinking,commentary,tool-calls,tool-results,subagents,synthetic,timestamps,session-markers,exchange-markers
```

An explicit `-Exclude` replaces the whole list. The skill uses
`-Exclude synthetic` for a verbose export. Pass an empty exclusion list to
retain every supported component.

```powershell
& "$PWD\Export-CodexChat.ps1" -Format House -Exclude @()
```

Final Markdown normalization defaults to enabled. For forensic comparison,
bypass only that postprocessor with the boolean option below. Choose another
output prefix so the unnormalized view does not overwrite the normalized file:

```powershell
& "$PWD\Export-CodexChat.ps1" `
    -OutputPrefix Codex-pre-normalization `
    -NormalizeWhitespace:$false
```

The opt-out does not bypass parsing or Markdown rendering and does not alter the
canonical exchanges JSONL.

Markdown files default to BOM-less UTF-8. Pass `-OutputEncoding Utf16LE` for an
`FF FE` BOM followed by the rendered .NET UTF-16 code units verbatim. This
changes only the Markdown writer; snapshot and exchange JSONL remain UTF-8.

For a strict normalized/pre-normalization pair from one frozen source and one
renderer invocation, use the shared research wrapper instead of invoking this
script twice:

```powershell
& "D:\aghado01\science-facility\utils\chat-export\Export-ChatWhitespacePair.ps1" `
    -Provider Codex `
    -OutputEncoding Utf16LE
```

Supported formats:

- `Structural`
- `House`
- `Diarized`
- `Dialogue`

Supported exclusion tokens:

- `thinking`
- `commentary`
- `tool-calls`
- `tool-results`
- `subagents`
- `synthetic`
- `timestamps`
- `session-markers`
- `exchange-markers`

Exclusions affect Markdown only. Exchange envelopes retain the normalized
records.

## Library endpoints

```powershell
. "D:\aghado01\science-facility\utils\chat-export\codex-export\codex-jso-run.ps1"

# Stop at the exchange-envelope IR.
Invoke-CodexThreadExport `
    -ThreadId $env:CODEX_THREAD_ID `
    -WorkingDir D:\portable\codex-export-runs `
    -RunThrough Exchanges

# Produce both exchange IR and Markdown.
Invoke-CodexThreadExport `
    -ThreadId $env:CODEX_THREAD_ID `
    -MarkdownDir D:\aghado01\.discussion `
    -Format Structural `
    -NormalizeWhitespace:$false `
    -OutputEncoding Utf16LE
```

## Exchange-envelope IR

Codex source resolution and record parsing are provider-specific. The resulting
canonical snapshot conforms to the shared frozen-source contract, and exchange
JSONL writing, run/path resolution, and Markdown rendering delegate to
`../shared`. `New-CodexJsonlSnapshot`, `Export-CodexExchanges`, and
`ConvertTo-CodexMarkdown` remain available as compatibility adapters.

Shared Markdown is invoked with `IdentityKind Thread`, so Codex frontmatter uses
`thread_id`; Grok's default shared policy continues to use `session_id`.

Each JSONL line is one human-initiated exchange:

```text
_xid
_xidx
_thread_id
_turn_id
_source_thread
_session_uuid
_session_depth
_exchange_start
_exchange_end
_turn_count
_model
_effort
_user_label
_status
records[]
```

Atomic record types currently emitted:

- `prompt`
- `thinking`
- `response` with `phase: commentary | final_answer`
- `tool_call` with a matched `response` when present
- `subagent` activity marker

The parser uses `response_item` messages and ignores their ordinary
`event_msg` mirrors. An `item_completed` event with an `AgentMessage` marked
`delivery: async` supplies a separate response, such as a question asked
during tool use.

Desktop can store workspace rules, environment details and skill instructions
as user-role blocks after `turn_context`. The parser checks each block's
provenance and falls back to `content_item_kinds` to separate injected context
from the user's own text and images. Injected blocks become `synthetic`
records whose `reason` is the content kind, for example
`agents_md.instructions` or `additional_content.codex_apps_open_page`, falling
back to the provenance type. A block joins the exchange of the prompt it
accompanies. That is the exchange its own message or the turn's next prompt
opens, or the open exchange when it arrives mid-turn. Context for a turn that
never has a human prompt is dropped with that turn. Developer-role
instructions are not user input and are not exported. Older records without
those fields keep the positional bootstrap check. Adjacent prompt fragments
rejoin without added whitespace.

A user message sent while a turn is running stays in that turn's exchange as
an `interjection` record, with any injected context it carried. It renders
as a "(mid-turn)" block between what the assistant said before and after it,
the same way Claude exports render mid-turn messages, and no exclusion option
removes it. Tasks initiated solely by another thread have no human prompt and
do not open an exchange.

Codex Desktop can import a conversation from another agent, such as Claude
Code. Each imported turn has a `turn_id` of `external-import-turn-N` and no
`turn_context`, and keeps only text:
- Tool use is flattened into assistant text blocks:
  `[external_agent_tool_call: Name] … [/external_agent_tool_call]` and
  `[external_agent_tool_result] … [/external_agent_tool_result]`. These become
  `tool_call` records; each result answers the oldest open call.
- The turn's last plain assistant text is its final reply. Earlier text
  becomes `commentary`.
- Claude Code's harness records, such as interrupt markers, task
  notifications and command output, are told apart from the user's own text
  by Claude's text rules in `claude-export/claude-harness.ps1`, the same rules
  the Claude exporter uses. They become `synthetic` records that lead a
  prompt-less exchange, so the reply that follows them reads as a
  continuation of the previous prompt.

Imported exchanges are marked `_imported`.

## Storage and active tasks

Codex rollouts are resolved from:

```text
%CODEX_HOME%\sessions\YYYY\MM\DD\rollout-*-<thread-id>.jsonl
%CODEX_HOME%\sessions\YYYY\MM\DD\rollout-*-<thread-id>_<segment-id>.jsonl
%CODEX_HOME%\archived_sessions\rollout-*-<thread-id>.jsonl
%CODEX_HOME%\archived_sessions\rollout-*-<thread-id>_<segment-id>.jsonl
```

Each path can also end in `.jsonl.zst`. The shared `Open-ChatSourceStream`
reads compressed rollouts in place and measures offsets in decoded JSONL
bytes. It uses the native `ZstandardStream` in PowerShell on .NET 11 or later,
such as Codex's bundled runtime. On older runtimes it streams the rollout
through Python 3.14+'s standard-library `compression.zstd`, resolving the real
interpreter behind any launcher shim. A decoder failure raises an error rather
than ending the stream early. The Python path decodes from the start on each
open, so very large rollouts export more slowly there. Snapshots and exchanges are always
uncompressed, even for archived chats. They can contain context and tool
data excluded from Markdown.

Each filename's logical id must match its leading `session_meta.id`. A
suffixed UUID is the physical segment id. In `session_meta.history_base`,
`thread_id` names the predecessor segment. The byte offset and cumulative
record count define the retained prefix. A fork can refer to another
logical thread through `forked_from_id` when its fork cutoff agrees with
`history_base`. Only the named predecessor contributes history. Later
parent turns stay out of the fork.

If several graph leaves exist, the unique leaf with the greatest cumulative
logical ordinal is selected. Equal leaves fail explicitly instead of falling
back to file size or modification time; `-LeafSegmentId` is available as an
explicit override. Missing predecessors, cycles, offsets between records, and
cumulative-ordinal mismatches also fail before rendering.

When `CODEX_HOME` is unset, `%USERPROFILE%\.codex` is used. The selected leaf is
snapshotted with read/write/delete sharing and an incomplete final JSON line is
dropped if the snapshot races a write. Export results retain `RolloutPath` as
the leaf-path compatibility field. Library results also report `RolloutPaths`,
`SelectedSegmentId`, and `SegmentManifest`; the agent-facing wrapper returns the
selected segment and concise fragmentation/discarded-tail stats without dumping
the full manifest.

The export is a snapshot. If invoked during an active response, the current
exchange may correctly have `_status: "in_progress"` and will contain only
content persisted before the snapshot.

## Portable runstamp layout

`WorkingDir` is always the relocatable root, never the directory for one
particular invocation. Every invocation selects a UTC `RunStamp` in
`yyyyMMdd_HHmmss` form and writes its internal artifacts beneath:

```text
WorkingDir\
└── RunStamp\
    ├── raw\
    │   ├── rollout-<thread-id>.jsonl
    │   └── rollout-<thread-id>.jidx
    ├── exchanges\
    │   ├── <prefix>-<thread-id>.jsonl
    │   └── <prefix>-<thread-id>.jidx
    └── output\
        └── <prefix>-<thread-id>.md
```

Passing `-WorkingDir` only relocates this structure. It does not suppress the
runstamp layer. Pass `-RunStamp` to coordinate stages around an existing run;
the value is validated against the canonical UTC format. When omitted, the
runner calls the shared `Get-JobTimestamp`.

The default root is:

```text
%CODEX_HOME%\tmp\codex-jso-run
```

An explicit `MarkdownPath`, `MarkdownDir`, or `$env:JSO_EXPORT_DIR` may place
the final deliverable outside the run directory. Raw and exchange IR artifacts
remain scoped to the runstamp.
