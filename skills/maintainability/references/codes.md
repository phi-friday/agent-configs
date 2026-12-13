# Rule codes

Every finding is an error: fix it, or pass a false positive with a noqa
(`noqa.md`) or a `[per-file-ignores]` entry, with the reason. The rules help a
reading audit; they do not replace it. They miss things and they misfire, so
read the checklist letter of each code too (`checklist.md`).

Languages: Py = Python, TS = TypeScript and JavaScript (`.ts`, `.tsx`, `.mts`,
`.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`; `.d.ts` files are not checked).

## Suppressions and config (MNT0xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT001 | unused-noqa | Py, TS | A noqa MNT code that suppressed nothing in this run, an unknown MNT code (`MNT999`), or a `[per-file-ignores]` entry that matches no file or suppresses nothing. Codes of rules that did not run because `--base` was not given (MNT104, MNT601, MNT603) are not judged. |
| MNT002 | invalid-config | all | The config cannot be trusted; nothing else runs. See `configuration.md`. |
| MNT003 | syntax-error | Py, TS | A file the parser rejects. It is not checked further. |
| MNT004 | misplaced-noqa | Py, TS | A noqa in a place `noqa.md` does not accept; it suppresses nothing. |

**MNT001.** Delete the code from the noqa, or the entry from the config. A
noqa for a rule turned off in the config is dead too.

**MNT003.** The skill parses Python and TypeScript with the versions
`scripts/orchestrator/versions.ts` pins. When the repository's ruff
`target-version` is newer than that Python, the run stops once with MNT002 on
the ruff config. Otherwise, and in
TypeScript, each file with newer syntax is MNT003. `[rules] ignore` cannot turn
MNT003 off; a file that must not parse (a fixture) goes in
`[per-file-ignores]`.

## Modules and packages (MNT1xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT101 | shared-prefix | Py, TS | Two or more sibling modules, folders counted, whose names share the first word: `detail_client.py` beside `detail_model.py`, `foo-bar-target.ts` beside `foo-bar-web-url.ts`. |
| MNT102 | stutter | Py, TS | A module whose name is its folder's name or starts with it: `issue/issue.ts`, `issue/issue-create.ts`. |
| MNT103 | max-lines | Py, TS | A module longer than `[max-lines] max` (1000), tests included. |
| MNT104 | small-module | Py, TS | A new module (with `--base`) whose public surface is one name or none. |

