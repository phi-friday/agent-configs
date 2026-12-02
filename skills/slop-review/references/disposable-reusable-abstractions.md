# Disposable Reusable {Closure,Struct,Interface}

A one-use closure, struct, or interface can add indirection without naming a useful concept or protecting a boundary.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-disposable-reusable-closurestructinterface)

## Recognize the Pattern

A closure that only forwards its argument to the same service method may force the reader to jump to an extra definition. One use is not proof of waste: a well-named extraction can make a complex operation readable, enforce an invariant, or provide a real substitution boundary. Inspect captures, evaluation timing, identity, visibility, and side effects; a closure that captures a snapshot may not be equivalent to inline code that reads current state.

## Decide What to Change

Keep a one-use abstraction whose purpose can be named. Inline a pass-through helper when that makes the caller clearer and preserves its behavior. If an existing abstraction already supplies the required behavior, prefer it over a second wrapper.

## Code Example

The application supplies a `processor` with a `normalize` method. A local closure forwards one argument unchanged; it is not a separate boundary or a deferred operation.

### Before

```python
def normalize_items(processor, items):
    def normalize(item):
        return processor.normalize(item)

    return [normalize(item) for item in items]
```

### After

```python
def normalize_items(processor, items):
    return [processor.normalize(item) for item in items]
```

The direct call gives the same values in the same order, with one call to the processor for each item. Keep an extraction when it names a real operation, handles lifecycle, or deliberately captures state to use later.

## Verify the Change

Exercise the affected caller. In the closure example, check evaluation count, timing, captured values, and observable side effects as applicable. Confirm that any required substitution seam or supported interface still works.
