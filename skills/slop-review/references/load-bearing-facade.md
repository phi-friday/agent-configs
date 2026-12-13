# Load-bearing Façade

A façade can outlive a dependency it once coordinated, preserving old setup and tests even after the reason for the setup is gone.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-load-bearing-fa%C3%A7ade)

## Recognize the Pattern

The source starts with `get_foo` constructing a `Bar` and starting a `Foo`. After the model changes from `Bar` to `Baz`, old setup and tests still mention `Bar`. Those references are not proof that callers still need it. Trace defaults, `with_timeout`, initialization order, and observable side effects.

## Decide What to Change

Keep the façade if it provides a supported entry point or required coordination. Remove old `Bar` setup only after showing that it no longer serves that contract. Replace tests of obsolete wiring with assertions about behavior a caller actually needs, such as getting a started `Foo`.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### The original façade

```python
class Bar: ...


class Foo:
    bar: Bar


def make_bar() -> Bar: ...
def make_foo(bar: Bar) -> Foo: ...


# `get_foo` is a facade.
def get_foo() -> Foo:
    bar = make_bar()
    bar = bar.with_timeout(1)
    foo = make_foo(bar)
    foo.start()
    return foo
```

### The dependency changes

```diff
 class Foo:
-    bar: Bar
+    baz: Baz
```

### A test that still depends on the old wiring

```python
def test_make_foo():
    bar = make_bar()
    assert make_foo(bar) is not None
```

## Verify the Change

Call the supported entry point and compare results, errors, and lifecycle behavior. Verify that the retired setup no longer has a runtime use and that caller behavior still has test coverage.
