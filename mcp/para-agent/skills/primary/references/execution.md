# Execution Paths

## Recoverable packet reviews

When the host advertises `assignment_prepare`, call it with operation `submit`.
Keep the returned `attempt` unchanged. Call `assignment_submit` with that object,
a `question` and an `evidence` string. This sends the packet to a tool-free Claude
reviewer. Check `assignment_status` with the same attempt and optional `wait_ms`
up to 30000. An unavailable receipt leaves acceptance unknown. Use the same attempt
and identical input for retries. A new key may launch new work.

To challenge a passage, prepare a fresh `continue` attempt and add `challenge`
with the prior `exchange_id`, whole reply `sha256`, and UTF-8 byte offsets `start`
inclusive and `end` exclusive. This reconstructs the selected evidence in a new
native session. It preserves the assignment and cites the exact passage.

## Mediated turn: `delegate`

Use `delegate` when the reply and provenance must come from a verified native structured stream.

```json
{
  "handle": "review-seat",
  "application": "claude",
  "prompt": "Review the boundary and return the two highest-risk findings.",
  "timeoutMs": 120000
}
```

Call this object with `delegate`. The prompt is one exact UTF-8 string; controls are separate. A successful result requires a correlated receiver-native terminal event and durable terminal commit. Failed, interrupted, and timed-out exchanges return an MCP error with a receipt and no fabricated reply.

## Captured shell turn: `run`

Use `run` only against a shell pane. Output bypasses terminal capture and is recorded in the Console Journal.

```json
{
  "handle": "<returned-handle>",
  "command": "cargo test -- --nocapture",
  "shell": "nu",
  "timeoutMs": 60000
}
```

The receipt reports `code`, `ok`, `outcome`, `duration_ms`, output size, hash, completeness, and a retrieval call when the body is deferred. A timeout abandons observation; it does not stop the command.

## Interactive console: `send`, `wait`, `read`

Use these for a pane spawned with `command`, where there is no shell prompt or native mediation adapter.

```json
{
  "handle": "<returned-handle>",
  "mode": "line",
  "input": "2 + 2"
}
```

```json
{
  "handle": "<returned-handle>",
  "until": "pattern",
  "pattern": "4",
  "timeoutMs": 10000
}
```

```json
{
  "handle": "<returned-handle>",
  "delta": true,
  "scrollback": 1000
}
```

Call the objects with `send`, `wait`, and `read` respectively. Prefer `wait` with `until: "pattern"`; its response already contains the matching screen. Use a later `read` only to follow subsequent output. `until: "stable"` is explicitly heuristic. Multi-line `send` input is linewise console typing, so it is not a valid transport for a mediated prompt.
