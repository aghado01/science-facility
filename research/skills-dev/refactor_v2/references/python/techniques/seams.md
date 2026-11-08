# Seam Techniques

Part of the [Python route](../index.md). Check [the traps](../transform-traps.md) before calling a change behavior-preserving.

## Re-cut a Seam
- **When:** connecting code has absorbed decisions, state, or sequencing
- **Steps:**
  1. List each decision and piece of state in the connector, and name its rightful owner.
  2. Move them one at a time, using [Move to the Owner](modules.md#move-to-the-owner).
  3. Reduce what's left to translating and calling.
- **Caution:** if most of it has no owner elsewhere, it may really be a component. Present that choice rather than forcing the code into either side

## Hard Cut
- **When:** a fallback or second path has outlived its purpose
- **Steps:**
  1. Find out whether the old path still runs, using logs, coverage, or a temporary raise in tests.
  2. Remove the old path and the `try` around it.
  3. Let failures surface, and update tests that depended on the fallback.
- **Caution:** this changes behavior when the fallback was actually being used, so it isn't a pure refactor. Get agreement first, and do it as its own change

## Consolidate Helpers
- **When:** copies of a helper exist and mean the same thing
- **Steps:**
  1. Compare the copies line by line, and list the differences.
  2. Treat each difference as a possible bug or a real requirement, and decide which.
  3. Move one version to the lowest module that all callers can import.
  4. Replace the copies one at a time.
- **Caution:** if unifying needs flags or callbacks, the copies probably aren't the same thing, so leave them. Aligning divergent copies is a behavior change
