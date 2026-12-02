# Paranoia-Driven Tests

A negative assertion can look protective while ruling out an arbitrary outcome. The issue is a lack of meaningful protection, not the use of a negative assertion.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-paranoia-driven-tests)

## Recognize the Pattern

Name the caller-visible rule and one plausible production mistake the assertion should catch. A lookup test that accepts any non-null account will still pass if the function returns the wrong account. In contrast, asserting that rejection creates no account protects a real boundary. Also check whether other tests exercise the same inputs and outcome.

## Decide What to Change

Replace weak assertions with the expected result or state. In the lookup example, assert the expected account ID rather than just a non-null result. Keep negative tests for rejected inputs, forbidden side effects, or known regressions. Remove an entire test only if it adds no distinct protection.

## Code Example

The fixture supplies `lookup`, which returns an account with an `id` when found. The contract is to return the requested account, not just any account.

### Before

```python
def test_lookup_returns_requested_account(lookup):
    assert lookup("acct-7") is not None
```

### After

```python
def test_lookup_returns_requested_account(lookup):
    assert lookup("acct-7").id == "acct-7"
```

Returning `acct-8` for `acct-7` passes the original test and fails the new one. This does not make every negative assertion suspect: a separate test that asserts no account for an unknown ID protects a different contract.

## Verify the Change

Run the affected tests. When safe in a scratch copy, introduce the plausible mistake with the fixture fixed: returning the wrong account should fail the new assertion. Confirm any relevant rejection or prohibited side effect is still covered.
