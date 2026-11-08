# Audit

Read-only. Assess the code and report; do not modify any files.

## Procedure

1. **Define scope.** Name the modules, directories, or files under review, and find out what work is planned or in flight there.
2. **Measure.** Use the language route's measurement if [SKILL.md](../SKILL.md) lists one; otherwise use the project's linters and `git log` to find complex code that changes often. The output tells you where to read first; it is not a list of findings.
3. **Scan against the cards.** Load the language route's smell cards, starting with those for the measured hotspots. Then look for escaped seams and silent fallbacks (`try: new() except: old()`) with no deletion condition. Without a route, judge these by the principles in [SKILL.md](../SKILL.md).
4. **Read the code behind every candidate.** Cite files, symbols, and line ranges. Separate the root cause from its symptoms, and state why the card's Ignore clause does not apply. If it does apply, the candidate moves to Leave alone.
5. **Suggest the smallest fix.** Use the card's Treat line, and load the linked technique only to confirm that it fits.
6. **Rate and report** using the definitions below.

## Severity

Severity is the cost of leaving the code as it is:

- **High:** a real smell in frequently changing code that upcoming work must pass through, or one that makes wrong behavior easy to introduce unnoticed.
- **Medium:** a real smell in code that changes often or is planned to change, with no immediate risk.
- **Low:** a real smell in quiet code. Report it briefly, and do not schedule it unless that code becomes active.

Complexity alone never raises severity. Code that is scheduled for replacement or is essential domain complexity belongs in Leave alone, however high it ranks.

## Timing

Timing is separate from severity:

- **Now:** safe to do immediately, with no conflict with active work.
- **Between rounds:** worthwhile, but the file has an active owner or is mid-change.
- **Leave:** not worth the churn at present.

## Report

Group findings by severity. Each finding is written so it can start a [transform](transform.md) on its own:

```markdown
### <short claim>
- **Location:** path:line, symbol
- **Smell:** card name
- **Evidence:** what the code does, and why the Ignore clause does not apply
- **Smallest fix:** technique or card treatment
- **Timing:** Now | Between rounds | Leave (current owner, if work is in flight)
```

End with a **Leave alone** section naming what was checked and rejected, and why. Note anything the audit could not assess.
