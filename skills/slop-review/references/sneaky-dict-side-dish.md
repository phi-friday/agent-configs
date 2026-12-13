# Sneaky Dict Side Dish

An auxiliary map carries part of the real API without stating which keys matter or what they mean.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-sneaky-dict-side-dish)

## Recognize the Pattern

The source contrasts a dictionary used as the whole result with a dictionary passed alongside an otherwise explicit API. Trace which consumers need keys such as `task_took_ms` and `missed`, their types or units, and their behavior when absent. A dynamic extension point with defined semantics is different from an undeclared contract.

## Decide What to Change

Give stable fields a named parameter, result type, or schema. Retain intentional extension maps; remove data only when it is neither used nor promised. Preserve any external representation that consumers already rely on.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### A dictionary as the primary result

```python
# Party like it’s 2005.
def foo():
    return {"foo": 1}


def foo_with_db():
    return {"foo": 1, "db": ...}
```

### An unstructured map beside the main API

```python
# Party like it’s 2025.
def foo_with_extra_stuff(idx: int, stuff: dict):
    return Foo(idx, db, stuff=stuff)


def process_bar(bar: Bar) -> (int, dict):
    ...
    return 1, {"task_took_ms": now() - t0, "missed": ...}
```

## Verify the Change

Exercise consumers for required, optional, and deliberately unknown keys where applicable. If results cross a boundary, compare serialized or persisted shape and the behavior of missing fields.
