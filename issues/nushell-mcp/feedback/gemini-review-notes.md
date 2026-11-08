An architectural review of [`nushell-mcp`](file:///d:/aghado01/science-facility/mcp/nushell-mcp) highlights several high-leverage opportunities to improve the package—specifically by cross-pollinating ideas from [`mdnav`](file:///d:/aghado01/science-facility/mcp/mdnav), formalizing structural navigation, and polishing session ergonomics.

---

### 1. Current State & Architectural Strengths

The core architecture in [`mcp/nushell-mcp`](file:///d:/aghado01/science-facility/mcp/nushell-mcp) is exceptionally disciplined:
- **Strict Layering**: [`config.nu`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/config.nu) acts as the single owner of layout and preloads. [`modules/core/`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/core) isolates dependency units ([`census.nu`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/core/census.nu), [`outcome.nu`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/core/outcome.nu), [`execution.nu`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/core/execution.nu), etc.) while [`dataspection`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/dataspection/mod.nu) acts as the public façade.
- **Payload Quarantine**: Large outputs are kept out of the context window and stored in `$env.JOBS` via [`jobs stash`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/jobs/mod.nu#L444-L480), exposing only skeletal receipts (`bytes`, `tag`, `retrieve`).
- **Universal Metrics & Closed Shapes**: `bytes` is consistently measured via [`shape`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/core/census.nu), and outcomes standardize on `ok: bool` with non-throwing failure data.
- **External Integration**: [`xq`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/xq/mod.nu) and [`rg`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/rg/mod.nu) turn messy CLI streams into structured tables, returning a `spine` when caps are exceeded.

---

### 2. Cross-Pollinating Ideas from `mdnav`

[`mdnav`](file:///d:/aghado01/science-facility/mcp/mdnav) operates on the principle: *"Presume about the reading process; presume nothing about the content."* Its core strengths are **structural partitioning**, **stable coordinate addresses**, **invariant tiling**, and **coverage/exposure tracking**. 

Here is how those concepts directly solve existing challenges in `nushell-mcp`:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        mdnav Concept Transfer                          │
├─────────────────────────┬──────────────────────────┬───────────────────┤
│ mdnav Primitive         │ Nushell-MCP Equivalent   │ Role in Console   │
├─────────────────────────┼──────────────────────────┼───────────────────┤
│ Basis (Headings/Breaks) │ `md outline` / `chunks`  │ Tile documents    │
│ Unit / Subtree Spans    │ Chunk Shards             │ Fan-out via `par` │
│ Line / Anchor Locator   │ `peek` (-C context)      │ Inspect `rg` hits │
│ `reads.jsonl` Ledger    │ Exposure Ledger          │ De-duplicate reads│
│ `profile` (Constructs)  │ Text Structural Census   │ Assess text mass  │
└─────────────────────────┴──────────────────────────┴───────────────────┘
```

#### A. Structured Markdown & Text Deconstruction (`md` / `dataspection`)
* **Current Gap**: Nushell parses JSON, YAML, TOML, CSV, and XML into native tables, but treats Markdown files as monolithic raw strings (`open file.md`). Slicing by regex or line numbers in Nu is brittle and loses hierarchical context.
* **Proposal**: Introduce an `md` module (or bridge to `mdnav` via a Nu command) exposing:
  - `md outline <file>`: Returns an outline table `[[level, heading, anchor, bytes, lines]]`.
  - `md read <file> --anchor <id>`: Materializes only the requested unit or subtree without loading the rest of the document into context.
  - **Tiling Invariant**: Following mdnav's rule, active units partition the document byte-for-byte with zero silent drops (`PREAMBLE` + units).

#### B. Roadmap Item 6: Chunk Shards as Parallelism Consumers (`par` + `md`)
* In [`issues/nushell-mcp/roadmap.md`](file:///d:/aghado01/science-facility/issues/nushell-mcp/roadmap.md#L116-L118), Step 6 states:
  > *"Query tools on the envelope — mdnav_v2 chunk shards, nu-skills search fan-out. First real parallelism consumers. Align the chunk shape with mdnav_v2's brief rather than inventing twice."*
* **Workflow**:
  ```nu
  # Partition a large doc (or set of docs) into anchored shards without full disclosure
  let shards = (md chunks "issues/long-design.md" --depth 2)

  # Parallel filter over structural shards
  let hits = ($shards | par {|s| 
      if ($s.text =~ "quarantine") { 
          { anchor: $s.anchor, title: $s.title, bytes: $s.bytes } 
      } 
  } | compact)

  # Fetch only the exact target unit
  md read "issues/long-design.md" --anchor $hits.0.anchor
  ```

#### C. Structural Context Peeking (`peek`)
* In [`notes/nushell-additional-tools.md`](file:///d:/aghado01/science-facility/issues/nushell-mcp/notes/nushell-additional-tools.md#L24), the `peek` idea addresses the gap between finding a hit with `rg` and reading its context:
  - Today: `open $file | lines | slice 118..126` loses line numbers and requires repetitive ceremony.
  - Proposed command: `peek <file> <line> -C 5` (or pipeline `$in | peek <line> -C 5`).
  - Output contract: A closed record:
    ```nu
    {
      file: "crates/engine.rs",
      target_line: 120,
      total_lines: 450,
      bytes: 284,
      lines: [
        [n, text, is_target];
        [118, "let cap = par cap", false],
        [119, "", false],
        [120, "if bytes > cap {", true],
        [121, "    jobs stash", false]
      ]
    }
    ```

#### D. The Exposure Ledger (Session Disclosure Plane)
* In [`issues/para-agent/discussions/Claude-878e6bc4-7fa8-4fbc-94d6-1d4e0c520f11.md`](file:///d:/aghado01/science-facility/issues/para-agent/discussions/Claude-878e6bc4-7fa8-4fbc-94d6-1d4e0c520f11.md#L485), the lack of an exposure plane was identified as a primary source of context decay.
* While `$history` stores everything and `$env.JOBS` quarantines payloads, the session does not track *what has already been disclosed to the LLM context*.
* Adapting mdnav's `reads.jsonl` into an internal session exposure ledger allows `read` or `fetch` to warn when an agent is about to re-read a 15 KB payload it already inspected 3 turns earlier.

---

### 3. Module & Ergonomic Improvements

#### 1. Instant Orientation: `console` Command
* **Problem**: When an agent connects to a persistent session, discovering its operational bounds requires running 4–5 commands (`par budget 1`, `jobs list`, `nu-skills list`, checking `$env.NU_PAR`, checking `$nu.current-exe`).
* **Solution**: A single `console` command that returns an orientation receipt:
  ```nu
  {
    engine: $nu.version,
    cores: $env.NU_PAR.cores,
    ceiling: $env.NU_PAR.ceiling,
    cap: (par cap),
    jobs: { running: (jobs running), total: ($env.JOBS | length) },
    history_depth: ($history | length),
    modules: (scope modules | get name),
    scratch_dir: "artifacts/nushell-mcp/"
  }
  ```

#### 2. Completing the Quarantine Lifecycle: `jobs spill` / `spill`
* **Problem**: Payloads quarantined in `$env.JOBS` can be fetched back into Nu memory, but exporting them to disk (for another tool or agent) currently requires writing custom boilerplate.
* **Solution**: Formalize [`jobs spill`](file:///d:/aghado01/science-facility/issues/nushell-mcp/notes/nushell-additional-tools.md#L28):
  - `jobs spill <tag> --to <path> [--as nuon|json|csv]`
  - Enforces [write conventions](file:///d:/aghado01/science-facility/issues/nushell-mcp/notes/write-conventions-v1.md) (ISO stamps, designated scratch directories, receipt returned).

#### 3. Search Drill-Down (`rg` spine to target file)
* **Problem**: When `rg` exceeds `par cap`, it returns `truncated: true`, a tag (e.g. `"rg:0"`), and a `spine` table `[[file, hits]]`.
* **Ergonomic Improvement**: Currently, drilling down requires:
  `jobs fetch "rg:0" | where file == "src/main.rs"`.
  Adding a direct retrieval parameter or helper, e.g., `rg --fetch "rg:0" --file "src/main.rs"`, reduces cognitive overhead and makes the quarantine loop frictionless.

#### 4. Agent Porcelain Overlays (`nu-git`)
* Per [`issues/nushell-mcp/discussion/agent-porcelain-overlay.md`](file:///d:/aghado01/science-facility/issues/nushell-mcp/discussion/agent-porcelain-overlay.md):
  - Agent porcelain compresses **disclosure**, not keystrokes.
  - Implement read-only `nu-git` commands:
    - `nu-git status`: returns branch, ahead/behind, staged/unstaged/untracked counts as a typed record.
    - `nu-git diff`: numstat summary first (files × adds/dels); hunk rows materialized and paged only on request.
    - `nu-git log`: closed-shape table with ISO timestamps and parsed authors.

#### 5. Module Tree Hygiene
* In [`modules/`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules), there are loose directories (`argx`, `crypto`, `data_extraction`, `duplicates`, `formats`, `with_externals`) imported from `nu_scripts` that are not preloaded in [`config.nu`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/config.nu) and lack tests or briefs.
* **Recommendation**:
  - Move unvetted `nu_scripts` imports into `dev/` or a segregated `vendor/` namespace.
  - Keep `modules/` strictly populated with audited, brief-backed modules so that [`nu-modules list`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/nu-modules/nu-modules.nu) remains an authoritative catalog of verified agent tools.

---

### Summary of Priority Actions

1. **Structural Text & Markdown (`mdnav` bridge / `peek`)**:
   Implement `peek` for context windows around line numbers, and outline/chunking primitives for markdown files.
2. **Roadmap Step 6 Alignment**:
   Design the chunk-shard specification so `par` can fan out over document partitions.
3. **Session Ergonomics**:
   Add `console` for 1-step agent orientation and `jobs spill` for exiting quarantined data to disk.
4. **Library Hygiene**:
   Clean up loose modules in `modules/` to preserve clear module boundaries.

[opus-thermomapper-feedback.md](file:///d:/aghado01/science-facility/issues/nushell-mcp/feedback/opus-thermomapper-feedback.md) is currently **empty (0 bytes on disk)**—it looks like the editor buffer may not have been saved or the text was not pasted yet. If you have the feedback in your editor buffer or clipboard, please save it or paste it in!

---

### Anticipated Friction Points for Numerical & Oracle Work

Looking at the latest work in [ThermoMapper](file:///d:/aghado01/ThermoMapper) (e.g. commits [`f7acf2a`](file:///d:/aghado01/ThermoMapper), [`d8f8842`](file:///d:/aghado01/ThermoMapper) on the BASS R oracle harness, moments, and `Rscript scripts/bass_stage1_checks.R`), several immediate friction points arise when doing heavy numerical and oracle work through [`nushell-mcp`](file:///d:/aghado01/science-facility/mcp/nushell-mcp):

#### 1. Interactive Stdin Traps (The `browser()` Hang)
* **The Problem**: In [`f7acf2a`](file:///d:/aghado01/ThermoMapper), Opus noted:
  > *"also: `bass_source` now makes R BASS's `browser()` a no-op, after one fired and read stdin under Rscript."*
* **In Nushell-MCP**: If an external process (`Rscript`, `python -i`, `dotnet test`, etc.) invokes an interactive debugger or pauses for stdin, [`process capture`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/core/capture.nu) / [`xq`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/xq/mod.nu) can hang indefinitely because stdin is not disconnected or closed by default.
* **Ergonomic Fix**: Ensure [`capture.nu`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/core/capture.nu) runs external processes with closed/null stdin unless a pipeline input was explicitly provided, and add an optional timeout flag to `xq` (e.g., `xq --timeout 60sec Rscript ...`).

#### 2. Auto-Promotion Timeouts vs. Heavy Simulation / Test Suites
* **The Problem**: Numerical verification suites take serious time:
  - `DimReduction` takes 18–30 minutes.
  - R MCMC / stepping-stone ladders / quadrature checks take minutes.
* **In Nushell-MCP**: By default, `nu --mcp` has `NU_MCP_PROMOTE_AFTER = 120sec`. When a command exceeds 2 minutes, it is auto-promoted into a background job (or errors requiring `job recv`), which can confuse agents expecting synchronous completion.
* **Ergonomic Fix**: 
  - Standardize execution recipes: advise agents to run long test sweeps explicitly via [`jobs spawn { ... }`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/jobs/mod.nu#L270) rather than hanging the REPL.
  - Or provide a convenience wrapper (e.g. `jobs run --long { ... }`) that bumps `$env.NU_MCP_PROMOTE_AFTER` for that scope.

#### 3. Concurrent Build & Lock Collisions
* **The Problem**: Opus noted in [`clumped-problems.md`](file:///d:/aghado01/ThermoMapper/issues/regression/clumped-problems.md#L39):
  > *"Starting both suites back to back in one background job (concurrent builds would collide)..."*
* **In Nushell-MCP**: [`par`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/par/mod.nu) and [`jobs`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/modules/jobs/mod.nu) make parallel execution effortless. However, when workers invoke CLI commands that acquire file locks (e.g. `dotnet build`, `renv::restore()`, git index locks), parallel fan-out fails catastrophically.
* **Ergonomic Fix**: Clear policy guidance in [jobs documentation](file:///d:/aghado01/science-facility/mcp/nushell-mcp/skills/nushell/references/jobs.md) differentiating data-plane fan-out (pure computation) from build/disk mutations.

#### 4. Numerical Array & Matrix Disclosure
* **The Problem**: Oracle scripts produce dense numerical tables, covariance matrices, and eigenvalue vectors.
* **In Nushell-MCP**: Text output is either dumped completely (if `< 20KB`) or stashed as raw text. For an agent evaluating numerical convergence, raw text dumps of 1,000 float rows burn context tokens without providing insight.
* **Ergonomic Fix**: A numerical `profile` or `summary` view (inspired by mdnav's construct profiling):
  - Reporting matrix dimensions, NaN/Inf counts, condition numbers, Frobenius norm, and min/max/quartiles instead of 500 lines of floating-point ASCII.

Viewed gotchas.md:1-17
Used MCP tool: nushell/evaluate
Used MCP tool: nushell/evaluate
Used MCP tool: nushell/evaluate
Viewed output.txt

This feedback from Opus in [ThermoMapper](file:///d:/aghado01/ThermoMapper) is invaluable real-world field data. It exposes the exact boundary where an agent doing heavy numerical work encounters friction.

Below is an analysis of each of the 5 points raised, how they connect to our earlier architectural review, and concrete improvements to resolve them.

---

### 1. Workspace vs. User-Level MCP Registration

> *"The MCP never loaded here. There were no `mcp__nushell__*` tools, because its launch entry is in science-facility/.mcp.json, not this project’s. Adding an entry for this project, or a user-level one, would fix it."*

#### Analysis
- Clients (Claude Code, Antigravity IDE, etc.) discover MCP servers from the root `.mcp.json` of the active workspace or from global user configurations (`~/.claude.json`, `~/.codex/config.toml`, Antigravity global configs).
- Because `nushell` was declared only in [`d:/aghado01/science-facility/.mcp.json`](file:///d:/aghado01/science-facility/.mcp.json), when Opus opened `ThermoMapper`, the MCP server was completely absent.

#### Actionable Solutions
1. **Per-Project Registration**: Add the `nushell` entry to [`ThermoMapper/.mcp.json`](file:///d:/aghado01/ThermoMapper) (and other active projects like `ambient-works`, `codex-scientiae`).
2. **User-Level Registration**: In Antigravity / Claude Code global settings, register `nushell` globally with an absolute path:
   ```json
   {
     "mcpServers": {
       "nushell": {
         "command": "d:/aghado01/science-facility/mcp/nushell-mcp/deps/nushell/nu.exe",
         "args": [
           "--mcp",
           "--config",
           "d:/aghado01/science-facility/mcp/nushell-mcp/config.nu"
         ],
         "env": {
           "NU_MCP_OUTPUT_LIMIT": "20kb",
           "NO_COLOR": "1",
           "NU_LOG_LEVEL": "warn"
         }
       }
     }
   }
   ```
   *(Because [`config.nu`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/config.nu) anchors everything via `path self`, it can be launched from any working directory on the machine without layout breakage).*

---

### 2. Quoting & Regex Friction: Why `\(` Breaks in Double Quotes

> *"The friction was quoting. Nushell’s double-quoted strings treat `\(` as an escape, so regexes needed raw strings, and getting those through bash took a quoted heredoc. A persistent MCP session would remove the bash layer entirely."*

#### Analysis
- **Nushell's String Semantics**:
  - In double quotes (`"..."`), Nushell interpolates `$` expressions (`$"Count: (ls | length)"`) and expects literal parentheses to be escaped with a backslash: `$"\(literal\)"`.
  - Conversely, regular expressions frequently contain literal parens or capture groups. If an agent writes `"foo\(bar\)"` or `"foo(bar)"`, Nushell either tries to evaluate `(bar)` as a command call or misinterprets the escape.
  - The correct Nushell idiom for regexes is raw strings: `r#'foo\(bar\)'#` or single quotes `'foo\(bar\)'`.
- **The Shell Wrapping Problem**:
  - When running `nu -c "..."` through Bash or PowerShell, you have **three nested quoting layers**:
    `Bash -> Nushell Parser -> Regex Engine`.
  - Escaping backslashes and quotes across those three layers is notoriously error-prone, which forced Opus to write quoted heredocs (`nu <<'EOF' ... EOF`).
- **The MCP Advantage**:
  - In a persistent MCP session (`evaluate` tool), the code is sent as a direct JSON string parameter in JSON-RPC. There is **no intermediate Bash or PowerShell shell layer**. Raw strings like `r#'pattern'#` evaluate cleanly on the first try.

---

### 3. Nu 0.114 Auto-Parsing `.md` into AST Tables vs. `--raw`

> *"`open` parses .md files into a table in nu 0.114, so reading lines needs `--raw`. That’s worth a gotchas entry."*

#### Analysis (Verified in Live Session)
Testing `open file.md` directly in the live engine confirms this:
```nu
open README.md | describe
# => table<element: string, content: string, content_span: record<start: record<line: int, column: int>, end: record<line: int, column: int>>, attributes?: record>
```
Nushell 0.114 treats `.md` like `.json` or `.toml`—it passes it through an internal Markdown parser and returns a table of low-level AST nodes (`element: text | strong | code_inline | link`, etc.).
- When an agent writes `open file.md | lines`, it throws an error because `lines` expects a string or binary stream, not an AST table.
- To read text lines, one **must** use `open --raw file.md | lines`.

#### Actionable Updates
1. **Immediate Gotchas Update**: Add this directly to [`skills/nushell/references/gotchas.md`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/skills/nushell/references/gotchas.md):
   ```markdown
   ## File I/O & Markdown Parsing
   - **`open` auto-parses `.md` into AST tables**: In Nu ≥ 0.114, `open file.md` returns a table of markdown tokens (`element`, `content`, `content_span`).
   - **Reading text lines requires `--raw`**: Always run `open --raw file.md | lines`. Slicing without `--raw` will fail with a type mismatch error.
   ```
2. **Connection to `mdnav`**: While Nu's built-in table is interesting, it is a flat stream of inline tokens, not a hierarchical navigator. It does not provide unit partitioning, subtree aggregation, or half-open byte spans. This validates why a structured `md outline` / `md chunks` command (bridging `mdnav` concepts) is needed for higher-level document navigation.

---

### 4. Multi-Line Exact-Match File Editing & CRLF Preservation

> *"Edits stayed in Python. Multi-line edits that must preserve CRLF line endings and match exactly once were easier there. A small nu command for that would cover the repo’s doc-editing habit."*

#### Analysis
- Across [ThermoMapper](file:///d:/aghado01/ThermoMapper), [science-facility](file:///d:/aghado01/science-facility), and [codex-scientiae](file:///d:/aghado01/codex-scientiae), repo guidelines mandate strict doc editing conventions:
  - *Ledger documents*: Changes must be prepended to the top of the file anchored on the `# Header` line to avoid full rewrites.
  - *Windows Line Endings*: Files use `\r\n` (CRLF). Standard shell pipelines (`open | lines | save`) frequently normalize line endings to `\n` (LF) or strip trailing newlines, creating git noise across hundreds of untouched lines.
  - *Exact-Once Matching*: An edit must fail closed if the target content matches 0 times or >1 times.
- Doing exact multi-line replacement in Nu via `open --raw | str replace` is tricky because:
  - `str replace` without `-r` does not support regex, but with `-r` requires escaping all regex special characters.
  - Splicing multi-line blocks with CRLF in pure Nu without corrupting surrounding line endings requires careful binary or raw string handling.

#### Proposal: A Dedicated `file edit` / `str replace-exact` Command
Create a pure Nu command in `core/` or a helper module that satisfies the repo's surgical editing requirements:

```nu
# Replace exactly one occurrence of target in file, preserving line endings
export def "file edit" [
    path: path
    --target: string
    --replacement: string
    --preserve-crlf
]: nothing -> record {
    let raw = (open --raw $path)
    let is_crlf = ($raw | str contains "\r\n")
    
    # Exact-once match check
    let matches = ($raw | split row $target | length) - 1
    if $matches == 0 {
        return { ok: false, error: "target text not found", count: 0 }
    }
    if $matches > 1 {
        return { ok: false, error: $"target text matched ($matches) times; must match exactly once", count: $matches }
    }
    
    # Drop-in replacement
    let new_content = ($raw | str replace $target $replacement)
    $new_content | save -f --raw $path
    
    { ok: true, path: $path, bytes_before: ($raw | str length), bytes_after: ($new_content | str length), crlf: is_crlf }
}
```

---

### Consolidated Roadmap of Immediate Actions

| Focus Area | Specific Change | Benefit |
|---|---|---|
| **Gotchas** | Update [`skills/nushell/references/gotchas.md`](file:///d:/aghado01/science-facility/mcp/nushell-mcp/skills/nushell/references/gotchas.md) with `open --raw` on `.md` and raw string `r#'...'#` regex rules | Stops agents from hitting parsing and escaping traps |
| **Workspace Deploy** | Add `nushell` entry to `ThermoMapper/.mcp.json` and document global client registration | Eliminates the one-shot `nu -c` workaround and restores persistent console capabilities |
| **Editing Ergonomics** | Add a CRLF-preserving `file edit` (exact-once replacement) helper | Eliminates the need for Python one-liners when updating ledgers and checklists |
| **Document Navigation** | Advance `md outline` / `peek` (incorporating `mdnav` principles) | Provides clean structural retrieval for documents and code context |