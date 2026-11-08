# Function Smells

Part of the [Python route](../index.md). Signals → Treat → Ignore.

## Long Function
- **Signals:** far above the codebase's p90 or p99 in the `measure.py` report; section comments; several levels of abstraction in one body; high branch count in a file that changes often
- **Treat:** [Extract Function](../techniques/functions.md#extract-function); [Guard Clauses](../techniques/functions.md#guard-clauses) if nesting is the main cost; [Step Object](../techniques/functions.md#step-object) when locals are too tangled to pass around
- **Ignore:** a linear sequence with a clear name and no natural seams; a table-like definition; a profiled hot path

## Long Parameter List
- **Signals:** more than about five parameters; the same group passed through several calls; callers using positional arguments that are easy to swap
- **Treat:** [Parameter Dataclass](../techniques/data.md#parameter-dataclass) for a group that travels together; make the rest keyword-only
- **Ignore:** a thin wrapper that mirrors a documented API; constructors of plain records

## Query With Side Effects
- **Signals:** a function named like a question or getter also mutates state, logs into a record, or fills a cache that affects later behavior
- **Treat:** [Split Query From Command](../techniques/functions.md#split-query-from-command)
- **Ignore:** memoization that callers cannot observe; standard forms such as `dict.setdefault` and `list.pop`

## Dead Parameter
- **Signals:** a parameter never read, or kept only to raise "unsupported"; defaults that no caller overrides
- **Treat:** remove it and update callers, using [Change a Signature](../techniques/functions.md#change-a-signature)
- **Ignore:** parameters required by a callback signature or Protocol; published APIs that need a deprecation period

## Comment as Deodorant
- **Signals:** a comment restating the next line; a comment naming a block that could be a function; a docstring that describes steps rather than the contract
- **Treat:** [Extract Function](../techniques/functions.md#extract-function) named from the comment; a named variable for a complicated condition
- **Ignore:** comments explaining why, tradeoffs, external constraints, or an irreducible algorithm
