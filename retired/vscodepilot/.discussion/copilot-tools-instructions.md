Examples of the tools you register:

readJsonlWindow – “Read a window of entries from a JSONL log file.”​

canonicalJson – “Convert JSON to canonical form for deterministic hashing/comparison.”​

mergeJson – “Merge two JSON objects; right‑hand object wins on conflicts.”​

getPathHash / getContentHash – “Produce stable path/content hashes for addressing log or file entries.”​

deduplicateJsonlTool – “Deduplicate a JSONL file by key using a Bloom filter.”​

rgSearch – “Search the workspace using ripgrep and return precise locations of matches.”​
fdList – “List files in the workspace that match a pattern.”​

Then, in your Copilot behavior instructions for this workspace, add short directives such as: “When searching across files, call rgSearch or fdList; do not rely on built‑in search or terminal history.”​
