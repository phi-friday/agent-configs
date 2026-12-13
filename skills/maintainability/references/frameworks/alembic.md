# Alembic

Read this when the repository depends on `alembic`. It adds to
`../checklist.md` letter H.

## One revision per change (H)

**Rule.** A change or feature adds one revision, with sequential steps inside
it. When a branch adds several, merge them or ask.

**Why.** Each revision is a permanent node in the migration graph. A feature
split over several revisions makes the graph longer, the tests slower, and the
order harder to read, and nothing is gained before the code is deployed.

**Script support.** MNT603 (multiple-revisions) counts the revision modules a
change adds, with `--base`. It is off by default:

```toml
[rules]
extend-select = ["MNT603"]

[alembic]
version-locations = ["migrations/versions/**"]

[per-file-ignores]
# Generated migrations can be long, and each freezes its own copy of the names
# and values it uses: the size and duplicate rules do not apply to them.
"migrations/versions/**" = ["MNT103", "MNT301", "MNT304"]
```

Without `version-locations`, every module that assigns both `revision` and
`down_revision` counts. MNT603 reports every new revision, so when more than
one is justified, each gets `# noqa: MNT603 -- <why>` on its own
`revision = ...` line.

**Check.**

```bash
# revisions the branch adds, untracked files included ($base as ../checklist.md defines it)
git diff --name-only --diff-filter=A "$base" -- '**/versions/*.py'
git ls-files --others --exclude-standard -- '**/versions/*.py'
```

## Order and types (H)

- The file name date, the `Create Date` docstring, and the graph order agree.
  After a rebase that re-parents a revision, rename it so the order still holds.
- Columns use the same dialect-neutral types the ORM models use. A migration
  that picks a dialect-only type because older migrations did is not following
  precedent; it diverges from the models.
- Read the repository's migration guide (`AGENTS.md` next to the versions
  folder, if any) before writing one.
