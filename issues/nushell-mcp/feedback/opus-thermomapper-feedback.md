On the nu integration:

The MCP never loaded here. There were no mcp__nushell__* tools, because its launch entry is in science-facility/.mcp.json, not this project’s. Adding an entry for this project, or a user-level one, would fix it.
The workaround was nu --config …/nushell-mcp/config.nu -c. The rg wrapper’s structured results fit code search well.
The friction was quoting. Nushell’s double-quoted strings treat \( as an escape, so regexes needed raw strings, and getting those through bash took a quoted heredoc. A persistent MCP session would remove the bash layer entirely.
open parses .md files into a table in nu 0.114, so reading lines needs --raw. That’s worth a gotchas entry.
Edits stayed in Python. Multi-line edits that must preserve CRLF line endings and match exactly once were easier there. **A small nu command for that would cover the repo’s doc-editing habit**.