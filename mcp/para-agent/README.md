# para-agent

An MCP server with two deliberately separate supervisory surfaces:

- a **Console plane** for spawning, driving, and observing persistent multiplexer panes; and
- a typed **mediation plane** for one evidence-backed Primary-to-Para turn through a validated native-stream application adapter.

Supervisor-agnostic: any MCP-speaking client can use it. Backend-agnostic: it speaks only the tmux command language, so it runs on [psmux](https://github.com/psmux/psmux) on native Windows and on real tmux elsewhere.

**Draft (0.1.0).** The mediated client collection includes Google Antigravity CLI (`agy`), Claude Code (`claude`), and Codex CLI (`codex`). Each has a version-labelled native stream fixture. The original Claude–AGY prototype let Claude brief Antigravity. Today any MCP supervisor can select AGY by its application ID. See [Verified behavior](#verified-behavior).

## Why this exists

An MCP tool call is a fresh process every time. Shell state does not survive between calls, so an agent driving a shell normally cannot set a variable in one turn and read it in the next.

A multiplexer server is a daemon that outlives every command sent to it. Panes therefore keep their shell variables, working directory, environment, and any running program across separate supervisor turns. That turns a stateless tool surface into a genuinely persistent interactive console.

The mediation plane solves a different problem. Para-agent owns a third, mediation-level transcript for prompts actually accepted through `delegate`; it does not export either application's native transcript and it does not infer a dialogue from later console activity. Exact ingress text comes from the typed request. Model identity, exposed reasoning, tool observations, native identifiers, and terminal reply come only from correlated validated native events.

## Architecture boundary

```text
MCP delegate handler
  -> MediatedTurnService
     -> ConversationGate
     -> ApplicationAdapter
     -> ProcessNativeClient
     -> RawTraceSink
     -> ExchangeAssembler (pure projection seam)
     -> TranscriptStore

MCP assignment_prepare / assignment_submit / assignment_status / assignment_cancel (host opt-in)
  -> AssignmentService for admission, recovery and waiting
     -> WorkspaceWriter / WorkspaceTranscript
     -> Claude, AGY or Codex packet adapter
MCP assignment_read / assignment_export
  -> verified published workspace prefix / reconstruction

MCP send/read/wait/run/exec
  -> Mux / capture
  -> Console Journal
```

These are separate evidence systems. `send`, `read`, `wait`, `run`, and `exec` remain useful escape hatches, but they never create or imply a mediated exchange boundary. The Console Journal records command/process activity; the transcript ledger records only durably accepted semantic turns.

`ExchangeAssembler` is intentionally pure: it performs no I/O, allocates no ID or index, reads no clock, invokes no adapter, and invents no provenance. The mediated transaction stays open while the native client and adapter collect the complete receiver-authoritative final reply or terminal outcome. Only then does `MediatedTurnService` ask the assembler for a commit projection. The store owns acceptance, the canonical ingress prompt, terminal index allocation, validation, and commit; it file-syncs the terminal row before its terminal marker and returns those exact persisted authorities. Only after that receipt exists does the assembler construct the MCP result. Its `egress` evidence is therefore return-only and is never smuggled into the already-committed exchange. If normal assembly rejects after durable acceptance, the service terminalizes through a minimal failed-envelope projection with no reply or invented provenance; a regression covers that safety path.

The frozen boundary is [MEDIATED-EXCHANGE-CONTRACT.md](contract/MEDIATED-EXCHANGE-CONTRACT.md). The bundled [primary-agent skill](skills/primary/SKILL.md) teaches the public operations, but it is a downstream guidance projection: live MCP schemas and the frozen contract remain authoritative.

### Engineering checks

Node runs the TypeScript directly. The [compiler configuration](tsconfig.json)
requires erasable syntax and explicit type imports. For new v3 code, keep the
assignment service independent of concrete clients and let the host inject an
adapter. The reader can reconstruct published facts without loading the writer,
process transport or MCP server. The [import test](tests/architecture.test.ts)
checks these runtime boundaries and limits direct imports of unchecked JavaScript.

Keep three checks together when extending the protocol.

- At the MCP boundary, compare actual discovery schemas with calls through the
  SDK. The [in-memory example](tests/mcp-boundary.test.ts) uses strict objects,
  tagged alternatives under a named field and a structured reply.
- At the process boundary, check the inferred request and result types as
  [consumers see them](tests/type-contracts.ts). Exercise the runtime paths
  with [real child processes](tests/native-client.test.js).
- For persisted rows, keep top-level field names aligned with the JSON Schema.
  Use [fixtures and replay](tests/transcript-v3.test.js) to test values and
  relationships across rows.

Run `pwsh -NoProfile -File ./tests/run.ps1` for the bounded suite. Register
new `.test.ts` and `.test.js` suites in [the manifest](tests/test-manifest.json).
The typecheck covers TypeScript and leaves the remaining JavaScript unchecked.

### Workspace transcript v3 experiment

The [v3 registry](src/schemas/transcript-v3.schema.json) and [assembler](src/v3/assembler.ts)
back the [assignment service](src/v3/service.ts) with durable acceptance, independent
waits and crash recovery. The existing `delegate` and `scrutinize` tools keep their v2
contracts. Bounded v3 process tests use disposable stdio servers and a counting adapter.

#### Public assignment tools

To enable the [assignment tools](src/assignment-tools.ts), set `PARA_ASSIGNMENT_CLAUDE` to the
absolute path of the qualified Windows Claude executable in the trusted host launcher.
Leave it unset to omit them. The launch workspace comes from `PARA_WORKSPACE_ROOT`
or the server's working directory. Use this setting only for clients trusted to read
the entire published v3 workspace and submit review packets. The shared workspace
principal identifies that grant. The host can add the following options.

| Launcher variable | Effect |
| --- | --- |
| `PARA_ASSIGNMENT_AGY` | Absolute AGY executable for fresh Gemini reviews |
| `PARA_ASSIGNMENT_CODEX` | Absolute Codex CLI executable for independent Astra reviews |
| `PARA_ASSIGNMENT_SENDER` | Stable application label for new turns, recorded as asserted. Omit for unknown. Keep the label fixed for exact retries. |
| `PARA_ASSIGNMENT_RESUME` | Comma-separated subset of `claude,agy,codex` for native continuation. Off by default. Bind each selected reviewer separately. |

For a fresh review, the calling agent runs the following sequence.

1. Call `assignment_prepare` with `{"operation":"submit"}`. Keep the returned
   `attempt` object unchanged before dispatch. Preparation is stateless. It creates
   no ledger, sends no prompt and requires no credential entry. The caller retains
   the reference across reconnects. The server keeps no separate prepared-attempt log.
2. Call `assignment_submit` with that `attempt`, a `question` and an `evidence` string.
   Choose `reviewer` of `claude` (default), `agy` or `codex` if configured. Each text
   field allows up to 65536 UTF-8 bytes. The receipt names the exchange
   and assignment. A pending receipt means accepted work, with no promise of completion.
   Optional `deadline_ms` sets the execution limit for this attempt, including
   peer reviews and follow-ups. Omitting it leaves the turn without an
   execution deadline. Supply a positive millisecond value only when a limit
   is intended. Keep it unchanged for retries. For pre-change receipts use
   `assignment_status`. To replay a former implicit limit specify `180000`.
3. Call `assignment_status` with the same `attempt` and optional `wait_ms` from 0 to
   30000. This wait does not change the execution deadline. Status also works
   when the submit response was lost. On `ATTEMPT_UNAVAILABLE`
   or `OWNER_BUSY`, acceptance remains unknown. Keep the reference. An exact resubmit
   can take over after a writer exits. Changing the input conflicts. Changing the key
   can dispatch new work. Check the returned status and any failure code.
   While pending, poll the same attempt. A timeout is a recorded outcome.
   Starting another attempt can consume more quota even after a timeout.
4. Call `assignment_read` with `{"query":{"op":"list"}}` to discover exchanges, or
   use `{"query":{"op":"read","exchange_id":"…","selector":"reply"}}` for the reply.
   Use `compare` with `earlier` and `later` exchange IDs in acceptance order.
5. Call [`assignment_export`](#markdown-transcripts) with `{}` for the workspace
   or `{"assignment_id":"…"}` for one assignment.

To stop a turn deliberately, call `assignment_cancel` with the saved `attempt`
on the MCP process running it. A true `stop_requested` means the process
requested cancellation. Check `assignment_status` for the final outcome and
`native_stop_confirmed`. Other hosts can read the receipt but cannot stop the job.

For each additional turn prepare a new attempt with operation `continue`.

- For an independent second opinion, submit only the attempt, the other
  `reviewer` and `peer_of` set to the initial exchange ID. The host sends
  the original packet verbatim. Repeat with the same initial exchange for
  a third reviewer. None of these packets includes a peer reply.
- To quote another turn, submit a question, evidence, explicit reviewer and
  `challenge` containing the source `exchange_id`, whole reply `sha256` and a
  nonempty half-open range `[start, end)` of at most 65536 bytes on UTF-8 boundaries.
  Its `relation` defaults to `challenges`. Use `answers` to reply to a critique.
  Optional `challenge.context_from` includes the selected reviewer's own
  earlier report in this assignment, up to 65536 bytes.
- A challenge normally starts a new session. For a native follow-up submit the
  `continue` attempt, `reviewer`, `question`, `evidence` (possibly empty)
  and `resume_from` with the latest exchange ID in that reviewer's session.
  Without a `challenge`, the host sends only the new question and evidence.
  Add a `challenge` if a specific quote is also needed.
  This can differ from the quoted exchange. The writer checks the expected
  head before admission. On `HEAD_ADVANCED`, read the newer exchanges first.
  Exact retries recover the original receipt. Callers cannot supply a native
  conversation ID, sender, model, executable or principal.

The [MCP reader](src/assignment-read.ts) supports the [investigation queries](#independent-assignment-reader)
below. For `read`, pass `exchange_id` and `selector` directly inside `query`. The host supplies
the workspace and ledger IDs. List pages allow up to 20 items and body pages allow
`maxBytes` from 4 to 8192. Pages can shrink to keep the compact JSON result under 48 KiB.
Repeat the original query with the returned `next_cursor` as a top-level `cursor`.
Continue until it is null. The cursor binds the query and offset to a verified ledger
prefix across appends and reconnects. It carries no authority. Omit the cursor for a
current view. If the prefix no longer verifies, reading stops.

Run `pwsh -NoProfile -File ./tests/run.ps1 -Suite assignment-public` for bounded tests.
The optional `-Live -Suite live-assignment-public` uses one signed-in Claude turn, then
reopens through a second launcher with an unavailable executable to check recovery.
Claude may retain the native session after the temporary workspace is removed.
The optional `-Live -Suite live-assignment-cross` uses four Claude and two
AGY turns. It compares a Claude resume with two fresh reconstructions of the
same answer packet and reopens the transcript through an offline client.
The optional `-Live -Suite live-assignment-agy` spends three Gemini turns.
It seeds a random label, asks the same question in another conversation and
in the original conversation after restart, and checks offline recovery.
The optional `-Live -Suite live-assignment-codex` runs the same control with
three Astra turns. The `assignment-public` suite exercises three simulated
reviewers over stdio without using a subscription. The opt-in
`live-assignment-triad` suite uses the same script with two real turns per
reviewer. Each remembers a short label and replies `RED GREEN BLUE`.
After restart, each receives one word quoted from a different peer and
returns the remembered label and that word. An offline reader checks the
prompts, replies, session identities, usage, retries and transcript. Set
`PARA_TRIAD_WORKSPACE` to a new absolute directory to retain that ledger.
Providers can retain native histories and local origin receipts after the tests.

#### Markdown transcripts

Export any published v3 workspace or a saved v3 transcript locally. From the
para-agent package directory, use the package's Node runtime.

```sh
node scripts/export-transcript.mjs ../..
node scripts/export-transcript.mjs /path/to/workspace --assignment ID --out review.md
node scripts/export-transcript.mjs /path/to/saved-rows.jsonl --out conversation.md
```

The workspace form reads the verified published prefix, even if a turn is
pending. For a standalone archive, supply complete v3 rows as a JSON array or
newline-delimited JSON. The CLI needs no running server, provider or sign-in.
It cannot recover console, v2 or private provider history from v3.

The MCP tool writes under `<workspace>/.para-agent/v3/exports/`. The CLI also
accepts `--out` with a Markdown path in an existing directory. Saved files
default to a content-derived name beside the source. Both return the path,
prompt and final reply counts, snapshot ID, byte count and SHA-256. Identical
exports can reuse a file. Different content never overwrites a previous export.

The timeline follows published event order with UTC timestamps, so concurrent
replies can arrive out of order. Each numbered turn groups the prompt with its
own final reply or recorded outcome. Handles combine participant, observed model
when available and a short session fingerprint. Requested models and unknown
senders are labeled separately. The reference table links back to exchange IDs.
The file contains complete shared prompts and replies, including supplied evidence.
Treat embedded Markdown as untrusted content and review it before sharing.

#### Ledger structure

The [three-participant fixture](tests/fixtures/transcript-v3/interleaved.json) starts
with A asking B a question. B cites that pending question when asking C. C's answer
commits first. The outer exchange ends interrupted. Both prompts remain addressable,
and only C has a final answer. Run the example and its negative cases from this directory
with `pwsh -NoProfile -File ./tests/run.ps1 -Suite transcript-v3`.

- `WorkspaceTranscript.replay(rows)` validates a published prefix in order. The header
  identifies the workspace and ledger. An acceptance records both endpoints, the
  assignment and the exact prompt. Each terminal and marker publish together.
  Replay preserves outstanding acceptances. It never launches or repairs anything.
- `summary(exchangeId)` exposes binding strength, session observations, claim references
  and coverage without prompt bodies or recovery proofs. `read(address, options)` selects
  the prompt at step 0, an original receiver step numbered from 1, or the final
  `reply`. Addresses carry `workspace_id`, `ledger_id`, `exchange_id` and `selector`.
  Use `sha256` to check the whole payload, and `offset` and `maxBytes` for UTF-8 pages.
- Text and excerpt digests cover exact UTF-8 bytes. Excerpt ranges are half-open.
  Acceptance and terminal record digests use [semantic JSON v1](src/client-integration/semantic-json.js).
  Keep `rows()` for trusted snapshot export. It includes the full records.

#### Admission and recovery

Use the [internal protocol](src/v3/protocol.ts) from a trusted host. For an unbound caller,
obtain a random key and independent secret with `prepareCapability()` **before** submission.
Have the host keep `attemptReference(request)` before dispatch and across reconnects.
It copies the operation and credential. Treat this as private host state. A principal
must come from a verified host registration.
For a host-bound sender, supply an independent `resolvePrincipal` mapping to the service.
It must match both the participant and any claimed session. Do not expose those fields
as caller-controlled MCP arguments.

- `submit(request, signal?)` returns the accepted IDs and current status. Keep the key,
  credential and exact intent unchanged when retrying. A changed intent conflicts after
  authorization. Changing the key starts a new attempt. A fresh submission creates an
  assignment. A continuation names an existing assignment. Adapters without a native
  reservation check reject resume before dispatch.
- `recover(reference)` looks up a published receipt in the same workspace without the
  original prompt or exchange ID. It never takes the writer lease, runs preflight or
  dispatches. `ATTEMPT_UNAVAILABLE` covers unpublished, missing and unauthorized attempts.
  Acceptance is still unknown. Keep the same reference and avoid starting a new attempt.
- `inspect(id, credential)` and `wait(id, credential, waitMs, signal?)` read published state.
  Local waiters share a verified snapshot when the job settles. Peers poll the publication
  marker and reverify the journal on change or expiry. A wait timeout returns the latest
  receipt. Aborting a wait or a submission RPC detaches the waiter. Only owner-local
  `cancel(id, credential)` or the execution deadline requests adapter cancellation.
  If stop remains unconfirmed, the lane stays quarantined.
- One writer owns preflight, dispatch and finalization across concurrent lanes. It releases
  at idle, even if the host stays open. A peer can read pending prompts and recover an
  authorized retry while the writer runs. `OWNER_BUSY` means acceptance is unknown.
  Retry with the same credentials. There is no forwarding or background daemon.

The [store](src/v3/store.ts) keeps one ordered `.para-agent/v3/ledger.jsonl` per canonical
local workspace. The synced acceptance is the only admission record. A transaction on
`writer.sqlite` uses Node's built-in SQLite solely for local process exclusion. The database
contains no transcript or retry table. Never delete a live lock file. The
[reader](src/v3/snapshot.ts) verifies the prefix named by an atomically replaced
`published.json`. It never repairs the journal. Keep the directory together. Copied or
relocated ledgers fail the workspace identity check.

On publication failure the owner reports the original error to attached waiters. Peers
see only the last published state. On takeover the writer validates the journal, repairs
a missing terminal marker and marks unfinished exchanges interrupted with
`WRITER_RECOVERY`. Takeover can happen within one process. No automatic replay occurs.
A crash can leave zero launches or one launch whose outcome is unknown. A torn row or
changed published prefix blocks further writes. This design targets small local
transcripts and process exits.
It replays the journal on open and makes no guarantee about power loss or network filesystems.

Run `pwsh -NoProfile -File ./tests/run.ps1 -Suite assignment-service` for lifecycle tests
and `pwsh -NoProfile -File ./tests/run.ps1 -Suite assignment-process` for dropped responses,
live handoff and two competing successors at three crash boundaries.

#### Two-pass packet review

The [review builder](src/v3/review.ts) is for trusted hosts that already have workspace
read and execution authority. It selects a passage by exchange ID, whole report SHA-256
and half-open UTF-8 byte range. The accepted prompt is exactly the text sent to stdin,
including the evidence and passage. The [Claude profile](src/v3/claude-profile.ts) pins
Windows Claude Code 2.1.345, Opus 5.5, xhigh, safe mode and an empty tool list. Its
explicit executable path comes from the host. It uses a dedicated packet directory and
the local user's default Claude store. The ordinary v2 delegate keeps its existing policy.

The [AGY profile](src/v3/agy.ts) pins Windows AGY 1.5.30, Gemini 4 Neon High,
high effort, sandbox and strict tool permissions. It checks the reported model,
conversation IDs and successful final result, rejecting observed tool events.
AGY assigns the conversation UUID during execution. On a verified first turn
starting at step zero, the host stores a create-only, 64-byte digest under
`%USERPROFILE%\.gemini\para-agent\agy-origins`. The digest binds the acceptance
to the native store, UUID and database file identity. No database content is read.
If the store or receipt is unavailable, the fresh answer remains readable.
Earlier unverified histories cannot be resumed.

For continuation the writer checks the origin receipt, assignment, session,
model and latest accepted head before passing `--conversation <UUID>` to AGY.
The input must immediately follow the last observed response. Repeated updates
at a step must agree on type, and the steps must be contiguous through the
completed response. AGY provides step indices and no native turn UUID. A gap
or reset leaves a valid final answer readable with unverified continuity and
blocks further native dispatch on the lane. External activity can be detected
only after dispatch. A verified resume does not establish complete context retention.

The [Codex profile](src/v3/codex.ts) pins Windows Codex CLI 0.177.1,
`gpt-6.3-astra` at medium effort. A fresh stdio app-server process runs
each exchange. The receiver is `codex-cli`, distinct from a desktop sender
named `codex`. The handshake checks the read-only sandbox and disables
inherited MCP servers for this thread before writing the prompt. Interactive
requests, tool items and reroutes invalidate the review. This is a local
reviewer profile, without a guarantee of identical provider system context.

For Codex a create-only digest under `%USERPROFILE%\.codex\para-agent\codex-origins`
binds the thread to its origin. Before sending a follow-up the service checks
both the ledger head and the latest completed native turn ID. Manual CLI use
can still race this check. A verified answer requires the same thread and
turn throughout, an exact prompt echo, one final answer, successful completion
and model evidence from that turn's native usage record. The adapter examines
only the last 4 MiB of the specific rollout under the default Codex sessions
directory. Missing model evidence fails the exchange. The partial trace keeps
selected evidence and excludes configuration, earlier turns and private deltas.

The reader exposes reported token counts per exchange when available. Claude
reports per-model counts since the last result, AGY reports result-level counts
and Codex reports native turn counts.
Missing categories are unknown. Categories may overlap.

For Claude the service mints each fresh native target from the workspace ledger, exchange and
profile. Only that workspace can derive a valid resume origin for this profile.
The writer reserves it through terminal publication. A changed store, imported ID or
unconfirmed origin cannot start a resume. This exclusion covers cooperating v3 writers.
Independent manual CLI use is outside it. A matching native ID does not establish
which prior tokens the model saw.

Reconstruction starts a new history and requires verified bytes from a predecessor
of the same participant. A rejected citation batch is retained under `diagnostics`.
An unsupported continuity claim becomes `unverified`. In either case a reply only
survives if the entire revised observation passes validation. Summary views expose
diagnostic codes and counts. Trace completeness is independent of claim validation.

Run `pwsh -NoProfile -File ./tests/run.ps1 -Suite assignment-review` for bounded checks.
The separate `-Live -Suite live-assignment-review` run spends three Claude turns, with
two disposable stdio peers. It needs a signed-in supported CLI. The test removes its
workspace, including the private `.para-agent/v3/traces` captures. Claude may retain
native sessions. Set `PARA_REVIEW_RECEIPT` to a new file path to save the test's prompts,
reports, selected passage and observations without recovery secrets or raw streams.
The test reserves the file before launching and leaves it empty if a later check fails.

#### Independent assignment reader

From the package directory, use the [local inspector](scripts/inspect-assignment.mjs)
with a workspace containing a published v3 ledger. It runs as the workspace operator.
It does not contact a model, open a native trace, acquire a writer lock or repair a tail.
The inspector reads the same ledger as `assignment_read`. A v2 console journal or pilot summary alone cannot supply
the v3 acceptance and terminal rows.

```nu
let root = 'D:/path/to/workspace'
let page = (node scripts/inspect-assignment.mjs $root | from json)
let id = $page.result.items.0.exchange_id
let refs = { op: references, exchange_id: $id, snapshot_id: $page.snapshot_id }
node scripts/inspect-assignment.mjs $root ($refs | to json -r) | from json
```

Use a Node runtime supported by this package. Each invocation reads the current
published prefix. Reuse the returned `snapshot_id` across calls. A changed snapshot
returns `STALE_SNAPSHOT`. Restart pagination from the first page in that case.
List queries take `offset` and `limit` (default 20, maximum 100) and return `total`
and `next_offset`. Body queries take a UTF-8 byte `offset`, `maxBytes` (4 to 65536)
and optional whole-body `sha256`. Supply a snapshot ID or a body digest on later pages.

| Query `op` | Fields | Result |
|---|---|---|
| `list` | Optional `assignment_id` | Exchanges in acceptance order with authorship strength, delivery stages, session evidence, report and input metadata |
| `references` | `exchange_id` | Acceptance citations followed by terminal claims, with phase-local indices, historical resolution and current availability |
| `read` | `address` with workspace, ledger, exchange IDs and selector | A prompt, step or reply page. A local reference's `target` is an address |
| `inputs`, `input` | `exchange_id`, plus `index` for a body | Supplied input metadata or exact bytes |
| `quote` | `exchange_id`, `phase`, `index` | Stored excerpt on the citing exchange. For phase `diagnostic`, also pass `diagnostic` |
| `diagnostics`, `rejected` | `exchange_id`, plus diagnostic index `diagnostic` for rejected claims | Validation codes and counts, or rejected assertions with declared and actual excerpt digests |
| `omissions`, `omission` | `exchange_id`, plus `index` for a body | Trace gap codes and metadata or a detail page |
| `compare` | Exchange IDs `earlier` and `later` in acceptance order | Changes in reports, replies, ordered inputs, quotations, evidence bases and session bindings |

The [reader API](src/v3/reconstruction.ts) also accepts a complete exported prefix
through `reconstruct(rows)`. Replay validates the rows and discards the temporary
writer state. A local export can establish consistency but cannot prove its origin.
For host-controlled access, pass a fixed array of allowed exchange IDs as the second
argument to `reconstruct` or `openInvestigation`. Only grant an exchange when its
prompt, inputs, stored quotations and diagnostic evidence may all be shared. An
inaccessible target remains inaccessible even if the citing exchange quotes it.

An unresolved citation stays unresolved at publication when a later reply appears.
The reader compares bytes, without inferring an author's reasons or direction of
influence. Inspect the challenge and both replies to evaluate a revision. A matching
receiver binding alone cannot establish native continuity. A scoped store and
provider-specific evidence are required. AGY uses native step coordinates and
keeps `turn_id` null. Unverified observations grant no resume right.

Run the `reconstruction` and `reconstruction-providers` bounded suites separately.
The opt-in `live-agy` and `live-codex` suites each spend one echo turn and check
read-back of the public v2 evidence in a synthetic v3 envelope. Neither creates
a persistent v3 agent session.

## Install

From the para-agent directory, run the following with PowerShell 7 and `tar` available.

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File ./brewery/restore.ps1
```

The default restore verifies pinned Node, installs the locked packages with its bundled npm,
and restores Nu with its plugins. On Windows x64 and ARM64 it also installs the verified
[psmux release](brewery/mux/pin.json) as `deps/bin/mux/tmux.exe`. On Unix, install tmux separately.
The [Nu pin](brewery/nu/pin.json) for console panes and `scrutinize` is independent of the Nushell MCP.

To use an existing installation, set `PARA_MUX_BIN` or `PARA_NU_BIN` to the absolute executable
path for both restore and launch. Each override skips that download. For individual repairs,
see the [brewery recipes](brewery/README.md#recipes).

The restore, MCP launcher, quarantine CLI, Nu console reader, and test runner share two independent settings. `PARA_NODE_RUNTIME` selects the executable. `PARA_NODE_MODULES` selects where para-agent resolves packages.

| Mode | Runtime selection |
|---|---|
| `local` (default) | Uses the exact release pinned in [runtime.json](brewery/node/runtime.json) under `deps/bin/node/`. Restore downloads it on first use and verifies the archive against its pinned SHA-256. |
| `system` | Uses the executable named by `NODE`, then `npm_node_execpath`, then the first `node` on `PATH`. An invalid explicit selection fails. Requires Node 24 or newer with native TypeScript enabled. |

The Nu commands `transcript open` and `transcript excerpt` use the same version pin and
engine requirement through [the console resolver](brewery/node/runtime.nu). Local mode
works with an empty PATH and ignores both system executable variables. To use an
external binary, set `PARA_NODE_RUNTIME=system` and an absolute `NODE` path in the console.
Module selection and `NODE_PATH` pass through independently. MCP projections operate
on the server's open snapshot and do not start the console reader.

To use an existing install, set these variables in the environment that runs restore and launches your MCP client. For an install directory, put the directory containing the executable first on `PATH`. For an exact executable, set `NODE` to its absolute file path. npm also supplies `NODE` to its package scripts. `NODE_PATH` controls module lookup. [npm run](https://docs.npmjs.com/cli/v11/commands/npm-run/) · [Node module search](https://nodejs.org/api/modules.html#loading-from-the-global-folders)

```powershell
$env:PARA_NODE_RUNTIME = 'system'
$env:NODE = (Get-Command node -CommandType Application | Select-Object -First 1).Source
pwsh -NoProfile -ExecutionPolicy Bypass -File ./brewery/node/restore-node.ps1
```

| `PARA_NODE_MODULES` | Package lookup and restore behavior |
|---|---|
| `local` (default) | Restore runs `npm ci` from the lockfile into `deps/node_modules`. Para-agent requires its direct dependencies to resolve inside that graph. |
| `system` | Node searches the source directory's ancestor `node_modules` folders, then the directories on `NODE_PATH` in order. Restore checks the runtime imports and leaves package installation to the owner of those directories. |

For example, to use an existing shared graph, set these in the environment of the MCP client and any restore or test process. `NODE_PATH` takes directories **containing packages**. It accepts multiple entries separated by `;` on Windows or `:` on Unix.

```powershell
$env:PARA_NODE_MODULES = 'system'
$env:NODE_PATH = '/absolute/path/to/shared/node_modules'
```

The [brewery manifest](brewery/node/package.json) lists the runtime packages under `dependencies`. The bounded typecheck also needs `typescript` and `@types/node` from the selected search path. The checked-in `tsconfig.json` supplies the local editor default. The bounded runner checks declaration paths against the selected package entries. In system mode it uses a temporary compiler configuration for those entries, including packages selected through `NODE_PATH`.

The repository MCP registration uses the launcher directly. For a separate client, replace the example paths below with absolute paths on that host. A GUI client can set the runtime variables in the registration's `env` block.

```json
{
  "mcpServers": {
    "para-agent": {
      "command": "pwsh",
      "args": ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "/absolute/path/to/para-agent/scripts/para-agent.ps1"],
      "env": {
        "PARA_MUX_NAMESPACE": "para",
        "PSMUX_CONFIG_FILE": "/absolute/path/to/para-agent/config/mux/mux.conf",
        "PSMUX_NO_WARM": "1"
      }
    }
  }
}
```

| Variable | Default | Purpose |
|---|---|---|
| `PARA_MUX_BIN` | Package `deps/bin/mux/`, then workspace locations, `PSMUX_HOME`, `$PORTABLE_ROOT/psmux` and PATH | Multiplexer executable override |
| `PARA_MUX_NAMESPACE` | `para` | `-L` namespace, isolating agent sessions from your own |
| `PARA_SESSION_PREFIX` | `agent-` | Prefix applied to every session name |
| `PARA_DELTA_WINDOW` | `1000` | Scrollback depth used for delta reads |

The `-L` namespace matters: agent sessions live in their own server namespace, so `list` never sees your interactive sessions and `kill` cannot reach them.

### Delegate to AGY

Set `PARA_CLIENT_HOST_BINDINGS_DIR` in the MCP server environment to a directory containing your host's `agy.json`. On Windows, use the executable path returned by `(Get-Command agy.exe).Source` and an absolute workspace root in the following binding. The declared user-profile and app-data variables let AGY use its existing sign-in.

```json
{
  "schema_version": 1,
  "id": "agy-local",
  "revision": "agy-host-local-v1",
  "platform": "win32",
  "integration_id": "agy",
  "integration_revision": "agy-int-v1",
  "executable": { "path": "C:/tools/agy/agy.exe" },
  "workspaces": [{ "id": "default", "root": "D:/projects/example" }],
  "policy": {
    "ceiling": { "access": "read", "web": false, "tools": [], "sandbox": "read-only" },
    "defaults": { "access": "read", "web": false, "tools": [], "sandbox": "read-only" }
  },
  "environment": {
    "sources": {},
    "entries": [
      { "name": "SYSTEMROOT", "kind": "inherit" },
      { "name": "USERPROFILE", "kind": "inherit" },
      { "name": "APPDATA", "kind": "inherit" },
      { "name": "LOCALAPPDATA", "kind": "inherit" },
      { "name": "TEMP", "kind": "inherit" },
      { "name": "TMP", "kind": "inherit" }
    ]
  }
}
```

Call `delegate` with `{"application":"agy","handle":"review","prompt":"Reply with exactly OK."}`. AGY reads the prompt from stdin and runs with strict tool permissions. Pass the returned `receipt.exchange_id` as `xid` to `scrutinize` with the same handle to retrieve the committed turn.

## Tools

| Tool | Purpose |
|---|---|
| `list` | Enumerate sessions and panes, with handles |
| `status` | Live state for one pane — command, cwd, PID, size, scrollback depth, dead flag |
| `spawn` | Create a persistent detached session; returns a handle |
| `send` | Deliver input — a line, raw text, or named keys |
| `read` | Capture pane content, optionally only what is new since the last read |
| `wait` | Block until the pane matches a regex, or until it stops changing |
| `run` | Run a command in a shell pane; returns a receipt, output captured to the journal |
| `exec` | Headless one-shot in a throwaway pane, destroyed afterwards |
| `log` | What has run in this session — summaries, or raw records from a cursor |
| `body` | Fetch one turn's output, sliced or grepped |
| `find` | Search across every turn's output, returning lines |
| `cancel` | Stop what a pane is running — cooperative, interrupt, terminate, or kill |
| `kill` | Destroy a session or a single pane |
| `quarantine_status` | Read process-gate state and durable recovery notices for one exact application/handle lane; never mutates or creates a transcript |
| `delegate` | Execute one exact prompt as a serialized, evidence-backed mediated turn; returns receiver reply plus bounded receipt |
| `scrutinize` | Query exchange summaries, typed record projections, or an exact zero-based step without mutating the ledger |
| `assignment_prepare` | Get a workspace and operation reference before sending work, when [assignments are enabled](#public-assignment-tools) |
| `assignment_submit` | Send or retry a review, independent peer packet, challenge or answer |
| `assignment_status` | Recover a receipt or wait for publication with the saved attempt |
| `assignment_cancel` | Ask the executing MCP process to stop a saved attempt, then check its status |
| `assignment_read` | Page through a verified v3 snapshot or compare published exchanges |
| `assignment_export` | Save the workspace or one assignment as a [Markdown transcript](#markdown-transcripts) |
| `skills` | List or fetch bundled agent guidance and its topic resources |

A handle is a fully-qualified tmux target: `agent-foo:0.0` (`session:window.pane`).

Public `delegate` idempotency remains unsupported. A caller must not retry as though para-agent can suppress duplicate native execution.

## Context economy and scrutiny

The supervising agent's context is the scarce resource, so the read path is built around three rules: default to summaries, defer bodies, and never omit silently.

`run` returns a **receipt** — exit code, byte and line counts, timings — not the output. Anything under 2KB is inlined anyway; anything larger is journalled and the receipt names the call that fetches it. Measured: a `log` summary covering five turns, one of which produced a 25,905-byte body, is **1,218 bytes**. A `find` across every turn returned five hits in **483 bytes**.

Every read carries a receipt stating what was scanned, returned and withheld, and each withheld entry names a concrete retrieval call. `complete: true` is the single thing a consumer must check. Deferred bodies are reported separately and do **not** flip it — see [the contract](contract/CONSOLE-CONTRACT.md#receipts) for why.

Reach for `find` before `body`: searching every turn at once costs hundreds of tokens, fetching a few bodies to read them yourself costs tens of thousands.

`delegate` applies the same economy to mediated dialogue without discarding provenance. A completed call returns the exact receiver-authoritative reply plus a bounded receipt containing digests, observed application/model/native identities when available, durable delivery stages, trace receipt, record count, and a separate return-only egress digest/time. Full normalized records and raw-trace coverage stay durable for typed `scrutinize` calls. Failed, interrupted, and timed-out calls expose a durable receipt as an MCP error and never fabricate a reply.

## The two console execution models

Which one applies depends on what is running in the pane, and getting it wrong is the most common way to misuse this server.

**Line-oriented — a shell prompt.** Use `run`. The command is written to a per-turn wrapper script which the pane dot-sources; the wrapper tees output to a file and drops a `.done` sentinel carrying the exit code, duration and cwd. **The output never passes through the terminal**, so it is byte-exact: no wrapping, no width truncation, no lost trailing whitespace, no scrollback ceiling, no size limit.

Two details are load-bearing. The command is base64-encoded inside the wrapper — not for escaping, since `send-keys -l` is byte-exact, but for isolation: an encoded payload cannot contain a brace that closes the wrapper's own `try`/`finally` early. And the wrapper *dot-sources* rather than invoking with `&`, so the command runs in the pane's own scope and `$x = 1` or `cd` survive to the next turn.

**Full-screen — a TUI, a REPL, an interactive agent.** `run` does not apply; there is no prompt to return to and no exit code. Use `send` to deliver keystrokes and `wait` to decide when the program has responded:

- `wait until: pattern` when you know what the program prints when it is ready. Precise — prefer it.
- `wait until: stable` when you do not. This is a **heuristic**: an agent thinking silently is indistinguishable from one that has finished, and an animated spinner never settles at all.

## Cancellation

Stopping things separates into two independent questions, and conflating them is how supervisors accidentally kill work they meant to keep.

**Stopping the observation.** Cancel the MCP request. `run`, `wait` and their poll loops honour the request's `AbortSignal`, return promptly, and **never touch the pane** — whatever was running still is. Use this whenever the supervisor simply stops caring about the answer. Verified: after cancelling a `run` mid-flight, the pane's `ping` was still running.

**Stopping the work.** Use `cancel`, which is an escalation ladder:

| Level | Effect | Survives |
|---|---|---|
| `interrupt` | C-c to the pane | Shell survives; siblings and other sessions untouched |
| `terminate` | Kill a named descendant by PID | Shell survives with the same PID, pane stays usable |
| `kill` | Destroy the pane | Nothing |

Propagation is narrower than the ConPTY documentation implies. Measured: C-c sent to one pane stopped its foreground program while a sibling pane's process kept running, and a second session was entirely unaffected. Each pane gets its own ConPTY, so the "reaches every process sharing the console" caveat is scoped to a single pane. The only real imprecision is that C-c hits the pane's shell as well as the program — which is why `terminate` exists, for when you need to end one child and keep the shell.

## Quarantine inspection and recovery

`quarantine_status` is the ordinary MCP surface. It reads the current process gate and the exact lane's durable recovery notices, but it cannot create a transcript, obtain a writer lease, or clear anything. Use it before deciding whether an operational recovery is needed.

Mutation is deliberately outside MCP. The `para-agent-quarantine` CLI has read-only `status` and offline `reconcile` commands. Reconciliation is disabled unless `PARA_AGENT_ENABLE_QUARANTINE_ADMIN=1`, preflights the transcript read-only, then requires the normal writer to be stopped so it can obtain the exclusive durable lease. The operator must supply the exact conversation, exchange, reason, observation time, evidence reference, and one admitted basis: `terminal_commit_verified` for the exact repaired missing-marker quarantine, or `operator_attested_native_stop` for an exact unconfirmed-stop notice. There is no force path; stale or conflicting tuples fail closed, and an identical successful retry returns the same durable receipt. Restart the normal server after reconciliation so its process gate is rebuilt from the reconciled ledger.

```powershell
para-agent-quarantine status --workspace-root '<root>' --application claude --handle agent-review:0.0

$env:PARA_AGENT_ENABLE_QUARANTINE_ADMIN = "1"
para-agent-quarantine reconcile --workspace-root '<root>' --application claude --handle agent-review:0.0 --exchange-id '<xid>' --reason '<exact-reason>' --observed-at '<iso-time>' --basis terminal_commit_verified --evidence-ref '<audit-ref>'
```

## Verified behavior

Against psmux 3.3.7 on Windows 11, via the MCP wire protocol (21/21) and against the internals directly (30/32; the two failures are the trailing-whitespace and sliding-window limitations documented below, both since accounted for):

- Sessions and their live shell state survive across separate processes — a variable set in one tool call reads back in the next.
- Working directory persists; `cd` in one `run` affects the next.
- Native exit codes are captured (`cmd /c exit 3` → `exitCode: 3`).
- 300 lines of output recovered intact from scrollback, first and last row correct.
- Hostile payloads round-trip exactly: embedded quotes, shell metacharacters, backslashes, braces, marker lookalikes (`PARA-lookalike ec=99`), and non-ASCII.
- A command crafted to break the frame (`Write-Output 'a' } catch { } finally { ...`) fails cleanly inside the wrapper and leaves the pane usable.
- Timeouts return promptly and report that the command is still running.
- `exec` leaves no session behind.
- Completion detection overhead is roughly 0.5–0.9s on top of the command's own runtime.

The bounded suite in [tests](tests) covers versioned native event captures, exact UTF-8 stdin delivery, MCP delegation and scrutiny, raw traces, transcript recovery, quarantine, and the console.

The opt-in Windows AGY pilot runs an authenticated echo turn through the registered MCP tools. AGY 1.5.24 emitted a conversation ID, partial text deltas, and a successful terminal `result.response`. The adapter preserves the terminal text including its trailing newline. Run the pilot from this directory with `pwsh -NoProfile -File ./tests/run.ps1 -Live -Suite live-agy`.

Run the Windows substrate check with `pwsh -NoProfile -File ./tests/run.ps1 -Live -Suite live-windows`.
It uses the public launcher to start an isolated psmux pane and verify the pinned Nu executable.

Run the Claude or Codex pilot by selecting `-Live -Suite live-claude` or
`-Live -Suite live-codex`. Each client pilot verifies the public reply and follows the
receipt through a metadata listing, bounded excerpt and full final record. The Codex pilot
creates a temporary Git workspace. Running any of the three client pilots requires a signed-in
CLI and can consume account quota. The bounded Codex coverage uses a native-event fixture.

A failed Codex turn reports the CLI version observed by the delegate. The receipt distinguishes
authentication rejection, model rejection for the current session, and an explicit upgrade
requirement when the CLI supplies that evidence. A model rejection can also accompany an
incomplete sign-in or an older CLI with an incompatible model cache. Check the reported
version, finish interactive sign-in and repeat the pilot with the same model. A successful
registered turn verifies that those credentials work for that model.

## Limitations

These are properties of the platform, not bugs in this server. Several were established by direct measurement.

**`wait-for` does not block.** tmux's `wait-for <channel>` blocks until signalled, which would make command completion an event. psmux 3.3.7 returns immediately — measured at 84ms and 97ms against a signal deliberately sent at 1500ms, with and without a prior `-L` lock. Completion is therefore detected by polling, which is where the 0.5–0.9s overhead comes from. If a later psmux implements blocking waits, `runFramed` can switch back without any change to the tool surface.

**`set-buffer` strips quote characters.** `say "hi" and 'bye'` arrives as `say hi and bye`, and `paste-buffer` delivered only the first line of multi-line content. Bracketed paste is therefore unavailable, and `send` types multi-line input line by line instead. **Consequence: a newline always submits.** There is no way to enter a literal newline into a pane without executing the line before it. `send-keys -l`, which everything here is built on, is byte-exact.

**Trailing whitespace is unrecoverable — from `read`, not from `run`.** Pane rows are space-padded to the pane width, so anything captured *from the pane* comes back trimmed and hard-wrapped. This is why `run` bypasses the pane entirely. It applies to `read` and `wait`, which are the tools for panes that have no shell to journal.

**`capture-pane` cannot see the alternate screen.** ConPTY consumes the SMCUP/RMCUP switches before psmux sees them, so `alternate_on` is always false and capture always reflects the primary buffer. Reading a full-screen TUI may return the wrong buffer entirely, and there is no reliable way to detect that this has happened. After a TUI exits, allow 4–6 seconds for the screen to settle before trusting a capture.

**`C-c` reaches a pane's shell, not just its foreground program.** `GenerateConsoleCtrlEvent` goes to every process sharing a console. Measurement shows that console is per-pane, not global — a sibling pane and other sessions are unaffected — so the blast radius is one pane. Within that pane it is still imprecise, hitting the shell alongside the program. Use `cancel level: terminate` when you need to end one child and keep the shell, or the application's own quit key when it has one.

**Delta reads anchor on content, not position.** `capture-pane -S -N` is relative to the pane's current bottom, so the window slides as output arrives. `read delta:true` finds the previous read's tail inside the new capture and returns what follows. A TUI that redraws in place has no stable anchor and is reported as `rewritten` — accurate, since on a redraw nothing is genuinely new.

**One server per session.** psmux runs a separate server process per session, unlike tmux's single multi-session server. Cross-session operations still work, but a control-mode client sees exactly one session.

## Interactive capture (optional)

`run` journals what para-agent dispatches. To also journal what a human — or an agent driving a REPL through `send` — types straight into a pane, load the capture module in that pane:

```powershell
Import-Module <repo>\mcp\para-agent\capture\ParaConsole.psm1 -Force
Initialize-ParaConsole -StreamDir <journalRoot>\streams\<session>
```

It hooks `prompt` for command metadata and uses `Start-Transcript` sliced by byte offset for output. The transcript matters: an `Out-Default` proxy is the obvious choice and the wrong one, because `Write-Host` writes to the host rather than the pipeline and a proxy silently misses it. Verified — `Write-Host` output is captured.

Records go to `inbox.jsonl`, not to the journal directly. The journal is single-writer by design (para-agent assigns `seq`, which is what makes gap-free integer cursors possible), so the shell hands over unsequenced envelopes and `log`/`body`/`find` drain them on read. Turns dispatched by `run` are recognised and skipped, so nothing is double-counted.

## Latency

Measured, and worth recording because the intuitive culprit was wrong. A trivial command took 473ms end to end while the shell reported executing it in **5ms**. The cost was not execution, not psmux, and not polling — it was the ~450-character wrapper being *typed* into the pane, because PSReadLine re-renders and re-highlights the entire input line on every keystroke, so latency scaled with wrapper length.

Three fixes, in order of payoff:

| Change | Saved |
|---|---|
| Wrapper moved to a file; pane types a ~60-char dot-source line | ~290ms |
| `send-keys` + `Enter` chained into one psmux invocation (each spawn costs ~65ms) | ~62ms |
| cwd cached per pane and refreshed from each sentinel, instead of querying before every dispatch | ~101ms |

473ms → **165ms median**, and detection is `existsSync` plus an `fs.watch` accelerator rather than a psmux round trip. A related bug the benchmark exposed: the wait loop had been calling `pane_dead` on every poll — a ~58ms round trip every 25ms — so pane-death is now checked on a 2s cadence instead.

## Security

This server executes arbitrary commands with the privileges of the user running the MCP client. It is a remote-code-execution surface by design — that is the feature.

The `-L` namespace confines it to its own sessions, and per-tool permissions are narrower than the shell equivalent: allowlisting `mcp__para-agent__read` grants only reading, whereas a `Bash(psmux:*)` rule would grant every psmux subcommand including `send-keys` into any pane. Prefer allowlisting individual tools over the whole server.

Content read from a pane is untrusted input. A program running in a supervised pane can print text designed to look like instructions to whatever agent reads it.

## Not yet implemented

**Server-initiated messages.** Everything here is request/response: the supervisor asks, para-agent answers. The server never speaks first, so it cannot announce "the agent you spawned just finished" — the supervisor has to come back and `wait` or `read`. MCP does allow a server to emit progress and log notifications during a long call, and those would let `wait` stream intermediate output instead of returning one lump at the end. Neither is wired up yet. Note the protocol ceiling: a server can *notify*, but it cannot *call* the client, so genuine push-driven supervision needs the supervisor to be sitting in a wait.

**Control-mode transport.** psmux implements tmux control mode (`-CC`) with `%begin`/`%end` framing and `%output` notifications, plus a `dump-state` command returning full session state as JSON including screen contents. That is a genuinely better substrate than polling `capture-pane`: streaming output instead of snapshots, and structured state instead of scraped text. It needs a long-lived client process per session and careful lifecycle handling, so it is deferred. `Mux.spawnRaw` exists as the seam for it.
