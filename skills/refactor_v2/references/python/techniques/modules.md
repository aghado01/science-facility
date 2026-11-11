# Module Techniques

Part of the [Python route](../index.md). Check [the traps](../transform-traps.md) before calling a change behavior-preserving.

## Contracts Module
- **When:** two packages import each other only for shared types or constants
- **Steps:**
  1. List what actually crosses the cycle, using the local imports as the guide.
  2. Move those types to a low-level module that imports neither side.
  3. Update imports on both sides, and lift the local imports to the top of the file.
  4. Run the tests, then record the intended direction as an `import-linter` contract if the project uses it.
- **Caution:** if behavior is crossing as well as types, this only hides the cycle. Use [Move to the Owner](#move-to-the-owner) for that part. Don't let the contracts module become a dumping ground

## Move to the Owner
- **When:** a function or attribute mostly uses another module's or object's data, or one decision is scattered
- **Steps:**
  1. Decide which side owns the data or decision.
  2. Move the code there, and pass in what it still needs from the old location.
  3. Update callers, without leaving a forwarding wrapper unless the name is published.
- **Caution:** check that the move doesn't create a new cycle, and that nothing patches the old name in tests

## Merge Packages
- **When:** two packages have many imports in both directions, change together, and have no independent use
- **Steps:**
  1. Confirm with import counts and `git log` that they change together.
  2. Present this as an architectural choice before acting.
  3. Move one package inside the other as a subpackage.
  4. Update imports, and remove the local imports that are no longer needed.
- **Caution:** this is a large diff, so coordinate it with active work. If the design calls for a real layer, fix the direction instead

## Promote to Public
- **When:** other modules import a private helper
- **Steps:**
  1. Move it to the module that should own it, if it isn't there already.
  2. Remove the underscore, and name it for its contract.
  3. Add a docstring only if the contract isn't obvious, and update callers.
- **Caution:** if callers only want it to reach another object's state, use [Move to the Owner](#move-to-the-owner) instead

## Split a Module
- **When:** a module holds groups of code that don't call each other, or that change for different reasons
- **Steps:**
  1. Map which functions call which, and find the separate groups.
  2. Move one group at a time to a new module named for what it does.
  3. Update imports directly, rather than re-exporting from the old module.
  4. Run tests after each move.
- **Caution:** avoid `utils.py` as a destination. Moved code counts as growth against a `measure.py` baseline, so rewrite the baseline after an intended move
