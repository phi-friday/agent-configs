# Insanity-Driven Tests

A test covers a real scenario but locks in implementation details instead of the outcome people depend on.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-insanity-driven-tests)

## Recognize the Pattern

The source checks that a request records a metric and emits an exact log message. Ask whether the metric or message is part of an alert, audit, or operational contract. Otherwise, a harmless logging change can fail the test even when the request still works.

## Decide What to Change

Test the observable result of the request and retain separate checks for required operational signals. Keep exact wording, timing, or counts only when a consumer depends on those exact details.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### Assertions tied to request instrumentation

```python
def do_request():
    ...
    request_took_metric.observe(took_ms)
    logger.info("Request done.")


def test_request():
    do_request()
    assert request_took_metric.get_value() > 0
    assert logger.called_with(level=INFO, message="Request done.")
```

## Verify the Change

Show that a broken request outcome or required signal fails the relevant test. A behavior-preserving change to incidental instrumentation should not fail it.
