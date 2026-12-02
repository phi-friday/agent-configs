# MacGyver Class

A custom primitive combines low-level pieces without owning a clear domain operation or useful invariant.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-macgyver-class)

## Recognize the Pattern

A wrapper can look reusable while leaving callers to coordinate the real work: acquire a lock, open a resource, handle failure, and release it in the right order. That extra layer obscures who owns the lifecycle and can imply a guarantee it does not enforce. Trace a real caller through both the success and failure paths rather than judging by which components are bundled together.

Explicit ownership can be the point. A class that guarantees a transaction is rolled back on failure provides something that a class exposing a connection and a lock does not.

## Decide What to Change

Keep the abstraction if it owns a real domain or lifecycle guarantee. If callers still perform the coordination, move the coordination into the operation that owns it, or use an existing abstraction with the required guarantees. Fix a misplaced responsibility rather than turning a wrapper with no clear purpose into a reusable API.

## Code Example

The application saves a ledger entry using a shared lock and its connection’s transaction context. The private `LockedConnection` class just carries the pair; `save_entry`, not the class, coordinates the two parts.

### Before

```python
class LockedConnection:
    def __init__(self, connection, lock):
        self.connection = connection
        self.lock = lock


def save_entry(bundle, entry):
    with bundle.lock, bundle.connection.transaction():
        bundle.connection.insert_entry(entry)
```

### After

```python
def save_entry(connection, lock, entry):
    with lock, connection.transaction():
        connection.insert_entry(entry)
```

The application supplies the same connection and shared lock to both versions. The operation owns the lock and transaction lifetime without a holder class. An insert failure must still roll back and release the lock; keep a separate abstraction if it actually enforces an ownership rule callers need.

## Verify the Change

Exercise the operation through a real caller. For a transaction change, confirm successful work commits and injected failure rolls back and releases the connection. Where the abstraction coordinates concurrent use or cancellation, cover those paths as well.
