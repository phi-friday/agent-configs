# Pinching Keystrokes

Over-compressing a name saves characters but makes readers decode its meaning at each use.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-pinching-keystrokes)

## Recognize the Pattern

Read the name where it is used. An `i` in a short loop or a conventional import alias can be clear without explanation. A `d` used throughout a module with several measurements may force readers to look up what it means, which value it is, and what units it uses. Judge names by responsibility, local scope, and project convention rather than by length.

## Decide What to Change

Expand unclear shorthand to the ordinary term or the role of the value: `distanceMeters` is a useful replacement for `d` if units matter to the computation. Rename private references first. A short exported symbol or serialized key is not disposable merely because its spelling is terse.

## Code Example

An internal function converts average durations from minutes to seconds. The shorthand makes the input role and units hard to infer at the use site.

### Before

```python
import statistics as s


def mean_duration_seconds(ds):
    return s.mean(ds) * 60
```

### After

```python
import statistics


def mean_duration_seconds(durations_minutes):
    return statistics.mean(durations_minutes) * 60
```

Both versions return 120 seconds for `[1, 3]`. The longer name clarifies the unit without changing the calculation. Do not expand established aliases or rename public keyword parameters just because they are short.

## Verify the Change

Use the language’s rename or reference tooling where available to check that each use still resolves to the intended value. Run affected checks and confirm public exports, serialized keys, and configuration remain compatible.
