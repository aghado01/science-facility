### 1. What Works Really Well

* **Progressive disclosure & token footprint:** [SKILL.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/SKILL.md) is down to 37 lines (~2.1 KB). An agent doing a targeted transform loads `SKILL.md` → `transform.md` → `python/index.md` → one smell file → one technique file + `transform-traps.md` (~10–12 KB total instead of the entire catalog at once).
* **Clean separation of concerns:**
  * **Mode vs. Language:** [audit.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/audit.md) and [transform.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/transform.md) hold the language-neutral procedures, severity/timing definitions, and report schema, while [python/index.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/python/index.md) plugs into specific steps (`Measure`, `Scan`, `Choose`, `Apply`, `Verify`) without repeating the workflow.
  * **Audit → Transform handoff:** Each finding in [audit.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/audit.md#L36-L43) is structured as a self-contained input ticket for [transform.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/transform.md).
  * **1-to-1 link integrity:** Every technique across all six files in `references/python/techniques/` is referenced by at least one smell card in `references/python/smells/`, and every markdown link and heading anchor across all 18 files resolves cleanly.
* **Feedback integration:**
  * **False-positive discipline:** Requiring the agent to state why the card's `Ignore` clause does not apply—and moving rejected candidates to a mandatory **Leave alone** section ([audit.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/audit.md#L10))—prevents metric output from turning into noise.
  * **Severity vs. Timing:** Separating cost-of-inaction (`High` / `Medium` / `Low`) from multi-agent scheduling (`Now` / `Between rounds` / `Leave`) in [audit.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/audit.md#L14-L31) is crisp and practical.
  * **Pythonic catalog:** Inheritance-heavy cards are gone; [Dispatch Ladder](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/python/smells/control-flow.md#L5-L8) now routes to [Handler Table](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/python/techniques/control-flow.md#L5-L12), [Match Statement](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/python/techniques/control-flow.md#L14-L20), and [singledispatch](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/python/techniques/control-flow.md#L22-L28) before polymorphism.
  * **Benchmark check on `PyTeXML/src`:** Running [measure.py](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py) against `d:\aipithicus\LaTeXAI\python\PyTeXML\src` finishes in ~1.5s and immediately surfaces `_command`, `_dispatch_event`, `_traverse`, and `_validate_reading` at the top of hotspots, `prepare/manifest.py` at #1 for `dict_records` (27 hits), `prepare/session.py` at #1 for `local_imports`, and `engine <-> reading: 201 / 40` in `mutual_units`.

---

### 2. Issues & Edge Cases in `measure.py`

1. **Duplicate line numbers consume the 6-item signal preview ([`print_text`](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L262-L264)):**
   When a single line has multiple hits (e.g., two `getattr` calls or chained `_private` attribute accesses), the line number is appended multiple times. On `PyTeXML/src`, this outputs:
   ```text
   dynamic_access: 165
       10 prepare/recovery.py: 60,60,60,64,77,81,...
   private_access: 182
       26 engine/checkpoints.py: 60,60,61,62,62,67,...
   ```
   Keeping `len(lines)` as total occurrences is good for baseline sensitivity, but deduplicating the displayed line numbers in [`print_text`](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L263) (`unique = list(dict.fromkeys(lines))` before slicing `[:6]`) will make the preview show 6 distinct lines.

2. **`from . import sibling` drops the imported target in [`Scan.visit_ImportFrom`](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L108-L124):**
   ```python
   module = node.module.split(".") if node.module else []
   if node.level:
       package = self.parts[:-1]
       if node.level - 1 > len(package):
           return
       module = package[:len(package) - (node.level - 1)] + module
   if module:
       self.add_edge(module)
   else:
       for alias in node.names:
           self.add_edge([alias.name])
   ```
   When `node.module is None` (e.g., `from . import foo` inside `pkg/mod.py`, or `from .. import other_unit` inside `pkg/sub/mod.py`), `module` is non-empty (`["pkg"]`), so `if module:` is taken and `node.names` (`foo` / `other_unit`) is never inspected.
   * **Fix:** When `node.module is None`, always resolve each `alias.name` as `module + [alias.name]` (i.e. `for alias in node.names: self.add_edge(module + [alias.name])`).

3. **Single-package root (`src/<pkg>`) makes `mutual_units` empty ([`measure`](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L175) & [`Scan.__init__`](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L80)):**
   `units` is computed from `rel.split("/")[0]`. If a repository uses a standard `src/my_pkg/{engine,reading,...}` layout and the agent runs `measure.py src` (or `measure.py .` when there's a single top-level package `my_pkg/`), `units` has only one element (`{"my_pkg"}`), every file has `self.unit == "my_pkg"`, and `mutual_units` is empty.
   * **Fix:** If all discovered `.py` files share a single top-level directory prefix (e.g., `src/my_pkg/...` or `my_pkg/...`), strip that common prefix when computing `units` and `self.parts`, or document in [python/index.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/python/index.md#L23) that `<source-dir>` should be the package root containing the subpackages.

4. **Dead `"params"` metric and unqualified method names in [`Scan.visit_function`](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L87-L94):**
   * `"params"` is calculated on [line 92](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L92) (including `self`/`cls`), but is never used in signals, text output, or baseline checks. You could either emit a `long_params` signal (e.g., `> 5` non-`self`/`cls` parameters, matching [Long Parameter List](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/python/smells/functions.md#L10-L13)) or drop the unused key if `--json` doesn't need it.
   * `function["name"]` is bare `node.name`, so methods in a file with multiple classes appear as `__init__` or `_command` rather than `ClassName._command`. Tracking a class stack in `Scan` (`visit_ClassDef`) to qualify `ClassName.method` makes hotspot rows immediately unambiguous.

5. **`ast.walk(handler)` in [`is_swallowed`](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L70-L74) enters nested definitions:**
   [`own_nodes`](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/scripts/python/measure.py#L34-L42) is already defined right above to avoid descending into nested `def`/`class` blocks, but `is_swallowed` uses `ast.walk(handler)`. Switching `ast.walk(handler)` to `own_nodes(handler)` prevents a `raise` inside a nested helper function from masking a swallowed `except` block.

---

### 3. Minor Suggestions in the Markdown References

* **Command path in [python/index.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/python/index.md#L20-L23):**
  Line 20 says *"by running [measure.py](../../scripts/python/measure.py) from the skill directory: `python scripts/python/measure.py <source-dir>`"*. When a skill is installed globally (`~/.gemini/config/skills/refactor`), the agent's working directory is the user's repo root, not the skill directory. Wording this as `python <path-to-measure.py> <source-dir>` (using the resolved path from the `[measure.py](../../scripts/python/measure.py)` link) avoids a wasted command failure when the agent runs it from the workspace root.
* **"Find and fix" mode gating in [SKILL.md](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/SKILL.md#L16):**
  For `Find and fix | Audit, then Transform on the findings in scope`, consider specifying that Transform only auto-runs on findings rated **Timing: Now** that don't require an architectural split ([transform.md step 5](file:///d:/aghado01/science-facility/research/skills-dev/refactor_v2/references/transform.md#L11)). That keeps an open-ended "find and fix smells in this module" prompt from jumping straight into `Between rounds` or multi-design splits without pausing.