**MNT101.** A module and its test are one unit (`cache.py`, `test_cache.py`,
`_cache.py`; `cache.ts`, `cache.test.ts`). A sibling folder is a unit too
(`chat/ylw-dev-tools/` beside `chat/ylw-dev-command.ts`), and a folder and a
module of one name (`issue.ts`, `issue/`) are one; the findings sit on the
modules, so sibling folders with no module among them are not reported. Python modules whose first word is
`init`, `main`, `conftest`, `test` or a number, and `index.*` in JS/TS, are not
grouped. Fix: merge the siblings into one module, or move them into a package
named for the shared words (`foo-bar/target.ts`, `foo-bar/web-url.ts`).
Frontends often have a written threshold for grouping ("five files with one
prefix"); set it for their folders with `[[shared-prefix]]`
(`configuration.md`) and read checklist B.

**MNT102.** Name the module by its role inside the package (`issue/create.ts`).

**MNT103.** Split by responsibility. A test file over the limit follows its
module; when the module cannot split, split its tests by behavior inside the
module's package. Generated files go in `[per-file-ignores]`. A file that
mirrors another language's package one to one (a TS types file for a Python
package's models, which must change in the same change as each model) splits
along its source's module boundaries: a folder named for the package, one
file per source module, and an `index.ts` that re-exports them, so each
mirror still sits beside the model it follows.

**MNT104.** Python counts module-level `def`, `class`, `type` aliases and
assignments whose names do not start with `_`; TypeScript counts exported
names (`export *` is not checked). `@overload` and TS overloads of one name count once.
Not checked: `__init__.py` and `index.*`; entry scripts (`__main__.py`, a file
that starts with `#!`, a Python module with a module-level
`if __name__ == "__main__":`, a JS/TS module with a top-level
`if (import.meta.main)`); and JS/TS tool configs (`*.config.*`) whose only
export is the default one the tool reads. The finding sits on the one
public definition, or on the first statement when there is none. Fix: move the
code into the module that owns it. Keep a one-name module when it is a role
module for one leaf (a command, a group catalog) or owns one concept used by
several packages; say so in a noqa.

## Dependencies (MNT2xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT201 | layer-boundary | Py, TS | An import whose target is in a layer the importer's layer may not import (`[layers.*]`). |
| MNT202 | import-private-name | Py | `import a.pkg._mod` (or `from a.pkg._mod import x`) from outside a `pkg` directory. |

**MNT201.** Move the shared type or value down into a layer both may import,
or invert the dependency through a parameter. Test files and
`composition-roots` are not checked. Never add a module to
`composition-roots` to silence a finding.

**MNT202.** Import what the package offers through its public module (its
facade). The package is the segments between the top-level package and the
first `_private` segment; a private module right under the top-level package
is not checked. Third-party private modules count too: import their public
API, or pin the reason in a noqa when the library offers no public path.

## Declarations and placement (MNT3xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT301 | duplicate-declaration | Py, TS | A module-level name declared in two modules of the same language, tests included. |
| MNT302 | class-location | Py, TS | A public class whose direct base matches `[[class-location]] extends`, in the wrong file. |
| MNT303 | banned-api | Py, TS | A use of a `[[banned-api]]` name outside its `allow` files. |
| MNT304 | duplicate-shape | Py, TS | Different names for the same value, function or type shape, or an inline copy of a named shape. |
| MNT305 | function-location | Py, TS | A module-level function whose name matches `[[function-location]] names`, in the wrong file. |

**MNT301.** Checked names: Python `class`, `def`, `type` aliases, and
assignments to `UPPER_SNAKE`, `PascalCase` or a `lambda`; TypeScript
`UPPER_SNAKE` and PascalCase constants, functions, function-valued bindings,
types, interfaces, classes and enums. Other bindings are compared only against
those. `main` in an entry script (see MNT104) is not checked: every script
names its own. Decide whether the two are one concept (keep one in the owning module
and import it) or two (rename both so each states its meaning). Known noise: a
framework convention that every file declares the same name (file routes
exporting `Route`, migrations declaring `upgrade` and `downgrade`); pass
those folders with `[per-file-ignores]` and say
which convention it is. Test files are not noise: two tests that each declare
the same constant or helper should share it from the package's fixtures
module (`conftest.py`, `fixtures.ts`; checklist C).
A test value that shares a production name, such as the repository root a
test derives on its own to check the code's result, is a second concept: do
not import the production value, since the test would then compare the code
with itself. Rename the test's name to say it is the expectation
(`EXPECTED_REPO_ROOT`).

**MNT304.** Compares module-level declarations within one language: Python
single-name assignments, `type` aliases, functions and lambdas (not dunders);
TS `const` values, functions, type aliases and interfaces. It also checks
expressions inside them against those declarations. A named schema copied
twice in one statement produces one finding at the first copy. A reported
outer copy covers its contents. Two inline expressions with no matching
module-level declaration are not compared in general.

One TS exception: two functions or callbacks can share a string conversion
even if only one validates its input first. The rule compares a final sequence
of at least two strict string checks that return string literals and pass
other inputs through unchanged. It recognizes early returns and a final
ternary in a block body. Share the conversion, not the surrounding validation.

The rule expands constant references through imports (including `ns.NAME`),
not calls to different functions. It compares numbers by value, simple object
and dict keys and Python call keywords in key order, and TS union and
intersection members without regard to order. Parameter names can differ:
`name => name.trim()` matches `value => value.trim()`. Property names still
matter. Value comparisons omit type annotations and TS assertions.

Not compared: classes, shapes under 12 syntax nodes as written (literals
count twice; a bare alias or `z.string().min(1)` is too small), tests against
production, and same-name pairs (MNT301). Module-specific values such as
`__file__` and `import.meta` differ per file.

When the copies must change together, import the owning declaration. Move
a shared test value to the package's fixtures module. When policies only
look alike today, keep both and explain the distinction in a noqa. For a
family of independently owned declarations, see `[duplicate-shape]` in
`configuration.md`. For migrations that freeze values, use
`[per-file-ignores]` as for MNT301.

**MNT302.** Move the class to the owning place (`configuration.md`
`[[class-location]]` for how bases match).

**MNT303.** Go through the owner the config names (a settings object, an HTTP
client). Also reports the prefix of a longer chain (`os.environ.get`).

**MNT305.** Move the function to the file that owns its role
(`configuration.md` `[[function-location]]` for how names match). When the
name means another role than the table's, such as a `render*` that fills a
template instead of drawing output, rename it: one name, one meaning
(checklist D).

## Functions (MNT4xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT401 | thin-wrapper | Py, TS | A named function whose whole body returns its argument unchanged, one property read, one comparison, or one call whose callee and arguments are names, literals, attribute reads or spreads. |
| MNT402 | module-level-only | Py, TS | A call to a `[[module-level-only]]` name inside a function body. |

**MNT401.** Not checked: dunders, `from_*` and TS `fromX` factories, decorated
functions (except `staticmethod`, `classmethod`), Protocol members,
constructors, accessors and inline callbacks; type guards (TS `value is T` and
`asserts value is T`, Python `TypeIs` and `TypeGuard`), because a type narrows
only through a function; in Python a function a `Depends(...)` names, unless it
returns its own argument. Also not checked: a function no other module can
reach (TS: not exported; Python: nested, or `_private` at module level) that
its scope never calls and passes by reference two or more times, as a listener
added and later removed is, because the uses need one identity; and in TS a
function whose call or read starts at `globalThis` (`globalThis.fetch(input,
init)`), an injection default that binds the global at each call. Fix: call
the target at each call site, and move the reason the name carried into a
comment there or onto a constant. Keep, with a noqa: injection defaults that
bind a process API, or a global not reached through `globalThis`, and a
function that names a contract several modules share.

**MNT402.** Build the value once at module level. A call whose shape depends
on input that cannot be enumerated stays, with a noqa that says which input.
Not checked: a private module-level function (Python `_name`, TypeScript not
exported) that only import-time code calls, and a hybrid property's SQL side
(`@x.expression`, `@x.inplace.expression`, `@x.update_expression`). A public
builder that only import-time code calls still gets a line noqa: the script
cannot see the callers in other files.

## Types (MNT5xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT501 | type-bypass | Py, TS | Python `typing.cast`, `# type: ignore`, `# pyrefly: ignore`; TypeScript `as any`, `<any>`, `as unknown as T`, `as any as T`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`. |
| MNT502 | error-message-comparison | Py, TS | In a `catch` or `except` block, the caught error's text compared, matched by a string method or regex, looked up in a set or map, or switched on. |

**MNT501.** Narrow with a check (`isinstance`, a type predicate, a schema
parse), or fix the declared type. `sqlalchemy.cast` and other same-named calls
are not `typing.cast`. Not reported: `Any` and `: any` annotations and
narrowing assertions (`value as Foo`); the repository's linter (ruff ANN401,
oxlint `no-explicit-any`, `typescript/no-unsafe-type-assertion`) owns those. A
repository whose linter already reports these bypasses under its own code can
turn MNT501 off with `[rules] ignore`.

