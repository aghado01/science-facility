---
name: refactor
description: Behavior-preserving code transforms, code smell detection, audit mode, and refactoring playbooks. Use when reviewing/auditing code for smells, cleaning up newly generated functions, or performing systematic refactoring.
---

# Refactoring skill for agents

Behavior-preserving mechanical transforms only. Never mix refactor with feature change or behavior change in the same step.

## Modes of operation

### 1. Audit Mode (Read-Only Analysis)
Use when asked to audit, inspect, review smells, or evaluate code health without applying changes:
1. **Define scope and measure**: Target modules, directories, or candidate files to inspect. For Python, run `python measure.py <source-dir>` from this skill's directory. Its output tells you where to read first; it is not a list of findings.
2. **Audit structural shape (the test trap)**:
   - *Tests check behavior, but audits must check shape.* A test suite can be 100% green while code quietly rots into an accidental subsystem.
   - Line-count warning gates: Flag any connector, adapter, bridge, shim, or pre-processor exceeding 100 production LOC (warning) or 300 LOC (mandatory architectural review).
   - The Seam Litmus Test: *"Does this code merely connect two components, or has it started making domain decisions, tracking state, and coordinating their internals?"*
   - Hunt for escaped seams: shims, silent fallbacks (`try: new() except: old()`), and dual paths that lack an explicit deletion trigger or sunset date.
3. **Scan against detection cards**: Load `smells.md`, plus `python.md` for Python code, and check for smells, prioritizing the measured hotspots, escaped seams, and agent anti-patterns first.
4. **Locate & diagnose**: Read the code behind every candidate. Cite exact files, classes, methods, and line ranges. Identify root cause vs superficial symptom, and state why the card's Ignore clause does not apply. If it does apply, the candidate moves to Leave alone.
5. **Crosswalk to playbooks**: Map each smell to primary techniques from `matrix.md` (and reference `techniques.md`), or to the card's Treat line in `python.md`.
6. **Output prioritized report**: Do NOT modify any files. Group findings by the severity levels below. Each finding gives its location, evidence, smallest fix, timing, and the file's current owner if work is in flight. End with a **Leave alone** section naming what was checked and rejected, and why.

**Severity** is about the cost of leaving the code as it is:
- **High**: a real smell in frequently changing code that upcoming work must pass through, or one that makes wrong behavior easy to introduce unnoticed.
- **Medium**: a real smell in code that changes often or is planned to change, with no immediate risk.
- **Low**: a real smell in quiet code. Report it briefly, and do not schedule it unless that code becomes active.

Complexity alone never raises severity. Code that is scheduled for replacement or is essential domain complexity belongs in Leave alone, however high it ranks.

**Timing** is separate from severity:
- **Now**: safe to do immediately, with no conflict with active work.
- **Between rounds**: worthwhile, but the file has an active owner or is mid-change.
- **Leave**: not worth the churn at present.

### 2. Refactor Mode (Active Transformation)
Use when performing systematic cleanup or applying behavior-preserving refactoring:
1. **Confine blast radius**: Restrict scope strictly to the declared target module/function. Never perform opportunistic "drive-by" refactoring on adjacent code.
2. **Pin pre-flight baseline**: Verify syntax, lint, and tests pass *before* touching code. Never refactor in an unverified or broken state.
3. **Detect & classify**: Target *accidental complexity* (bloat, sprawl, indirection, duplicate glue). Never target *essential domain complexity* (state machines, math invariants, parser physics).
4. **Select safe technique**: Choose the smallest safe transform from `matrix.md`. If a structural split has multiple valid architectural paths, halt and surface the trade-offs first.
5. **Apply transform**: Decompose to clarify—never truncate edge cases or error handling to make code shorter.
6. **Clean up own orphans only**: Remove imports, variables, or helpers that *your* transform made unused. Leave pre-existing dead code outside scope for Audit Mode.
7. **Verify post-flight**: Re-run tests, typecheck, and reference checks. Repeat until clean.

