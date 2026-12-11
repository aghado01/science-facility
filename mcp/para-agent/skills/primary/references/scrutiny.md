# Progressive Disclosure & Scrutiny

There are two evidence stores. Do not merge them conceptually.

- The mediated transcript contains only accepted `delegate` exchanges projected from correlated native events.
- The Console Journal contains `run` turns and optional interactive capture. It cannot establish mediated exchange boundaries.

## Mediated transcript: `scrutinize`

List exchange summaries:

```json
{
  "handle": "review-seat"
}
```

Use `receipt.handle` and `receipt.exchange_id` as `handle` and `xid`. List record
steps without fetching tool bodies:

```json
{
  "handle": "review-seat",
  "xid": "xid-001",
  "filter": "summary"
}
```

Read a bounded excerpt at an original zero-based record step:

```json
{
  "handle": "review-seat",
  "xid": "xid-001",
  "step": 3,
  "maxBytes": 512
}
```

Call these objects with `scrutinize`. Resume with the same arguments and
`offset` set to `excerpt.next_offset` until null. The limit counts payload bytes
before JSON escaping. Check `omitted_before`, `omitted_after` and trace coverage.
An unknown session returns an empty result without creating files. A step defaults
to 512 bytes. For an unbounded read of one record, set `full` to true with `step`
and omit `offset` and `maxBytes`. The `tools`, `thinking` and `failures` filters
return full records with parallel `steps`. `thinking` covers only material exposed
by the native client.

### Compose a query in the Nushell console

Import the installed module by its literal path. The console uses Node 24+ on
PATH or the executable in `$env.NODE`. Set `$workspace` to the server's workspace
root, and bind `$handle` and `$xid` from the receipt. Keep the metadata in a
console variable. Return only the final pipeline in each evaluation.

```nu
use ./mcp/para-agent/src/transcript.nu *
let failed = (transcript open $handle $xid --workspace $workspace
    | transcript failures | where status == failed)
$failed | group-by tool_name --to-table
    | each {|g| {tool: $g.tool_name, count: ($g.items | length)} } | sort-by tool
```

These are counts of failed records. The unqualified failures filter includes
pending, running and cancelled records too. Tool names on results come from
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
