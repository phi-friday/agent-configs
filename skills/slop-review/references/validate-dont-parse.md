# Validate, Don’t Parse

A producer establishes a property, but downstream code rechecks it because the value itself does not carry the guarantee.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-validate-dont-parse)

## Recognize the Pattern

The source shows a sorted list passed to `bisect`, then a patch that sorts a copy just to assert the original order. Trace how the list is constructed and whether it can be mutated or replaced before the search. Do not mistake a necessary check on untrusted input for a redundant internal check.

## Decide What to Change

If the producer and local flow already guarantee order, remove only the redundant check. If more than one producer or caller needs the guarantee, establish it at the boundary and carry it in a type or representation that preserves it. The source’s `SortedVec` is a type sketch: a real implementation must control construction and any mutation that could break ordering.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### Sorted data used by the caller

```python
def make_sorted_list():
    return [1, 2, 4]


data = make_sorted_list()
bisect(data, 3)
```

### The extra validation patch

```diff
 def make_sorted_list():
     return [1,2,4]

+def validate_list_is_sorted(input):
+    assert sorted(input) == input

 data = make_sorted_list()
+validate_list_is_sorted(data)
 bisect(data, 3)
```

### An invariant carried by the type

```rust
struct SortedVec<T>(Vec<T>);
fn make_sorted_list(...) -> SortedVec<u8> { ... }
fn bisect(data: SortedVec<u8>, needle: u8) -> usize { ... }
```

## Verify the Change

Compare search results for ordered data and boundary handling of invalid data. If introducing a sorted representation, verify that alternate constructors and mutation cannot violate its ordering guarantee.
