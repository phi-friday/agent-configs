# Insanity-Driven Tests

A real scenario can have a brittle test when it freezes implementation mechanics instead of protecting the behavior that makes the scenario important.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-insanity-driven-tests)

## Recognize the Pattern

Consider a test for recovering from a transient upload failure. That scenario matters, but requiring a private helper to run exactly twice can tie the test to one implementation. Identify a behavior-preserving change the test would reject. Before treating logs, counters, or ordering as incidental, check whether an alert, audit consumer, SLO, or protocol actually depends on them.

## Decide What to Change

Assert the observable outcome instead. Model a transient failure and verify that the upload becomes available through its public interface. Keep exact order, counts, and wording only when that exact detail is part of the contract; for example, keep a log assertion when an alert matches that message exactly.

## Code Example

The `uploader` fixture is configured so that the first send fails transiently. The contract is that uploaded bytes become readable after recovery; neither the private sender nor its call count is part of that contract.

### Before

```python
from unittest.mock import patch


def test_upload_recovers(uploader):
    with patch.object(uploader, "_send_once", wraps=uploader._send_once) as send:
        uploader.upload("report.txt", b"hello")
    assert send.call_count == 2
```

### After

```python
def test_upload_recovers(uploader):
    uploader.upload("report.txt", b"hello")
    assert uploader.read("report.txt") == b"hello"
```

Two sends with no stored data pass the original assertion. The revised test catches the lost upload and still passes if retrying moves into a transport layer. Keep a call count or log assertion if a documented protocol or alert depends on that exact detail.

## Verify the Change

Confirm the test fails if the observable outcome or required signal breaks. In a safe scratch check, switch to an equivalent private helper without changing behavior and confirm the test still passes.
