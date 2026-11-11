# Data Techniques

Part of the [Python route](../index.md). Check [the traps](../transform-traps.md) before calling a change behavior-preserving.

## TypedDict First
- **When:** a `dict[str, Any]` has a stable key set and you want evidence before changing runtime behavior
- **Steps:**
  1. Define a `TypedDict` from the keys actually written, marking optional ones `NotRequired`.
  2. Annotate one producer and its consumers.
  3. Run the type checker and fix or record what it finds.
- **Caution:** this checks nothing at runtime. Convert one record at a time

## Dict to Dataclass
- **When:** the record has invariants or behavior, or its typed shape has held up
- **Steps:**
  1. Define the dataclass, with `frozen=True` if it is never changed.
  2. Convert at the producer, and adapt at the serialization boundary with `asdict` or an explicit method.
  3. Convert consumers from key access to attributes.
  4. Compare serialized output before and after.
- **Caution:** `asdict` recurses and copies. Check key order, `.get` defaults, equality, and hashing

## Parameter Dataclass
- **When:** values travel together through several signatures
- **Steps:**
  1. Define a dataclass named for the concept, not "Params" or "Options".
  2. Add it alongside the old parameters at the innermost call.
  3. Move outward one caller at a time, then remove the old parameters.
  4. Move behavior that only uses those fields onto the dataclass.
- **Caution:** do not build a catch-all object carrying fields each function mostly ignores

## Literal or Enum
- **When:** a parameter or field takes a fixed set of values
- **Steps:**
  1. Use `Literal` where values stay plain strings in data or output.
  2. Use `Enum` or `StrEnum` where the set has behavior or is used across modules.
  3. Annotate producers and consumers, and add `assert_never` where branches must be exhaustive.
- **Caution:** a plain `Enum` is not equal to its string and doesn't serialize as one. Check comparisons and JSON output

## Declare the Attribute
- **When:** code uses `getattr` or `hasattr` on a type you own
- **Steps:**
  1. Declare the attribute with a default in the class or `__init__`.
  2. Replace dynamic access with direct access.
  3. Replace the "missing" check with an explicit `None` check or a clearer state.
  4. Consider `slots=True` on dataclasses to keep attributes from appearing later.
- **Caution:** "missing" and "`None`" may have meant different things. Check for instances that bypass `__init__`, such as `__new__`, copying, and unpickling

## Protocol at the Boundary
- **When:** several unrelated types share an interface, or a `hasattr` check stands in for one
- **Steps:**
  1. Define a `typing.Protocol` with only what the caller uses, next to the caller.
  2. Annotate the parameter with it.
  3. Remove the capability checks that the type now guarantees.
- **Caution:** don't create a Protocol with one implementation unless it breaks an import cycle or marks a real boundary. `runtime_checkable` only checks names
