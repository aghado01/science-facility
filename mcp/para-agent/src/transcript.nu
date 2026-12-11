# Views over validated mediation record metadata. Index before filtering.
export def "transcript steps" [] {
    enumerate | each {|row| $row.item | insert step $row.index }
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
