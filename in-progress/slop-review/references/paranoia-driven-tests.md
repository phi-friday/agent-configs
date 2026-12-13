# Paranoia-Driven Tests

A test rules out something arbitrary instead of protecting a clear behavior or detecting a plausible regression.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-paranoia-driven-tests)

## Recognize the Pattern

The source’s `sum(1, 2) != 5` still passes if the function returns `4`. The check for `"boogieman"` has little value unless excluding it is a real promise. Decide what each assertion is meant to protect; invalid-input rejection can be a meaningful test when the contract requires it.

## Decide What to Change

Assert the expected result when one is defined. For the sum, that is `3`, not one arbitrarily disallowed answer. Retain meaningful negative tests, including those that prevent forbidden effects or guard known regressions. Remove an assertion only after checking what distinct coverage it provides.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### A weak negative assertion alongside input rejection

```python
def sum(a, b): ...


def test_sum():
    with pytest.raises(ValueError, match="must be a number"):
        sum("1", None)
    assert sum(1, 2) != 5
```

### An absence check without a stated contract

```python
def validate_stuff() -> str: ...


def test_validate_stuff():
    assert "boogieman" not in validate_stuff()
```

## Verify the Change

Run the affected tests with valid input and any documented rejection cases. For the sum assertion, a wrong result such as `4` should fail while the correct result passes.
