# Python Route

Load this after choosing a mode in [SKILL.md](../../SKILL.md). Then load only the topic files you need.

| Topic | Smells | Techniques |
|---|---|---|
| Functions | [smells/functions.md](smells/functions.md) | [techniques/functions.md](techniques/functions.md) |
| Data shape | [smells/data.md](smells/data.md) | [techniques/data.md](techniques/data.md) |
| Control flow | [smells/control-flow.md](smells/control-flow.md) | [techniques/control-flow.md](techniques/control-flow.md) |
| Modules and packages | [smells/modules.md](smells/modules.md) | [techniques/modules.md](techniques/modules.md) |
| Classes and state | [smells/classes.md](smells/classes.md) | [techniques/classes.md](techniques/classes.md) |
| Seams and accumulation | [smells/seams.md](smells/seams.md) | [techniques/seams.md](techniques/seams.md) |

Each smell card links directly to its techniques.

## Audit

Follow [audit.md](../audit.md), using these at the matching steps.

**Measure** by running [measure.py](../../scripts/python/measure.py), using its path inside this skill, from any working directory:

```text
python <path-to-measure.py> <review-dir>
```

`<review-dir>` is the scope of the review: all of `src/`, or a sub-tree of it. The script walks every `.py` file below it and checks for mutual imports inside each package at every level. A sub-tree run can't see a cycle that passes through code outside it, so a clean result only covers that sub-tree.

Imports are matched against the files found and the directory's own path, so they resolve without `__init__.py`. An import that goes through an install-time name that matches neither can't be resolved, and it is left out of the mutual imports.

Add `--json` for structured output, or `--commits N` to change the churn window. Requires Python 3.11 or later. It uses only the standard library, reads source without importing it, and uses `git log` for churn.

**Scan** the cards that the report points to:

| Report item | Start with |
|---|---|
| Hotspots, longest | [Long Function](smells/functions.md#long-function), [Dispatch Ladder](smells/control-flow.md#dispatch-ladder), [Arrow Code](smells/control-flow.md#arrow-code) |
| `dict_records` | [Dict Records](smells/data.md#dict-records) |
| `dynamic_access` | [Dynamic Access](smells/data.md#dynamic-access-on-your-own-types) |
| `type_holes` | [Type Holes](smells/data.md#type-holes) |
| `legacy_typing` | [Legacy Typing Aliases](smells/data.md#legacy-typing-aliases) |
| `long_params` | [Long Parameter List](smells/functions.md#long-parameter-list) |
| `local_imports`, mutual imports | [Import-Cycle Workaround](smells/modules.md#import-cycle-workaround) |
| `private_imports`, `private_access` | [Private Helpers](smells/modules.md#private-helpers-shared-across-modules), [Feature Envy](smells/classes.md#feature-envy) |
| `mode_flags` | [Mode Flags](smells/control-flow.md#mode-flags) |
| `swallowed_excepts` | [Exception Shape](smells/control-flow.md#exception-shape) |

`missing_init` lists directories that sit inside a package or are imported as one, but have no `__init__.py`. It is advisory and doesn't affect the rest of the report. Adding the file is usually good practice, unless the directory is a deliberate namespace package or isn't really a package.

The script can't see seams, duplicated helpers, caches, or god objects, so read [smells/seams.md](smells/seams.md) and [smells/classes.md](smells/classes.md) against the hotspot code as well.

**Optional checks:** if the project already uses them, Ruff, `import-linter`, `vulture`, and `mypy` or `pyright` can confirm a candidate.

## Transform

Follow [transform.md](../transform.md), using these at the matching steps.

- **Choose:** start from the smell card's Treat line, and load only that technique.
- **Apply:** check [transform-traps.md](transform-traps.md) before calling a change behavior-preserving.
- **Verify:** if the project keeps a baseline, check it from the directory it was written from, since its paths are relative to that directory. Rewrite the baseline only after an intended move, because moved code counts as growth in the destination file:

  ```text
  python <path-to-measure.py> <review-dir> --check-baseline <file>
  python <path-to-measure.py> <review-dir> --write-baseline <file>
  ```
