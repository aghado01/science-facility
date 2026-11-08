
## Is the skill any good?

**It's a decent checklist but not much of an audit procedure.** I'd keep it after some trimming. It found two things my metrics missed: the untyped manifest records and the temporary field. I didn't read `techniques.md`, so this doesn't cover the playbooks.

**What works:**
- **Protecting essential complexity:** separating accidental complexity from "essential physics" is exactly right for a TeX engine.
- **Seam litmus test:** "does it merely connect, or has it started deciding?" is sharper than any line count. It caught a small example: `2f4fde3` replaced `biblatex_publication.py`'s "never selects a data profile" with source observation.
- **Tie-breaker:** putting understandability above DRY correctly left the style-specific frontends alone.

**What's weak:**
- **Severity is undefined:** step 3 says to prioritize by severity, but no card defines it. I ranked by churn × complexity, which the skill never mentions.
- **No measurement:** it gives no commands or metrics, so results depend on which files the agent happens to read.
- **Noisy thresholds:** "Long Method ≳ 10–15 lines" would flag a large share of a healthy codebase.
- **Name-based gates:** the 100/300-line gate targets things called adapters or shims. Here that wording mostly appears in validation code, while the real risk sits in `recovery.py`.
- **Object-oriented catalogue:** it's condensed from refactoring.guru, so cards like Refused Bequest and Parallel Inheritance didn't apply, despite its own "avoid Java-esque ceremony" rule. For `_dispatch_event` it suggests polymorphism, which would push dispatcher logic into the meaning dataclasses; a handler table fits better and isn't in the matrix.
- **Missing cards:** my top structural findings have no card: package-level cycles, function-local imports, `getattr` access, mode-flag classes and hand-written rollback. Its "conceptually one unit" exemption could even excuse `reading`/`engine` by mistake.

**To improve it:**
- Add a small metrics script and rank findings by churn × complexity.
- Define the severity levels.
- Add the missing cards above.
- Cut the inheritance cards.
- Raise the long-method threshold, or make it relative to the codebase.


I'd keep your language-neutral material as the core and let Python change three things: the cards, the transforms and the measurement. Your mixed sources are an asset here, because the best ideas (the seam test, essential vs accidental complexity, Beck's order) apply in any language. The refactoring.guru catalogue is the part that needs translating. I'd keep its Signals / Treat / Ignore format, which is probably the best thing in the skill.

## Shape
```text
refactor/
  SKILL.md        modes, principles, severity, report format
  smells.md       language-neutral cards, trimmed
  python.md       about a dozen Python cards
  techniques.md   playbooks, with Python idioms replacing inheritance moves
  measure.py      stdlib ast + git churn, outputs ranked JSON
```
I'd build only the Python file for now and add other languages when you actually need them.

## Python cards
| Card | Signals | Treat | Ignore |
|---|---|---|---|
| **Import-cycle workaround** | Function-local imports, mutual packages, re-exports in `__init__` that force import order | Extract a contracts module, or merge packages that are really one unit | Optional heavy dependencies, CLI startup cost |
| **Dynamic access on your own types** | `getattr(x, "field", None)`, `hasattr` | Declare the field, or use a `Protocol` or union | Plugins, real duck typing |
| **Dict records** | `dict[str, Any]` with a stable set of keys | `TypedDict` first (no runtime change, JSON unaffected), then a dataclass | True key-value stores, data right at the serialization boundary |
| **`isinstance` ladder** | Long type chains, the same guard in each branch | Hoist the guard, then use a handler table, `match` or `singledispatch` | Short closed unions; polymorphism is rarely the first choice |
| **Mode flags** | Boolean parameters, `if self.mode` spread across methods | Split the functions, or use keyword-only `Literal`/`Enum` parameters | One flag at a thin public API |
| **Hand-written transaction** | Repeated `try/except/rollback/else/commit` | Context manager | Sites whose error paths really differ |
| **Shared-state caches** | `lru_cache` returning mutable objects, keys built from `id()`, module-level state | Key on content and return frozen data | Measured need with documented ownership |
| **Exception shape** | `except Exception` that returns or passes, predicates that swallow `TypeError` | Narrow the catch, return a reason, use `raise from` | Cleanup followed by re-raise |
| **Java in Python** | Single-implementation ABCs, getters and setters, static-only classes, `Manager` classes | Module functions, `Protocol`, plain attributes | Framework requirements |
| **Type holes** | `Any`, `cast`, `type: ignore`, modules outside the type gate | Ratchet coverage upward | Real dynamic boundaries |

The "Ignore" column for exceptions matters most here. A generic scanner would flag your rollback-and-re-raise sites, which are correct.

## Measurement
Most of this already exists, so `measure.py` only needs to do what the tools don't:
- **ruff:** `C901` and `PLR0912`/`PLR0913`/`PLR0915` for complexity, `SLF001` for private access, `PLC0415` for local imports, `BLE001` for broad excepts, `FBT` for boolean parameters, `ANN401` for `Any`.
- **Other tools:** `import-linter` for layer contracts, `vulture` for dead code, and `mypy` or `pyright` for type coverage.
- **`measure.py`:** churn × complexity ranking and a per-file baseline that can't grow. As far as I know, ruff has no baseline feature, so that part would be yours; check that before building it.

The baseline is what makes this work for agents: they can still move fast, but the hot files can't quietly get worse.

## General improvements
- **Define severity:** rank by complexity × churn × whether the next planned work passes through that code. That would have put `_traverse` first automatically.
- **Require a "leave alone" section:** naming what was checked and rejected makes an audit more trustworthy, and it's where the essential-complexity rule gets used. `_validate_reading` and the bibliography `_body` functions would go here.
- **Give each finding a timing:** now, between rounds or leave. With parallel agents, a correct refactor at the wrong moment still causes conflicts, so it should also name who owns the file.
- **Add a false-positive step:** for each finding, the agent reads the code and states why the card's "Ignore" clause doesn't apply. Otherwise, metrics just turn into complaints.
- **Make the seam test semantic:** apply it to anything that coordinates other components, whatever its name, and drop the name-based line-count gate.
- **Merge repeated principles:** "one transform" and "confined blast radius" each appear more than once. Shorter skills get followed more reliably.

For testing it, PyTeXML is a good benchmark because you already know the answers: a good version should rank `_traverse` first, find the manifest dicts and flag the local imports. It should also leave the rollback excepts and the style-specific frontends alone.
