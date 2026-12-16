# Python

Language details for `checklist.md`. Frameworks have their own files in
`frameworks/`.

## How the script reads Python

- The engine is the standard library `ast`, on the free-threaded Python that
  the skill pins (`scripts/orchestrator/versions.ts`) and `uv` provides (`uv`
  downloads it on first use). It
  runs with `--no-project --no-config`, so uv reads and creates nothing in the
  repository; no virtual environment of the repository is needed. MNT203 reads
  the source of installed libraries from the repository's `.venv` when there is
  one, and reports nothing without it.
- Syntax newer than that Python cannot be parsed. A ruff `target-version`
  above it fails the config (MNT002) instead of failing every file.
- Imports resolve through ruff's `src` (the root `.ruff.toml`, `ruff.toml` or
  `pyproject.toml` `[tool.ruff]`; default `[".", "src"]`), relative imports, and
  the parent of the top-level package a file belongs to. Imports of packages
  outside the repository resolve to nothing and are not layer-checked.
- Names resolve through the file's imports: `import sqlalchemy as sa` makes
  `sa.select` the name `sqlalchemy.select`. A name that was not imported stays
  as written.

## Repository settings

- ruff: `external = ["MNT"]` under `[lint]`, so our noqa codes are not RUF102.
- A repository whose own linter already reports `cast` and `type: ignore`
  under its own code (a flake8 plugin, for example) can keep both or turn one
  off: `[rules] ignore = ["MNT501"]`.

## Conventions by letter

### B. Modules and packages

- `_module.py` is private to its package and reached through the package's
  public module (MNT202 reports imports from outside). A module others import
  directly has no underscore.
- When the repository declares `__all__`, every module declares it, with
  `__all__: list[str] = []` for a module without a public surface; a new or
  moved module keeps the facade's `__all__` in step.
- `__init__.py` is a facade, not a place for logic; MNT101 and MNT104 skip it.

```bash
# modules without __all__, when the siblings declare it (set dir)
dir=backend/app/services; rg --files-without-match '^__all__' "$dir" --type py
# imports of another package's private module
rg -n '^(from|import) \S*\._[a-z]' --type py .
```

### C. Placement

- Exceptions live in the exceptions package and inherit the repository's base
  error; the name says the domain and the condition.
- Test fixtures shared by several test files live in the nearest
  `conftest.py`; a helper copied into two test files moves there.

### D. Declaration style

- Shared immutable values: `UPPER_SNAKE_CASE: Final = ...` in the owning
  constants module. A value used by one module is `_private` there.
- Objects built once (compiled patterns, SQL statements) are lowercase
  module-level names when the siblings do so (`stmt_*`, `bind_*`).
- Conversion is a `from_*` classmethod on the target model.

### E. Wrappers

- `@overload` stubs, `@property` that computes something, and dependency
  providers that inject what an endpoint cannot declare are not wrappers.
- Tests do not reach private helpers through `# noqa: SLF001`; test the public
  path.

### G. Types

- Narrow with `isinstance`, `TypeIs`/`TypeGuard` predicates or a schema parse,
  not `typing.cast`.
- Classify failures by exception type or a typed field, never by
  `str(exc)` contents.

```bash
# message-text branching
rg -n 'in str\((e|exc|error)\)|str\((e|exc|error)\)\.(startswith|endswith)' --type py .
```
