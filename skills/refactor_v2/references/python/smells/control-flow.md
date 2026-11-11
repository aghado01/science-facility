# Control Flow Smells

Part of the [Python route](../index.md). Signals → Treat → Ignore.

## Dispatch Ladder
- **Signals:** long `isinstance` or `.kind ==` chains; the same guard repeated in each branch; very high branch count with shallow nesting; the same ladder in several functions
- **Treat:** hoist the shared guard, then [Handler Table](../techniques/control-flow.md#handler-table), [Match Statement](../techniques/control-flow.md#match-statement), or [singledispatch](../techniques/control-flow.md#singledispatch). Reach for polymorphism only if behavior already belongs on those types
- **Ignore:** short closed unions; a ladder whose order encodes precedence, unless the new form preserves it; state machines where the ladder is the clearest statement of the rules

## Arrow Code
- **Signals:** high nesting in the `measure.py` report; a happy path buried several levels deep; `else` branches far from their conditions
- **Treat:** [Guard Clauses](../techniques/functions.md#guard-clauses); [Extract Function](../techniques/functions.md#extract-function) on a loop body; a generator to separate selecting from processing
- **Ignore:** nesting that mirrors a real structure, such as `with` and `try` scopes that must enclose each other

## Mode Flags
- **Signals:** `mode_flags`; `if self.mode` across many methods; booleans valid only in certain combinations; callers always passing a literal; Ruff `FBT`
- **Treat:** [Split Flagged Function](../techniques/control-flow.md#split-flagged-function), or [Literal or Enum](../techniques/data.md#literal-or-enum) for real modes
- **Ignore:** one keyword-only flag on a thin public API; flags forwarded unchanged to a documented interface

## Hand-Written Transaction
- **Signals:** repeated `try/except/rollback/else/commit`; manual truncation or restoration of state; each site slightly different from the others
- **Treat:** after confirming that the sites match, [Extract Context Manager](../techniques/control-flow.md#extract-context-manager)
- **Ignore:** sites whose error paths really differ, since forcing them together hides the rules that matter

## Exception Shape
- **Signals:** `swallowed_excepts`; `except Exception` returning a default; predicates that catch `TypeError` or `AttributeError` to answer `False`; translated errors with no `from`; Ruff `BLE001`
- **Treat:** catch the specific error at the operation that raises it; use `raise ... from error` when translating; use [Return a Reason](../techniques/control-flow.md#return-a-reason) where callers need the cause
- **Ignore:** cleanup followed by re-raise; recording a secondary failure while another exception propagates, as with `add_note`; top-level boundaries that log the failure

## Boolean Validator Chain
- **Signals:** long `and`/`not` chains over one record; a single `False` covering many causes; callers unable to explain a rejection
- **Treat:** [Return a Reason](../techniques/control-flow.md#return-a-reason), and split independent checks into named steps
- **Ignore:** short predicates with one obvious meaning; schema code due to be replaced
