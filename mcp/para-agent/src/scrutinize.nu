use transcript.nu *

# A closed entry point. Neither ledger fields nor MCP arguments are Nu source.
def main [] {
    let request = $in | from json --strict
    let result = match $request.view {
        exchanges => { $request.rows | transcript exchanges }
        summary => { $request.rows | transcript summary }
        failures => { $request.rows | transcript failures | each {|row| $row.step } }
        tools => { $request.rows | transcript tools | each {|row| $row.step } }
        thinking => { $request.rows | transcript thinking | each {|row| $row.step } }
        all => { $request.rows | transcript steps | each {|row| $row.step } }
        step => { $request.rows | transcript step $request.step | each {|row| $row.step } }
        _ => { error make {msg: "Unknown transcript view"} }
    }
    $result | to json --raw
}
