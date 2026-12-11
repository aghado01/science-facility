use transcript.nu *

# A closed entry point. Neither ledger fields nor MCP arguments are Nu source.
def main [] {
    let request = $in | from json --strict
    let result = match $request.view {
        exchanges => { $request.rows | transcript exchanges }
        summary => { $request.rows | transcript summary }
        failures => { $request.rows | transcript failures }
        tools => { $request.rows | transcript tools }
        thinking => { $request.rows | transcript thinking }
        step => { $request.rows | transcript step $request.step | each {|row| $row.step } }
        _ => { error make {msg: "Unknown transcript view"} }
    }
    # Resolve names and original steps over the entire exchange before paging
    # the matches. Only the requested metadata window crosses back to Node.
    let total = $result | length
    let rows = if $request.page? == null {
        $result
    } else {
        $result | skip $request.page.from | first $request.page.limit
    }
    {total: $total, rows: $rows} | to json --raw
}
