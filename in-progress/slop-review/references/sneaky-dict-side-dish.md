# Sneaky Dict Side Dish

An auxiliary map can carry important inputs or results outside the main API contract, leaving their meaning implicit.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-sneaky-dict-side-dish)

## Recognize the Pattern

Suppose a function returns a status and an `extras` map containing `retry_after`. If callers depend on the key’s type or the meaning of its absence, that map carries part of the API without expressing it. Trace keys from producer to consumer. Compare stable fields with truly dynamic data, such as plugin metadata with defined ownership and semantics for unknown keys.

## Decide What to Change

Give stable fields named parameters, a result type, or a schema; for the example, expose a named optional retry interval with explicit units and missing-value semantics. Use an adapter if callers already depend on the old representation. Keep intentional extension maps and remove a field only if it is neither used nor promised. If a field is strictly diagnostic, consider the existing telemetry path before adding it to the contract.

## Code Example

An internal result carries an optional retry interval. Callers read it by guessing a dictionary key and knowing its unit from convention.

### Before

```python
def attempt_result(status):
    return status, {"retry_after": 30} if status == 429 else {}


status, extras = attempt_result(429)
retry_seconds = extras.get("retry_after")
```

### After

```python
from dataclasses import dataclass


@dataclass(frozen=True)
class AttemptResult:
    status: int
    retry_after_seconds: int | None


def attempt_result(status: int) -> AttemptResult:
    return AttemptResult(status, 30 if status == 429 else None)


result = attempt_result(429)
retry_seconds = result.retry_after_seconds
```

Both representations give 30 seconds for status 429 and no interval for status 200. The named field makes that contract explicit. This is an internal result; keep an adapter if external callers expect the old tuple and dictionary.

## Verify the Change

Exercise affected consumers with required, optional, and intentionally unknown fields where relevant. Compare serialized or persisted representations and missing-key behavior so modeling the fields does not inadvertently change the contract.
