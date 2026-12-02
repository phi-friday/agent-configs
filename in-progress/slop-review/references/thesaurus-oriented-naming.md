# Thesaurus-Oriented Naming

Different words for one domain concept make readers look for a distinction that might not exist. The issue is the competing terms, not their length.

[Source case](https://ohadravid.github.io/posts/2026-11-list-of-slop/#-thesaurus-oriented-naming)

## Recognize the Pattern

Trace names through definitions, callers, and the team’s domain language. If `member` and `user` refer to the same entity, readers may spend time looking for a difference. If membership actually describes a user’s relationship with a group, keep both terms. Treat qualifiers the same way: keep one only if its contrast conveys something real.

## Decide What to Change

Use the established domain term for private names that describe the same concept. For example, rename a private `memberEmail` to `userEmail` only when there is no membership distinction. Preserve public API names, persisted keys, and configuration names unless a migration is approved.

## Code Example

The application’s domain calls the recipient a `user`. The private helper introduces `member` without representing membership; the `user` object already has an `email`.

### Before

```python
def build_notice(user):
    return f"Notice sent to {_member_email(user)}"


def _member_email(user):
    return user.email
```

### After

```python
def build_notice(user):
    return f"Notice sent to {_user_email(user)}"


def _user_email(user):
    return user.email
```

Only the terminology changes; the same user produces the same notice. If a member is a user with a specific group relationship, keep the distinction rather than renaming both to the same thing.

## Verify the Change

Check definitions, call sites, and documentation for consistent language. Run the affected checks and confirm that real distinctions and external spellings remain intact.
