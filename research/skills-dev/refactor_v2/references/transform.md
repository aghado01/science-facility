# Transform

Behavior-preserving mechanical changes only. Start from an [audit](audit.md) finding, a target the user named, or code you just wrote. Add the language route's steps if [SKILL.md](../SKILL.md) lists one.

## Procedure

1. **Confine the scope.** Work only in the declared module or function. Report smells next to it rather than fixing them along the way.
2. **Pin a baseline.** Confirm that syntax, lint, and tests pass before touching code. Do not refactor from a broken or unverified state. If the project has no tests covering the target, say so and add characterization tests or stop.
3. **Classify.** Confirm the target is accidental complexity. Load the relevant smell cards from the language route if you did not start from a finding.
4. **Choose the smallest safe transform.** Use the card's Treat line, then load only that technique from the language route, along with its traps.
5. **Stop at architectural choices.** Leaf transforms such as extracting a function, introducing a parameter object, or consolidating checks can proceed. If a structural split has several valid designs, present the tradeoffs first.
6. **Apply one transform at a time.** Decompose to make the code clearer. Never shorten it by dropping edge cases or error handling.
7. **Clean up your own orphans.** Remove imports, variables, and helpers that your change left unused. Leave existing dead code alone and report it.
8. **Verify.** Re-run tests, type checks, and reference checks until clean. Run the language route's baseline check if the project keeps one. Report what was verified and what was not.

## Cleaning up code you just wrote

New behavior and bug fixes leave small damage: ad-hoc flags, loose dict keys, extra branches, near-duplicate helpers, unused parameters. Before calling the work done, check your own additions against the cards and fix them. The behavior change itself stays out of scope for this pass, and code you did not touch is left alone.

## Style

- Name by intent: code should say what it achieves, not how it steps through the data.
- Prefer composition and small interfaces. Use inheritance only when polymorphism clearly pays.
