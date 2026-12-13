# MacGyver Class

A custom primitive combines low-level pieces without owning a clear domain operation or useful invariant.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-macgyver-class)

## Recognize the Pattern

The source’s `LockableSocket` puts a socket and a lock in the same object. That pairing does not by itself establish what is serialized, who owns the socket, or when either is released. Trace the actual operations and their failure paths before treating the wrapper as either useful or unnecessary.

## Decide What to Change

If callers still coordinate both parts, move that coordination into the operation that needs it or reuse a maintained abstraction with the required guarantees. Keep a wrapper that actually enforces a responsibility, such as a clear lifecycle or a synchronization rule that callers depend on.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### A holder for a socket and a lock

```python
class LockableSocket:
    socket: socket.Socket
    lock: threading.Lock
```

## Verify the Change

Through a real caller, compare what happens on success and failure. If the wrapper is relied on for concurrent use or cleanup, verify the synchronization and release behavior explicitly.
