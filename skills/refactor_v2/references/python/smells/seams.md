# Seam and Accumulation Smells

Part of the [Python route](../index.md). These appear most often after fast or agent-assisted development. Signals → Treat → Ignore.

## Escaped Seam
- **Signals:** code whose job is to connect components, whatever it is called, that makes domain decisions, tracks state, sequences work, or builds the internals of the component it calls; a temporary connection that has quietly become permanent
- **Treat:** [Re-cut a Seam](../techniques/seams.md#re-cut-a-seam). If it really is a component, declare it as one with its own boundary and tests
- **Ignore:** a narrow translation layer with one input and one output and no domain decisions

## Silent Fallback
- **Signals:** `try: new() except: old()`; `dict.get` or `getattr` defaults hiding a missing value; two paths for one job with no deletion condition
- **Treat:** [Hard Cut](../techniques/seams.md#hard-cut), or record an explicit deletion condition
- **Ignore:** a fallback that is part of the product's contract and is reported to the caller; optional dependency handling

## Speculative Generality
- **Signals:** hooks, parameters, or abstractions with one use and no anchor in a design document; registries with one entry; `**kwargs` that nothing reads
- **Treat:** inline it and delete the unused surface, using [Class to Functions](../techniques/classes.md#class-to-functions) where a class is involved
- **Ignore:** extension points a consumer needs; seams staged in a design document or roadmap

## Repeated Helpers
- **Signals:** near-identical guards, loaders, or normalizers across files; the same six or more lines repeated; copies that have begun to drift
- **Treat:** [Consolidate Helpers](../techniques/seams.md#consolidate-helpers)
- **Ignore:** similarity expected to diverge; style-specific code whose differences are the point; merging that needs flags or obscure indirection

## Dead Code
- **Signals:** unreachable branches; functions and modules with no references (`vulture`); compatibility paths whose callers are gone
- **Treat:** confirm by search and tests, then delete. Outside your scope, report it instead
- **Ignore:** entry points found by name or configuration; plugin hooks; public API that needs a deprecation period
