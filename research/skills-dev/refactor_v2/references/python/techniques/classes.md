# Class Techniques

Part of the [Python route](../index.md). Check [the traps](../transform-traps.md) before calling a change behavior-preserving.

## Extract Class
- **When:** a subset of attributes and methods forms its own concept
- **Steps:**
  1. Map which methods use which attributes, and find the cohesive group.
  2. Present the split first if there are several valid designs.
  3. Create the new class, and hold an instance of it on the original.
  4. Move attributes, then methods, one at a time, running tests in between.
- **Caution:** avoid a back-reference from the new class to the original, because it usually means the split is wrong. Check `copy`, pickling, and snapshot code that lists attributes

## Class to Functions
- **When:** a class has no meaningful state, only static methods, or one public method and an `__init__`
- **Steps:**
  1. Turn methods into module-level functions, and constructor arguments into parameters.
  2. Update callers.
  3. Delete the class.
- **Caution:** if tests or callers substitute the class, confirm they can substitute a function. Keep it if an object's lifetime means something

## Composition Over Inheritance
- **When:** a subclass only wants some of its parent's behavior
- **Steps:**
  1. Store an instance of the former parent as an attribute.
  2. Forward only the methods that callers actually use.
  3. Remove the base class, and update `isinstance` checks.
  4. Add a Protocol if callers need a shared type.
- **Caution:** check `isinstance`, `super()`, and class attributes that were being inherited

## Remove the Wrapper
- **When:** a class or module only forwards calls
- **Steps:**
  1. Confirm it adds no translation, validation, or boundary.
  2. Point callers at the real target.
  3. Delete the wrapper.
- **Caution:** keep deliberate boundaries around third-party libraries. `__getattr__` forwarding can hide callers from search, so check with tests