**MNT502.** Branch on the error's class (`instanceof`, `except NotFound`) or
on a code field it carries; an error your code raises gets one. The text is
TypeScript `error.message`, Python `str(exc)`, `exc.args[...]` and
`exc.message`, also after `.toLowerCase()`, `.lower()` and the like. Logging,
returning or re-raising the text is not reported, nor is a test checking the
message it expects. Not seen: an error read
outside its `catch` block (a promise `.catch(error => ...)` callback, an error
passed to another function, an `error.message` field of a response); the
search in checklist G finds those. Keep, with a noqa that names the library:
an error whose library offers neither a class nor a code.

## Schema (MNT6xx, off by default)

Turn on with `[rules] extend-select`. They read SQLAlchemy and Alembic code;
see `frameworks/sqlalchemy.md` and `frameworks/alembic.md`.

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT601 | new-table | Py | With `--base`: a class with `__tablename__` whose `__tablename__` line or class header changed (a rename is a new table). |
| MNT602 | unused-column | Py | A `Mapped[...]` column no code reads. With `--base`, only columns on changed lines. |
| MNT603 | multiple-revisions | Py | With `--base`: two or more new Alembic revision modules; one finding on each `revision = ...` line. |

**MNT602.** A read is a Python attribute read or a JS/TS `.name` property read
anywhere in the repository. Not reads: assignment, deletion or loop targets;
copying into a same-named field (`x=row.x`, `{"x": row.x}`); inside the module
that declares the column, anything but `self.x` and `cls.x`; reads in test
files and in the files `[alembic] version-locations` matches. Indirect reads (`model_validate`, serializers) are
invisible: confirm before deleting a column, and ask the user.

**MNT601, MNT603.** Each is a question for the user unless the change states
why the table or the extra revision is needed.
