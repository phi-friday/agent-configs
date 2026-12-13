# SQLAlchemy

Read this when the repository depends on `sqlalchemy`. It adds to
`../checklist.md` letters C, D, E and H. Paths below are examples from the
repository the rule came from; find the current shape with the commands.

## Statements and bind parameters live at module level (D)

**Rule.** A statement whose shape is fixed is a module-level name, and so is
each bind parameter. Functions execute them with a bind dict.

**Why.** A reader finds every query of a module at its top, and the same object
is compiled once. The convention is to define statements as module-level
variables wherever possible, not inside the functions that run them.
Readability and convention are the reasons, not speed.

```python
bind_foo_id = sa.bindparam("b_foo_id", type_=sa.Uuid())
bind_bar_values = sa.bindparam("b_bar_values", type_=sa.String(255), expanding=True)

stmt_select_bars_by_foo_id = sa.select(DBBar).where(DBBar.foo_id == bind_foo_id)


async def select_bars(session: AsyncSession, *, foo_id: UUID) -> list[DBBar]:
    rows = await session.scalars(stmt_select_bars_by_foo_id, {bind_foo_id.key: foo_id})
    return list(rows)
```

**Check.**

```bash
# how dominant the module-level form is in the repository
rg -c '^stmt_\w+ *[:=]' --type py . | awk -F: '{ s += $2 } END { print s }'
rg -n '^\s+.*\bsa\.(select|update|delete|insert)\(' --type py .
```

**Judge.**
- The rule covers every module that runs SQL: data access modules, seeds, CLI
  commands, workers. An older module that builds statements inside functions is
  legacy, not precedent.
- A statement may be built inside a function only when its shape depends on
  input that cannot be enumerated: a permission CTE built per call, a table
  known only at run time, free filter or sort combinations. Hoist the fixed
  part even then.
- Variations of a fixed statement derive from the module-level one
  (`.with_only_columns()`, `.where()`, `.order_by()`), or are two module-level
  statements. Values that change per call go in the bind dict.
- No call-time statement assembler (`_transition(*conditions, **values)`);
  write one fixed statement per transition.
- One question is one query: `sa.select(sa.or_(a.exists(), b.exists()))`, not
  three round trips joined with `or`.
- Aliases use `sqlalchemy.orm.aliased(Model, name="...")`, not
  `Model.__table__.alias(...)`.

**Script support.** `[[module-level-only]]` (MNT402) reports the configured
calls inside a function. `allow-args` exempts session-control SQL by its first
string argument.

```toml
[[module-level-only]]
names = ["sqlalchemy.select", "sqlalchemy.insert", "sqlalchemy.update", "sqlalchemy.delete", "sqlalchemy.bindparam", "sqlalchemy.text"]
allow-args = ["begin*", "pragma*", "set *"]
message = "build fixed statements and bind parameters once at module level"
```

The names are matched after imports are resolved, so `import sqlalchemy as sa`
and `from sqlalchemy import select` both match `sqlalchemy.select`. A
statement whose shape depends on input gets `# noqa: MNT402 -- <why>`. A
private builder that only module-level code calls, and a hybrid property's
`@x.expression`, are not reported.

## Names follow the siblings (D)

- `stmt_<verb>_<noun>[_by_<key>]` for statements,
  `bind_<name> = sa.bindparam("b_<name>", type_=...)` for bind parameters,
  `expanding=True` for `IN`. Execute with `{bind_x.key: value}`.
- Lowercase is right here even at module level: these are objects, not
  constants. Copy whatever prefix the current siblings use.

## Sessions wrap I/O only (E)

- The session context (`get_db()` or the repository's equivalent) wraps DB I/O
  only. Build rows and other pure values before opening it.
- A function pair `internal_<op>(session, *, ...)` composes inside a caller's
  transaction; the public `<op>(*, ...)` opens the session and commits. No
  other one-use wrapper whose only job is to accept or open a session.
- Consumers call the data-access facade (`api.<domain>.<op>`), never the
  implementation module.

## Tables and columns need a reader (H)

**Rule.** Each new table or column has a stated requirement and code that reads
it.

**Why.** A column that is only written costs a migration and a model field and
tells nobody anything. Every addition has to justify its cost.

**Script support.** MNT601 (new-table) reports each table a change adds; it
runs only with `--base`. MNT602 (unused-column) reports mapped columns that no
Python attribute read or JS/TS property read uses; with `--base` it shows only
the columns on changed lines. Both are off by default:

```toml
[rules]
extend-select = ["MNT601", "MNT602"]
```

**Judge.**
- A hit that only copies the value into a same-named field (`x=row.x` in a
  `from_*` or DTO) is not a read unless that field is read in turn.
- Write-only columns become log attributes; single-row pointers become managed
  config; near-identical tables become one table with a `kind` column.
- Before adding a table, look for the mechanism that already covers it (an app
  lock, a managed config, a `kind` column). Ask the user when in doubt.

## Read-only and foreign tables (C)

Tables the application only reads or deletes from (owned by another system) are
still queried through SQLAlchemy, with mapper or typed-table declarations that
are not subclasses of the application's declarative base. No raw driver SQL.
