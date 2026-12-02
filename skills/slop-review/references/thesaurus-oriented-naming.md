# Thesaurus-Oriented Naming

Several words for the same concept, or qualifiers without a meaningful contrast, make readers infer distinctions that do not exist.

[Source case in Ohad Ravid’s *The Big List of Slop*](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-thesaurus-oriented-naming)

## Recognize the Pattern

The source prefers `connect` and `Connection` over synonyms when all callers mean the same thing. It considers `connect_mid` and `MiddleConnection` only for a real connection variant. Trace the codebase’s definitions and calls before concluding two labels mean the same thing.

## Decide What to Change

Use the established domain term for one concept. Keep a qualifier when callers need it to distinguish two real behaviors or roles. Preserve public names, stored keys, and configuration unless a migration is approved.

## Code Example

Code excerpts from the linked case, in the order they appear in the article.

### The ordinary term

```python
def connect(source, dest) -> Connection: ...
```

### A qualifier for a real distinction

```python
def connect_mid(source, dest) -> MiddleConnection: ...
```

## Verify the Change

Check that definitions, call sites, and docs use consistent words, distinct concepts remain distinct, and no external spelling changed unintentionally.
