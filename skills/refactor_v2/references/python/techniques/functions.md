# Function Techniques

Part of the [Python route](../index.md). Check [the traps](../transform-traps.md) before calling a change behavior-preserving.

## Extract Function
- **When:** a block can be named by intent, or a function mixes levels of abstraction
- **Steps:**
  1. Choose a name that states the result, not the steps.
  2. Move the block to a module-level function unless it needs `self`.
  3. Pass what it reads as parameters, and return what the caller still needs.
  4. If it returns more than a couple of values, return a small dataclass or `NamedTuple`.
- **Caution:** `return`, `break`, and `continue` inside the block change meaning when moved. A block containing `yield` needs `yield from`. Closures in loops bind late

## Guard Clauses
- **When:** special cases nest around the main path
- **Steps:**
  1. Find the conditions that end the case early.
  2. Invert each into an early `return`, `continue`, or `raise`.
  3. Dedent the main path.
- **Caution:** keep the order of checks when an earlier check protects a later one or decides which error is reported

## Step Object
- **When:** a long function has tangled locals, so extraction would need many parameters
- **Steps:**
  1. Create a small class named for the operation, or a dataclass for its working state.
  2. Turn the shared locals into its attributes.
  3. Move the body into one method, then extract smaller methods from it.
  4. Keep the original function as a one-line call.
- **Caution:** this adds a class. Use it only when plain extraction would clearly be worse, and don't keep the object alive past the call

## Split Query From Command
- **When:** a function both returns a value and changes state
- **Steps:**
  1. Extract the read-only part into a function.
  2. Keep the mutation in a function that returns `None`, or the changed thing only where the convention is established.
  3. Update callers to call each one explicitly.
- **Caution:** check whether the read depends on the mutation having happened, including in concurrent or reentrant code

## Change a Signature
- **When:** a parameter should be added, removed, renamed, or made keyword-only
- **Steps:**
  1. Find every caller, including `functools.partial`, callbacks, `*args` forwarding, and tests.
  2. Update the signature and all callers in one change.
  3. Run the type checker and tests.
- **Caution:** text search misses calls through variables. Published APIs need a deprecation path instead
