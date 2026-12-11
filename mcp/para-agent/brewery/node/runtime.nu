# Console counterpart of Resolve-ParaNode in runtime.ps1. Read the same pins
# at invocation time without starting a PowerShell process for each query.
const pin_path = path self runtime.json
const manifest = path self ../../package.json
const shelf = path self ../../deps/bin/node

def system-node [] {
    let explicit = $env.NODE? | default --empty $env.npm_node_execpath?
    if ($explicit | is-empty) {
        let found = which --all node | where type == external | get --optional 0.path
        if $found == null { error make {msg: "System Node not found on PATH."} }
        return $found
    }
    let absolute = if $nu.os-info.name == windows {
        $explicit =~ '^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)'
    } else { $explicit | str starts-with "/" }
    if not $absolute or not ($explicit | path exists) {
        error make {msg: "The selected system Node must be an absolute executable path."}
    }
    $explicit
}

export def resolve-para-node [] {
    let mode = $env.PARA_NODE_RUNTIME? | default --empty "local" | str lowercase
    let pin = if $mode == local { open $pin_path }
    let node = match $mode {
        local => {
            let os = match $nu.os-info.name { windows => "win", macos => "darwin", _ => $nu.os-info.name }
            let arch = match $nu.os-info.arch { x86_64 => "x64", aarch64 => "arm64", _ => $nu.os-info.arch }
            let target = $"($os)-($arch)"
            if $target not-in $pin.sha256 { error make {msg: $"No local Node distribution for ($target)."} }
            let binary = if $os == win { "node.exe" } else { "bin/node" }
            let candidate = $shelf | path join $"node-v($pin.version)-($target)" $binary
            if not ($candidate | path exists) {
                error make {msg: "Local Node is missing. Run brewery/node/restore-node.ps1 or select PARA_NODE_RUNTIME=system."}
            }
            $candidate
        }
        system => { system-node }
        _ => { error make {msg: "PARA_NODE_RUNTIME must be 'local' or 'system'."} }
    }
    let probe = ^$node --version | complete
    let observed = $probe.stdout | str trim
    if $probe.exit_code != 0 or $observed !~ '^v\d+\.\d+\.\d+$' {
        error make {msg: "Cannot identify the Node runtime."}
    }
    if $mode == local {
        if $observed != $"v($pin.version)" { error make {msg: $"Expected local Node ($pin.version), found ($observed)."} }
    } else {
        let minimum = open $manifest | get engines.node | str replace ">=" "v"
        if ([$observed $minimum] | sort --natural | first) != $minimum {
            error make {msg: $"System Node ($observed) is too old. Para-agent requires ($minimum) or newer."}
        }
    }
    $node
}
