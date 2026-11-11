# Module Smells

Part of the [Python route](../index.md). Signals → Treat → Ignore.

## Import-Cycle Workaround
- **Signals:** `local_imports` whose only purpose is avoiding a cycle; mutual units in the `measure.py` report; `__init__.py` re-exports that make import order matter; a lopsided edge count showing the direction that was probably intended
- **Treat:** [Contracts Module](../techniques/modules.md#contracts-module); [Move to the Owner](../techniques/modules.md#move-to-the-owner); [Merge Packages](../techniques/modules.md#merge-packages) if the two are really one unit
- **Ignore:** optional or heavy dependencies; deliberate startup-cost deferral; `TYPE_CHECKING` imports

## Private Helpers Shared Across Modules
- **Signals:** `private_imports`; `private_access` on objects other than `self`/`cls` (Ruff `SLF001`); one sibling acting as a helper library for the others
- **Treat:** [Promote to Public](../techniques/modules.md#promote-to-public); [Move to the Owner](../techniques/modules.md#move-to-the-owner) when callers reach into another object's state
- **Ignore:** tests; friend modules in one package with documented ownership; stdlib conventions such as `_replace`

## Oversized Module
- **Signals:** several unrelated groups of functions that never call each other; hard to summarize in one sentence; merge conflicts from unrelated work
- **Treat:** [Split a Module](../techniques/modules.md#split-a-module) along the groups that already exist
- **Ignore:** one cohesive algorithm; a generated or table-like file. Line count alone is not evidence

## Divergent Change
- **Signals:** unrelated kinds of work keep touching one file, which shows as high churn across many subjects in `git log`
- **Treat:** [Split a Module](../techniques/modules.md#split-a-module) by reason for change, or [Extract Class](../techniques/classes.md#extract-class) if the responsibilities share a class
- **Ignore:** a registry or dispatch file that is meant to be the single place for additions

## Shotgun Surgery
- **Signals:** one conceptual change needs small edits in many modules; commits repeatedly touching the same set of files; the same key or constant in many places
- **Treat:** [Move to the Owner](../techniques/modules.md#move-to-the-owner) to gather the decision in one place
- **Ignore:** mechanical call-site updates after a signature change

## Import-Time Work
- **Signals:** module-level code that reads files, builds large tables, or registers state; behavior that depends on import order; tests that must import in a specific sequence
- **Treat:** move the work into a function with a cached result, or make the registration explicit. See [the import traps](../transform-traps.md) first
- **Ignore:** constants; decorators whose registration is the documented design
