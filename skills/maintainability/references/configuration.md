# Configuration

A repository describes itself in one TOML file. The skill looks for
`.maintainability.toml` at the repository root, then
`.agents/.maintainability.toml`, and uses the first it finds; when both exist,
it uses the root file and says so on stderr. `--config <path>` names a file
instead. Without any file, the general rules run with their defaults.

The repository root is `git rev-parse --show-toplevel`, or the current
directory outside git. Every path in the file is a glob relative to that root
(`Bun.Glob`: `*`, `**`, `?`, `[...]`, `{a,b}`; `**/` also matches no
directory).

## What fails the config (MNT002)

Any of these stops the run before a rule runs, because rules on a config that
does not say what it means mislead:

- invalid TOML, an unknown table or key, a value of the wrong type;
- an unknown rule code, a layer name no `[layers.*]` defines, MNT002 or MNT003
  in `[rules] ignore`;
- a missing required key (`[layers.*] files`, `[[class-location]] extends`,
  `[[function-location]] names`, `[[banned-api]] names`,
  `[[module-level-only]] names`, `[[shared-prefix]] files` and
  `min-siblings`), or both or neither of `allow` and `deny` in one
  `[[class-location]]` or `[[function-location]]`;
- a glob that matches no file of the repository (typos would otherwise pass in
  silence). `[per-file-ignores]` patterns are the exception: an entry that
  matches nothing, or suppresses nothing, is MNT001;
- a file claimed by two layers;
- a ruff `target-version` newer than the skill's pinned Python
  (`scripts/orchestrator/versions.ts`): the skill has to be updated to parse
  that syntax.

## Tables

### `[files]`

| Key | Default | Meaning |
| --- | --- | --- |
| `include` | every file | Files the rules report on. The file list is `rg --files`: `.gitignore` and hidden paths are skipped. |
| `exclude` | none | Files no rule reports on (generated code, vendored bundles). Imports into them still resolve; reads in them do not count for MNT602. |
| `tests` | none | Test files. MNT201, MNT203, MNT302, MNT305, MNT306, MNT308, MNT401, MNT402 and MNT502 skip them, and MNT702 does not report their exports. MNT104, MNT105 and MNT307 skip only test modules (`test_*.py`, `*_test.py`, `conftest.py`, `*.test.*`, `*.spec.*`), not the helpers beside them, and MNT304 compares the functions of test modules only as written. MNT701 checks only them; the other rules check them. |

### `[rules]`

Turns rules on and off by code, as ruff does.

| Key | Meaning |
| --- | --- |
| `select` | Replaces the default set, including the rules a table turns on: list MNT201, MNT302, MNT303, MNT305 or MNT402 in it to keep them. |
| `extend-select` | Adds rules, usually MNT601–603. |
| `ignore` | Removes rules. |

Default set: MNT001–004, MNT101–105, MNT202, MNT203, MNT301, MNT304, MNT306–308,
MNT401, MNT501, MNT502, MNT701, MNT702. MNT201, MNT302, MNT303, MNT305 and MNT402 also run once their table is
in the file. MNT601–603
run only through `select` or `extend-select`.

MNT002 (invalid config) and MNT003 (a file that does not parse) always run,
because each means part of the repository was not checked: `select` need not
list them, and naming them in `ignore` is MNT002. To drop MNT003 for single
files (a fixture that must not parse), use `[per-file-ignores]`.

### `[per-file-ignores]`

`"<glob>" = ["MNTxxx", ...]`: the codes do not report in matching files. This
is the only way to pass MNT101–103, which have no statement to put a noqa on.
Write the reason as a TOML comment. It applies before noqa comments, so a noqa
for an ignored code is MNT001.

### `[duplicate-shape]`

`ignore-names` (default: none) excludes whole declarations from MNT304 by
name, not path. Globs are case-sensitive and match after removing leading
underscores. Use a narrow pattern only for declarations owned independently:

```toml
[duplicate-shape]
# Each leaf command owns its input options even when two sets match today.
ignore-names = ["*CommandInputSchema"]
```

This skips `_ListCommandInputSchema` as a whole, not a copy of a named
commit ID schema inside it. References to excluded constants still expand.
Other rules, including MNT301, are unaffected. Remove any MNT304 noqa that
no longer suppresses a finding (MNT001).

### `[max-lines]`

`max` (default 1000): a module with more lines fails MNT103. Lines are counted
as `rg -c ''` counts them.

### `[[shared-prefix]]`

How many sibling units a prefix group needs before MNT101 reports it, by path.
Each entry has `files` (globs) and `min-siblings` (a positive whole number),
both required. A group uses the last entry whose `files` match one of its
modules, so a broad entry goes first and narrower ones after it. A group no
entry matches needs 2. A module and its test count as one unit.