## Core principles
- **One change, one behavior-preserving transform**: Never mix refactoring with feature additions or behavioral modifications.
- **Beck's Precedence (The Tie-Breaker)**: `Passes Tests > Understandable > DRY (OAOO) > Minimal (YAGNI)`. Understandability strictly trumps deduplication. Never deduplicate at the expense of clarity ("Clever DRY"). If unifying two fragments requires obscure indirection or artificial coupling, leave the near-duplication alone.
- **The C.U.P.I.D. Target Bar**: Refactor toward properties, not dogma: code must be **Composable** (small intentional interfaces), **Unix-like** (fits in human working memory), **Predictable** (deterministic, passes tests), **Idiomatic** (natural to the host language, avoiding Java-esque OOP ceremonies), and **Domain-based** (named after domain realities, not generic CS jargon).
- **Target accidental complexity, protect essential physics**: Ruthlessly simplify boilerplate, indirection, and sprawling glue code. Never "simplify" by replacing rigorous domain models with naive heuristics or dropping rare edge cases.
- **Delete unanchored speculation, respect anchored seams**: Delete ad-hoc future-proofing invented during generation passes; preserve documented protocols, abstract boundaries, and hooks staged for phased architectures.
- **Decompose, don't truncate**: Shorten methods by extracting cohesive, intention-revealing steps, not by discarding branches.
- **Pay the Post-Turn Micro-Tax**: New behaviors and bug fixes always leave micro-damage (ad-hoc flags, loose dict keys, branching). Clean up your own newly generated code before declaring done.
- **Confined blast radius & orphan cleanup**: Clean up imports/variables that *your* change made unused. Mention pre-existing smells in Audit Mode—never perform drive-by edits.
- **Surface architectural splits**: Mechanical leaf transforms (extract method, introduce parameter dataclass, consolidate checks) run autonomously; structural splits of core domain classes require presenting trade-offs before acting.
- **Name by intention, not implementation**: Code should say *what* it achieves, not how it steps through bytes.
- **Prefer composition and small intentional surfaces**: Avoid deep inheritance trees unless polymorphism clearly pays.
- **Selective loading**: Load `smells.md` for detection, `python.md` for Python code, `techniques.md` only for the chosen playbook, `matrix.md` for quick crosswalk.

## Agent anti-patterns (post-generation scan)
- Long methods with nested conditionals, large switch/family chains, and section comments
- Naive flattening: attempting to replace rigorous domain algorithms/state machines with lossy shortcuts
- Primitive / Dict Obsession: untyped dictionaries (`dict[str, Any]`), tuples, or primitives encoding domain data, coordinates, status codes, and records
- Near-duplicate helpers re-emitted across files (e.g. assertion guards, whitespace strippers, loaders)
- Dead or deprecated parameters preserved only to raise "unsupported" exceptions when passed
- Unused parameters, abstract classes with single concrete, “future” hooks (unanchored to project architecture)
- Long parameter lists or repeated data groups
- Feature envy (methods that mostly manipulate another object’s data)
- Inappropriate intimacy via cross-module private calls (`_` prefix helpers called by foreign classes)
- Escaped Seams (Facehuggers): temporary adapters, shims, or connectors that grow past 100 LOC, absorb state/decisions, or build the pipeline they should only call
- Silent fallbacks: dual-path execution (`try: new() except: old()`) without an explicit retirement condition or deletion ticket (safety net becoming architecture)

## File map
- `smells.md` — detection cards (Signals / Treat / Ignore)
- `python.md` — Python cards, overrides, and refactor behavior traps
- `measure.py` — read-only Python metrics, churn ranking, and non-growing baseline
- `techniques.md` — mechanical playbooks (When / Steps / Caution)
- `matrix.md` — smell → primary techniques crosswalk

Load only what is needed for the current step.
