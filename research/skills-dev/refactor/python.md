# Python Cards

Load alongside `smells.md` for Python code. Signals → Treat → Ignore. Where the two disagree, this file wins.
`measure.py` signal names are in backticks. The Ruff and tool names point to optional checks if the project uses them.

Overrides for `smells.md`:
- **Switch Statements:** try a handler table or `match` before polymorphism. Moving dispatcher logic into data classes usually makes coupling worse.
- **Long Method:** judge length against the codebase distribution from `measure.py`, not a fixed 10–15 lines.
- **Inheritance cards:** use Refused Bequest, Parallel Inheritance and similar cards only when the inheritance actually exists. Never introduce a hierarchy to resolve another smell.

---

## Module structure

### Import-Cycle Workaround
- **Signals:** `local_imports` whose only purpose is avoiding a cycle; mutual top-level units in the `measure.py` report; `__init__.py` re-exports that make import order matter
- **Treat:** move the shared types into a contracts module both sides import; move the behavior to its owner; merge packages that are really one unit. Record the intended direction as an `import-linter` contract once it holds
- **Ignore:** optional or heavy dependencies; deliberate startup-cost deferral; `TYPE_CHECKING` imports

### Private Helpers Shared Across Modules
- **Signals:** `private_imports`; `private_access` on objects other than `self`/`cls` (Ruff `SLF001`); one sibling acting as a helper library for the others
- **Treat:** promote the helper to a public name in a shared module; add a method on the owning type when callers keep reaching into its state
- **Ignore:** tests; friend modules in one package whose ownership is documented; stdlib conventions such as `_replace`

---

## Data shape

### Dict Records
- **Signals:** `dict_records` with a stable key set; the same string keys read in several modules; `.get("key")` hiding whether a field is optional
- **Treat:** add a `TypedDict` first, which changes nothing at runtime and leaves JSON output alone. Move to a dataclass when the record gains invariants or behavior. Convert one record at a time
- **Ignore:** real key-value stores; payloads at a serialization boundary before they are validated; unstable data from outside the program

### Dynamic Access on Your Own Types
- **Signals:** `dynamic_access` against a class in the same codebase; `getattr(x, "field", None)` standing in for an optional field; `hasattr` choosing behavior by capability; attributes assigned outside `__init__`
- **Treat:** declare the field with a default; use a `Protocol` or union for real variants; enable `slots=True` on dataclasses where instances should not gain attributes
- **Ignore:** plugin and third-party objects; real reflection with a computed name; optional library capability checks

### Type Holes
- **Signals:** `type_holes`; `Any` in signatures (Ruff `ANN401`); modules missing from the type-check gate
- **Treat:** narrow at the boundary, and raise coverage one module at a time. Each `type: ignore` should name its error code
- **Ignore:** real dynamic boundaries with validation directly behind them

---

## Control flow

### Dispatch Ladder
- **Signals:** long `isinstance` or `.kind ==` chains; one guard repeated across branches; high branch count with shallow nesting
- **Treat:** hoist the shared guard first, then choose the lightest fit: a dict of handlers, `match`, or `functools.singledispatch`
- **Ignore:** short closed unions; ladders whose order encodes real precedence, unless the new form preserves that order; domain state machines where the ladder is the clearest statement of the rules

### Mode Flags
- **Signals:** `mode_flags` (two or more boolean parameters); `if self.mode` across many methods; booleans that are only valid in combination; Ruff `FBT`
- **Treat:** split the function where callers always pass a literal; use a keyword-only `Literal` or `Enum` for real modes; group related state into its own object
- **Ignore:** one keyword-only flag on a thin public API; flags forwarded unchanged to a documented interface

### Hand-Written Transaction
- **Signals:** repeated `try/except/rollback/else/commit`; manual truncation or restoration of state; each site slightly different from the others
- **Treat:** after confirming the sites match, extract a context manager. Make the commit and rollback outcomes explicit, and keep the exception propagating
- **Ignore:** sites whose error paths really differ. Forcing them together hides the rules that matter

### Exception Shape
- **Signals:** `swallowed_excepts`; `except Exception` returning a default; predicates that catch `TypeError` or `AttributeError` to answer `False` (Ruff `BLE001`)
- **Treat:** catch the specific error at the operation that raises it; let predicates return a reason where callers need one; use `raise ... from error` on translation
- **Ignore:** cleanup followed by re-raise; recording a secondary failure while another exception propagates, as with `add_note`; top-level process boundaries that log the failure

### Boolean Validator Chain
- **Signals:** long `and`/`not` chains over one record; a single `False` covering many causes; callers unable to explain a rejection
- **Treat:** return the first failure as a reason or raise a specific error; split independent checks into named steps. Keep the original check order when it affects which failure gets reported
- **Ignore:** short predicates with one obvious meaning; schema code that is due to be replaced

---

## State and ceremony

### Shared-State Cache
- **Signals:** `lru_cache` returning mutable objects; cache keys built from `id()`; module-level dicts filled on demand; hand-built caches next to existing `functools` use
- **Treat:** key on content, return frozen data, and give the cache one owner. Check a custom cache's cost against `lru_cache` before keeping it
- **Ignore:** a measured need with documented ownership and invalidation

### Java in Python
- **Signals:** single-implementation ABCs; trivial getters and setters; static-only classes; `Manager`/`Helper` classes with no state
- **Treat:** module functions; plain attributes, using `property` only when behavior appears later; `Protocol` at a real boundary
- **Ignore:** framework-required shapes; an interface anchored in the documented architecture

---

## Behavior traps in Refactor Mode

Check these before calling a Python transform behavior-preserving:
- **Import moves:** modules with import-time side effects or registration change behavior when load order changes.
- **`from x import y`:** this binds a name at import time, so moving `y` can break monkeypatching and later rebinding.
- **Dict to dataclass:** check JSON output, key order, `.get` defaults, equality, hashing and pickling.
- **`slots=True`:** breaks code that assigns undeclared attributes, including `setattr` and some test doubles.
- **Generators:** extracting a `yield` block changes evaluation timing and needs `yield from`.
- **Closures and defaults:** extracted loop bodies change late binding, and default values are evaluated once.
- **Caching:** returned objects become shared, and `lru_cache` keeps its arguments alive.
- **Context managers:** a truthy `__exit__` return suppresses the exception.
