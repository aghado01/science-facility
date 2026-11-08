---
name: refactor
description: Audit code for structural smells and perform behavior-preserving refactors. Use when asked to review code health, find smells, rank what to clean up, tidy newly written code, or restructure code without changing behavior. Not for bug fixes or feature work.
---

# Refactor

Choose a mode and a language route, then load those documents.

## Mode

| Request | Mode | Load |
|---|---|---|
| Assess, review, or rank code health | Audit | [audit.md](references/audit.md) |
| Change structure, or tidy code just written | Transform | [transform.md](references/transform.md) |
| Find and fix | Audit, then Transform on findings timed Now; report the rest | Both, in that order |

If the request does not clearly ask for edits, audit. An audit never edits files.

## Language route

| Language | Route |
|---|---|
| Python | [python/index.md](references/python/index.md) |

Other languages have no route yet. Follow the mode document and the judgment below, using the project's own tools and the host language's idioms.

## Shared judgment

Both modes depend on these:

- **Protect essential complexity.** Target accidental complexity: boilerplate, indirection, sprawling glue. Never simplify state machines, math invariants, or parser rules by replacing them with heuristics or dropping rare cases.
- **Test seams by what they do.** Ask of anything connecting components, whatever its name: *does this merely connect them, or has it started making decisions and coordinating their internals?* Tests won't catch this, because a suite can stay green while code grows into an accidental subsystem.
- **Keep behavior and structure apart.** A refactor preserves behavior. Never mix it with a feature or bug fix in one step.
- **Break ties with Beck's order.** Passes tests > understandable > no duplication > minimal. If unifying two fragments needs obscure indirection, leave them.
- **Aim for properties, not patterns (CUPID).** Composable, Unix-like, predictable, idiomatic to the host language, and domain-based.
- **Respect anchored seams.** Delete speculation with no anchor in the project. Keep protocols, boundaries, and hooks that a design document or roadmap calls for.
