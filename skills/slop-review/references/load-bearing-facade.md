# Load-bearing Façade

A façade can outlive the dependency it used to coordinate, keeping setup or tests that only exist to satisfy the old call path.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-load-bearing-fa%C3%A7ade)

## Recognize the Pattern

Suppose a public export function still constructs an old preview client after the preview feature was removed, and the only local assertions check that the client constructor was called. That is evidence to investigate, not proof that the setup is dead. Trace real callers, initialization order, defaults, and side effects. A supported entry point can still matter even if it delegates to one implementation.

## Decide What to Change

Remove the preview setup only after confirming that it no longer supplies required behavior. Keep the entry point if callers rely on its signature or responsibilities; a useful façade need not preserve every old dependency. Replace tests of mock wiring with tests of the current behavior when the test was protecting something useful.

## Code Example

Clients call the public `export_report` entry point. The application provides `render_csv` and formerly used a preview client. Inspection has established that preview setup no longer contributes to rendering or performs a required side effect.

### Before

```python
def export_report(report):
    new_preview_client()
    return render_csv(report)
```

### After

```python
def export_report(report):
    return render_csv(report)
```

The supported entry point is unchanged. For a one-row report, the same CSV renderer must return the same bytes or text before and after; the preview client should no longer be constructed. If initialization still registers a required callback or defaults, trace and preserve that behavior first.

## Verify the Change

Exercise the façade through a real caller and compare results, errors, and required side effects, including order where it matters. Check that the retired dependency no longer has a runtime use in scope and that the supported entry point’s behavior is still covered.
