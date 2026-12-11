use ../brewery/node/runtime.nu resolve-para-node
const reader = path self read-transcript.ts

# Only these console commands open a snapshot. Built-in MCP views already have one.
def read-host [request: record] {
    let node = resolve-para-node
    let result = $request | to json --raw | ^$node $reader | complete
    if $result.exit_code != 0 { error make {msg: ($result.stderr | str trim)} }
    $result.stdout | from json --strict
}

# Read a UTF-8 payload window from the same immutable exchange at an original step.
export def "transcript excerpt" [
    handle: string, xid: string, step: int, --workspace: path
    --bytes: int = 512, --offset: int = 0
] {
    read-host {
        handle: $handle, xid: $xid, workspace: $workspace
        step: $step, maxBytes: $bytes, offset: $offset
    }
}

# Index the snapshot before any console pipeline can reorder or remove records.
export def "transcript steps" [] {
    enumerate | each {|row|
        if "step" in $row.item { $row.item } else { $row.item | insert step $row.index }
    }
}

# Load just the record metadata for one receipt. No payloads or native histories.
export def "transcript open" [handle: string, xid: string, --workspace: path] {
    read-host {handle: $handle, xid: $xid, workspace: $workspace} | transcript steps
}

export def "transcript tools" [] {
    let tools = $in | transcript steps | where _type in [tool_call tool_result]
    let calls = $tools | where _type == tool_call | group-by tool_use_id
    $tools | each {|row|
        if $row._type == tool_call { return $row }
        let matches = $calls | get --optional $row.tool_use_id | default []
        # A missing or ambiguous correlation must not attribute a failure to a tool.
        let name = if ($matches | length) == 1 { $matches.0.tool_name }
        $row | upsert tool_name $name
    }
}

# Preserve the public filter: every non-completed tool record, including running calls.
export def "transcript failures" [] {
    transcript tools | where status != completed
}

export def "transcript thinking" [] {
    transcript steps | where _type == thinking
}

export def "transcript step" [step: int] {
    transcript steps | where step == $step
}

export def "transcript summary" [] {
    transcript steps | each {|row|
        let name = $row.tool_name? | default $row.phase?
        let summary = {
            step: $row.step
            type: $row._type
            observed_at: $row.observed_at
            source: $row.source
        }
        if $name == null { $summary } else { $summary | insert name $name }
    }
}

export def "transcript exchanges" [] {
    each {|row|
        let summary = {
            exchange_id: $row.exchange_id
            exchange_index: $row.exchange_index
            exchange_start: $row.exchange_start
            exchange_end: $row.exchange_end
            duration_ms: ($row.end_ms - $row.start_ms)
            status: $row.status
            records: ($row.types | length)
            tool_calls: ($row.types | where {|kind| $kind == "tool_call" } | length)
            thinking: ($row.types | where {|kind| $kind == "thinking" } | length)
            trace_complete: $row.trace_complete
            omissions: $row.omissions
        }
        $summary | merge ($row | select --optional application_id model_id | compact -e)
    }
}
