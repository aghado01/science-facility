# Progressive Disclosure & Scrutiny

Choose the evidence store for the operation that produced the record.

- The v2 mediated transcript contains accepted `delegate` exchanges projected from correlated native events.
- For v3 reviews, use `assignment_read` with `query` set to `{"op":"list"}`. Read a contribution with `op` set to `read`, its `exchange_id` and a `selector` of `prompt`, `reply` or a step number. Pass `next_cursor` as `cursor` beside the unchanged query to continue the same snapshot. Stop at null. Use `assignment_status` for the current receipt.
- A short `wait_ms` limits one status poll. Keep polling the same attempt while pending. Omit `deadline_ms` unless an execution limit is intended. For an intentional stop use `assignment_cancel` on the executing host, then verify the final receipt and `native_stop_confirmed`. A new attempt after a timeout may spend quota again.
- To save a speaker-labeled Markdown transcript, call `assignment_export` with an `assignment_id` for one assignment or `{}` for the entire published workspace. Give the user the returned path. The file includes full prompts and evidence.
- For each independent reviewer, prepare a `continue` attempt and submit it with `reviewer` and `peer_of` pointing to the same initial exchange. Use the advertised profiles from `claude`, `agy` and `codex`. The `codex-cli` receiver has its own history even when Codex Desktop submits the packet. Use `challenge` for an exact quote and `challenge.context_from` for the receiver's earlier report.
- For an authorized native follow-up use a `continue` attempt, `reviewer`, `question`, `evidence` and `resume_from` set to the latest exchange in that reviewer's session. Quotes are optional. Check the observed session relation after completion. An unverified reply does not establish continuity.
- The Console Journal contains `run` turns and optional interactive capture. It cannot establish mediated exchange boundaries.

## Mediated transcript: `scrutinize`

List the first page of exchange summaries:

```json
{
  "handle": "review-seat",
  "limit": 16
}
```

To see what failed, call `scrutinize` with `receipt.handle` and
`receipt.exchange_id` as `handle` and `xid`.

```json
{
  "handle": "review-seat",
  "xid": "xid-001",
  "filter": "failures"
}
```

Each failed call or result identifies its tool, status, payload byte count and
original `step`. Check the exchange `status`, `outcome_code`, `trace.complete` and
`trace.omission_codes` even when no failed tools are listed. Use `tools` to see
cancelled and unfinished calls too. Omit the filter to page through all steps.
All lists contain metadata only. `thinking` covers only material the native
client exposed.

For session and record listings, `count` is the number returned out of `total`.
`omitted_before` and `omitted_after` count matching rows outside this page.
To continue, repeat the same request with `cursor` set to the exact
`next_cursor` value. Stop at null. Start over without a cursor to see exchanges
appended during a scan. A stale cursor requires a fresh scan.

The default is 16 rows. You can request 1–64 with `limit`. A page may be shorter
to fit the 8192-byte serialized MCP result budget. Check `omitted_fields` on a
row for oversized labels or tool IDs. Its original step or exchange ID still
works for drill-down. Remove `cursor`, `limit` and `filter` when reading a step.

Use the matching row's `step`, which retains its original exchange position.
For example, read step 6 with the default 512-byte budget.

```json
{
  "handle": "review-seat",
  "xid": "xid-001",
  "step": 6
}
```

Set `maxBytes` (4–65536) for a different window. Check `omitted_before` and
`omitted_after`. Resume with `offset` set to `excerpt.next_offset` until null.
The limit counts UTF-8 payload bytes before JSON escaping. A window can be
shorter than requested to avoid splitting a character.

Only when you need the complete record, request an **unbounded** read of that
step. Omit `filter`, `offset` and `maxBytes`.

```json
{
  "handle": "review-seat",
  "xid": "xid-001",
  "step": 6,
  "full": true
}
```

### Compose a query in the Nushell console

Import the installed module by its literal path. See the
[runtime settings](../../../README.md#install) for Node selection.
Set `$workspace` to the server's workspace
root, and bind `$handle` and `$xid` from the receipt. Keep the metadata in a
console variable. Return only the final pipeline in each evaluation.

```nu
use ./mcp/para-agent/src/transcript.nu *
let failed = (transcript open $handle $xid --workspace $workspace
    | transcript failures)
$failed | group-by tool_name --to-table
    | each {|g| {tool: $g.tool_name, count: ($g.items | length)} } | sort-by tool
```

These are counts of failed records. Tool names on results come from
unique call IDs. Check for null names before attributing failures.

```nu
let matches = ($failed | where tool_name == find | select step)
$matches
```

Read one matching payload without returning the other tool results.

```nu
transcript excerpt $handle $xid $matches.0.step --workspace $workspace --bytes 512
```

Use `--offset` with the returned `next_offset` for another window. The console
and MCP both read the mediation ledger. Neither requires native app histories.

## Read-only quarantine status

Inspect one exact mediation lane without opening a writer or creating a transcript:

```json
{
  "application": "claude",
  "handle": "review-seat"
}
```

Call this object with `quarantine_status`. Treat `blocked: true` as authoritative for refusing another mediated turn until an operator completes the separate offline recovery procedure. This public tool only reads the process gate and matching durable notices; it cannot clear quarantine.

## Console Journal: `log`, `body`, `find`

Orient with summaries:

```json
{
  "handle": "<returned-handle>",
  "view": "summary"
}
```

Search before fetching bodies:

```json
{
  "handle": "<returned-handle>",
  "pattern": "FAILED",
  "context": 2
}
```

Fetch a bounded body slice only when needed:

```json
{
  "handle": "<returned-handle>",
  "turn": 4,
  "grep": "FAIL",
  "context": 2,
  "limitLines": 100
}
```

Call these objects with `log`, `find`, and `body` respectively. Read each receipt’s `complete`, `withheld`, and `deferredBodies` fields.
