# Validate, Don’t Parse

Code prepares a value for a required invariant, but consumers recheck it because the guarantee does not travel with the value.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-validate-dont-parse)

## Recognize the Pattern

Follow the value from every producer to the consumer that needs the invariant. If an internal producer already constructs positive IDs and the values cannot change, each consumer testing positivity may be redundant. However, a route that accepts arbitrary IDs from a request must still reject invalid input. Also look for alternate constructors and mutation between validation and use.

## Decide What to Change

Remove a repeat check when construction and local flow already guarantee the property. If several consumers depend on it, enforce the invariant at parsing or construction and carry it in an immutable value or a type that controls construction. Keep validation wherever the guarantee does not hold. Do not replace rejection with silent normalization unless the contract explicitly requires it.

## Code Example

A request supplies a user ID as text. Downstream lookup code needs a positive integer.

### Before

```python
def parse_user_id(raw: str) -> int:
    value = int(raw)
    if value <= 0:
        raise ValueError("user ID must be positive")
    return value


def lookup_key(user_id: int) -> str:
    if user_id <= 0:
        raise ValueError("user ID must be positive")
    return f"user:{user_id}"
```

### After

```python
from dataclasses import dataclass


@dataclass(frozen=True)
class UserId:
    value: int

    def __post_init__(self) -> None:
        if type(self.value) is not int or self.value <= 0:
            raise ValueError("user ID must be positive")


def parse_user_id(raw: str) -> UserId:
    return UserId(int(raw))


def lookup_key(user_id: UserId) -> str:
    return f"user:{user_id.value}"
```

`lookup_key(parse_user_id("7"))` still yields `"user:7"`. Malformed and nonpositive input is still rejected. The constructor checks the invariant once even when called directly, so consumers need not repeat it. If the whole flow already guarantees the property locally, deleting a redundant check may be enough without adding a type.

## Verify the Change

Exercise valid requests and malformed requests through the boundary. If callers rely on a new validated value, check that other construction paths and mutation cannot bypass its invariant, and that invalid input still yields the expected error.
