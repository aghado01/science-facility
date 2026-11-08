# Class and State Smells

Part of the [Python route](../index.md). Signals → Treat → Ignore.

## Java in Python
- **Signals:** single-implementation ABCs; trivial getters and setters; static-only classes; `Manager` or `Helper` classes with no state; a class with one public method and an `__init__`
- **Treat:** [Class to Functions](../techniques/classes.md#class-to-functions); plain attributes, using `property` only when behavior appears; [Protocol at the Boundary](../techniques/data.md#protocol-at-the-boundary)
- **Ignore:** framework-required shapes; an interface anchored in the documented architecture

## God Object
- **Signals:** dozens of attributes; methods using separate subsets of them; a flag set consulted throughout the class; hard to state its job in one sentence
- **Treat:** [Extract Class](../techniques/classes.md#extract-class) around each cohesive attribute and method group. A split with several valid designs needs a decision before any edits
- **Ignore:** a deliberate facade over smaller parts; the central state of a state machine, when the state itself is essential

## Temporary Attribute
- **Signals:** `self` attributes meaningful only during one operation; `None` until a certain method has run; inputs stored on `self` to avoid passing them
- **Treat:** pass the value as a parameter, or use [Step Object](../techniques/functions.md#step-object) for an algorithm and its working state
- **Ignore:** optional state with a clear, documented lifecycle

## Feature Envy
- **Signals:** a method that mostly reads another object's attributes; repeated `other.x`, `other.y` chains; `private_access` clustered on one foreign type
- **Treat:** [Move to the Owner](../techniques/modules.md#move-to-the-owner), or extract the envious part first
- **Ignore:** strategy or policy code deliberately kept apart from its data; serializers and formatters

## Middle Man
- **Signals:** a class or module whose functions only forward; `__getattr__` delegation with no added behavior
- **Treat:** [Remove the Wrapper](../techniques/classes.md#remove-the-wrapper)
- **Ignore:** a deliberate boundary for a third-party library; a compatibility layer with a deletion condition

## Inheritance for Reuse
- **Signals:** subclassing to borrow helpers; overrides that raise or do nothing; mixins depending on each other's attributes; `super()` order that matters and isn't documented
- **Treat:** [Composition Over Inheritance](../techniques/classes.md#composition-over-inheritance)
- **Ignore:** framework base classes; exception hierarchies; small, closed hierarchies that really are polymorphic

## Shared-State Cache
- **Signals:** `lru_cache` returning mutable objects; keys built from `id()`; module-level dicts filled on demand; a hand-built cache next to existing `functools` use
- **Treat:** key on content, return frozen data, and give the cache one owner. Compare a custom cache's cost against `lru_cache` before keeping it
- **Ignore:** a measured need with documented ownership and invalidation
