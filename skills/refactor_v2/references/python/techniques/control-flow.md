# Control Flow Techniques

Part of the [Python route](../index.md). Check [the traps](../transform-traps.md) before calling a change behavior-preserving.

## Handler Table
- **When:** a chain selects one of many exclusive behaviors by a key
- **Steps:**
  1. Hoist guards shared by all branches.
  2. Extract each branch into a function with a common signature.
  3. Build a module-level dict from key to function, and state the default case explicitly.
  4. Replace the chain with a lookup and call.
- **Caution:** `isinstance` matches subclasses but a `type(x)` lookup doesn't. An order-dependent chain encodes precedence, so keep that order or leave it alone. Handlers needing different arguments may mean the table is the wrong shape

## Match Statement
- **When:** branches depend on the shape of the data, or on several fields together
- **Steps:**
  1. Convert one branch at a time, in the original order.
  2. Use class or mapping patterns with named fields.
  3. Make the fallthrough explicit with `case _:` and `assert_never` where the set is closed.
- **Caution:** a bare name in a pattern captures instead of comparing, so use dotted constants. Requires Python 3.10

## singledispatch
- **When:** one operation varies by argument type, the types are open-ended, or the types can't take a method
- **Steps:**
  1. Decorate a default implementation with `functools.singledispatch`.
  2. Register one function per type.
  3. Replace the chain's body with the dispatching call.
- **Caution:** it dispatches on the first argument only, using `singledispatchmethod` for methods. It follows the class hierarchy, so check that the ladder's order agrees

## Split Flagged Function
- **When:** callers always pass a literal flag, and the flag chooses between mostly separate bodies
- **Steps:**
  1. Extract the shared part.
  2. Create one named function for each flag value.
  3. Update callers to call the right one, then delete the flag.
- **Caution:** if callers compute the flag at runtime, keep one entry point and use a keyword-only `Literal` or `Enum`

## Extract Context Manager
- **When:** several sites repeat the same setup, commit, and rollback
- **Steps:**
  1. Compare the sites line by line, and record every difference.
  2. Write a `@contextlib.contextmanager` generator with the setup, `yield`, commit, and rollback.
  3. Yield a small object if the body must report an outcome.
  4. Convert one site, test it, then convert the others.
- **Caution:** always re-raise in the rollback path, because a swallowed exception changes control flow. A truthy `__exit__` suppresses exceptions. Don't let `return` inside the `with` skip a commit that used to be conditional

## Return a Reason
- **When:** a predicate's `False` covers several causes that callers need to tell apart
- **Steps:**
  1. Define a small result type, or use a reason string or enum with `None` for success.
  2. Have each check return its own reason, in the original order.
  3. Keep a boolean wrapper for callers that only need yes or no.
- **Caution:** a truthy reason inverts the meaning of `if check(x):`. Rename the function when its return type changes, so no old call site silently keeps the old meaning
