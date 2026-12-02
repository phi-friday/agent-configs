# Disposable Reusable {Closure,Struct,Interface}

A one-use closure, struct, or interface adds indirection without necessarily naming useful behavior or protecting a boundary.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-disposable-reusable-closurestructinterface)

## Recognize the Pattern

The source shows a local Rust conversion helper and a Go closure that forwards directly to `s.actuallyDoSomething`. One use alone does not make a helper unnecessary. Examine whether it owns a useful concept, capture, lifecycle, or substitution boundary.

## Decide What to Change

Inline a pass-through only if it makes the caller easier to follow and preserves behavior. In the Go example, the loop can call the method directly if forwarding is the closure’s only purpose. Keep the extraction if it names an important operation or protects a real boundary.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### A local conversion helper in Rust

```rust
let make_i32 = |v| { v as i32 };
return optional_string.map(|s| make_i32(&s))
```

### A forwarding closure in Go

```go
process := func(x int) {
    s.actuallyDoSomething(x)
}

for _, item := range items {
    process(item)
}
```

## Verify the Change

Exercise the caller and verify evaluation count, order, captures, and observable effects as applicable. Preserve any supported interface or deliberate test seam.
