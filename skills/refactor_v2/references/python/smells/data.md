# Data Smells

Part of the [Python route](../index.md). Signals → Treat → Ignore.

## Dict Records
- **Signals:** `dict_records` with a stable key set; the same string keys read in several modules; `.get("key")` hiding whether a field is optional; lists of dicts that are really tables of records
- **Treat:** [TypedDict First](../techniques/data.md#typeddict-first), then [Dict to Dataclass](../techniques/data.md#dict-to-dataclass) once the record has invariants or behavior
- **Ignore:** real key-value stores; unvalidated payloads at a serialization boundary; data whose shape really varies

## Stringly Typed Values
- **Signals:** a fixed set of strings compared in several places; statuses or kinds passed as `str`; typos that only fail at runtime
- **Treat:** [Literal or Enum](../techniques/data.md#literal-or-enum)
- **Ignore:** open vocabularies; values that are displayed and never branched on

## Data Clumps
- **Signals:** the same few values passed or stored together; tuples unpacked by position in several places; one value meaningless without the others
- **Treat:** [Parameter Dataclass](../techniques/data.md#parameter-dataclass), or a `NamedTuple` where tuple behavior is already relied on
- **Ignore:** coincidental groups; pairs that are local to one function

## Dynamic Access on Your Own Types
- **Signals:** `dynamic_access` against a class in the same codebase; `getattr(x, "field", None)` standing in for an optional field; `hasattr` choosing behavior; attributes first assigned outside `__init__`
- **Treat:** [Declare the Attribute](../techniques/data.md#declare-the-attribute); [Protocol at the Boundary](../techniques/data.md#protocol-at-the-boundary) for real variants
- **Ignore:** plugins and third-party objects; computed attribute names; optional library capability checks

## Type Holes
- **Signals:** `type_holes`; `Any` in signatures (Ruff `ANN401`); modules missing from the type-check gate; `cast` that repeats what a check could establish
- **Treat:** narrow at the boundary with a parser or `TypeGuard`, and extend coverage one module at a time. Each `type: ignore` should name its error code
- **Ignore:** real dynamic boundaries with validation directly behind them

## Legacy Typing Aliases
- **Signals:** `legacy_typing`; `typing.List`, `Dict`, `Optional`, `Union`, or `Callable` where the project's minimum Python has a standard form
- **Treat:** use `list[str]`, `X | None`, and `collections.abc.Callable`. Do it as one mechanical sweep in its own commit, with Ruff's `UP` rules if the project uses Ruff and its target version is set
- **Ignore:** a minimum Python older than the standard form (3.9 for generics, 3.10 for `|`); files mid-change by another owner, until the sweep can run cleanly

## Exposed Mutable State
- **Signals:** a property or method returning an internal list or dict; callers mutating what they received; mutable default arguments; shared objects changed from several modules
- **Treat:** return a `tuple`, `frozenset`, or `MappingProxyType`; add explicit mutators; use `frozen=True` on dataclasses that should not change
- **Ignore:** a builder with a clear single owner; profiled hot paths, with the ownership documented