```toml
# The frontend groups one subject into a folder from five modules.
[[shared-prefix]]
files = ["src/**"]
min-siblings = 5
```

### `[layers.<name>]` and `[layer-boundary]`

MNT201 runs when at least one layer is defined.

| Key | Meaning |
| --- | --- |
| `[layers.<name>] files` | Globs of the layer's files. A file may be in one layer only. |
| `[layers.<name>] can-import` | Layers the layer may import, its own name included when it may import itself. Omitted: no limit. `[]`: only files outside every layer. |
| `[layer-boundary] unlayered-can-import` | Layers that files outside every layer may import. Omitted: no limit. |
| `[layer-boundary] composition-roots` | Files exempt from MNT201: the entry points that wire every layer. |

A target outside every layer is always allowed. Imports resolve as the
repository resolves them: Python through ruff's `src` (the root `.ruff.toml`,
`ruff.toml`, or `pyproject.toml` `[tool.ruff]`; default `[".", "src"]`) plus
relative imports, TypeScript through `Bun.resolve`, which reads `tsconfig.json`
`paths` and `package.json` `imports`. Type-only imports, re-exports and
string-literal dynamic imports count.

### `[[class-location]]`

MNT302: a public class whose direct base matches one of `extends` must be
defined in a file `allow` matches, or must not be defined in a file `deny`
matches (exactly one of the two).

- `extends` patterns are globs over the base's name after imports are
  resolved (`pydantic.BaseModel`, `react.Component`), or the name as written
  when it was not imported (`Exception`). `*Error` therefore matches
  `app.errors.AppError` and `ValueError`.
- `Base[T]` counts as `Base`. Bases that are calls, and private classes
  (`_Name`), are not checked. Only the direct base is read; deeper hierarchies
  are checklist C.

### `[[function-location]]`

MNT305: a module-level function whose name matches one of `names` must be
defined in a file `allow` matches, or must not be defined in a file `deny`
matches (exactly one of the two).

- `names` patterns are globs over the function's name, a leading `_` left
  off: `render_*` matches `render_table` and `_render_row`.
- Module-level functions are `def`, `async def`, `function` declarations and
  variables bound to a function or arrow. Methods and nested functions are not
  checked.
- Name a prefix only when the repository already keeps it to one role. Count
  where its functions are first (`rg -n 'function render|def render_'`), and
  rename the few that mean something else.

### `[[banned-api]]`

MNT303: a use of one of `names` outside the files `allow` matches (omitted:
everywhere). `message` (optional) is added to the finding.

- Names are globs over dotted names after imports are resolved: `os.environ`,
  `os.getenv`, `process.env`, `fetch`. A longer chain also matches its prefix:
  `os.environ.get(...)` is a use of `os.environ`.

### `[[module-level-only]]`

MNT402: a call to one of `names` inside a function body fails; it belongs at
module level.

| Key | Meaning |
| --- | --- |
| `names` | Dotted-name globs after imports are resolved (`sqlalchemy.select`). |
| `allow-args` | Optional globs over the call's first argument when it is a string literal, case ignored: `["BEGIN*", "PRAGMA*"]` exempts session-control SQL. |
| `message` | Optional text added to the finding. |

### `[alembic]`

`version-locations` (globs): the revision modules MNT603 counts; reads in them
do not count for MNT602. Without it,
every module that assigns both `revision` and `down_revision` counts.

## A full example

```toml
[files]
exclude = ["**/generated/**"]
tests = ["**/tests/**", "**/test_*.py", "**/conftest.py", "**/*.test.ts"]

[rules]
extend-select = ["MNT601", "MNT602", "MNT603"]

[per-file-ignores]
# Generated migrations: long and run once.
"backend/migrations/versions/**" = ["MNT103"]

[max-lines]
max = 1000

[layers.router]
files = ["backend/app/routers/**"]
can-import = ["router", "service", "model"]

[layers.service]
files = ["backend/app/services/**"]
can-import = ["service", "model"]

[layers.model]
files = ["backend/app/models/**"]
can-import = ["model"]

[layer-boundary]
unlayered-can-import = ["service", "model"]
composition-roots = ["backend/app/main.py"]

[[class-location]]
extends = ["*Error", "*Exception"]
allow = ["**/exceptions/**"]

[[class-location]]
extends = ["pydantic.BaseModel"]
deny = ["backend/app/routers/**"]

[[function-location]]
names = ["render_*"]
allow = ["backend/app/**/renderers.py"]

[[banned-api]]
names = ["os.environ", "os.getenv"]
allow = ["backend/app/settings/**"]
message = "read settings through the settings object"

[[module-level-only]]
names = ["sqlalchemy.select", "sqlalchemy.text"]
allow-args = ["BEGIN*", "PRAGMA*"]
message = "build fixed-shape statements once at module level"

[alembic]
version-locations = ["backend/migrations/versions/**"]
```
