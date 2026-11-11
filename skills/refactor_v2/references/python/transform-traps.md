# Python Transform Traps

Part of the [Python route](index.md). Use during the [transform procedure](../transform.md).

Check these before calling a Python transform behavior-preserving:
- **Import moves:** modules with import-time side effects or registration change behavior when load order changes.
- **`from x import y`:** this binds a name at import time, so moving `y` can break monkeypatching and later rebinding.
- **Typing aliases:** annotations evaluated at runtime can fail or change meaning. `"Foo" | None` raises `TypeError`, and libraries that read hints, such as `get_type_hints` or Pydantic, may see different objects.
- **Dict to dataclass:** check JSON output, key order, `.get` defaults, equality, hashing and pickling.
- **`slots=True`:** breaks code that assigns undeclared attributes, including `setattr` and some test doubles.
- **Generators:** extracting a `yield` block changes evaluation timing and needs `yield from`.
- **Closures and defaults:** extracted loop bodies change late binding, and default values are evaluated once.
- **Caching:** returned objects become shared, and `lru_cache` keeps its arguments alive.
- **Context managers:** a truthy `__exit__` return suppresses the exception.
