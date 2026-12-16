# Rule codes

Every finding is an error: fix it, or pass a false positive with a noqa
(`noqa.md`) or a `[per-file-ignores]` entry, with the reason. The rules help a
reading audit; they do not replace it. They miss things and they misfire, so
read the checklist letter of each code too (`checklist.md`).

Languages: Py = Python, TS = TypeScript and JavaScript (`.ts`, `.tsx`, `.mts`,
`.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`; `.d.ts` files are not checked), Style =
SCSS and CSS (`.scss`, `.css`), which MNT306 and MNT308 read, and MNT001 and
MNT004 for their noqa comments.

## Suppressions and config (MNT0xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT001 | unused-noqa | Py, TS, Style | A noqa MNT code that suppressed nothing in this run, an unknown MNT code (`MNT999`), or a `[per-file-ignores]` entry that matches no file or suppresses nothing. Codes of rules that did not run because `--base` was not given (MNT104, MNT105, MNT601, MNT603, MNT701, MNT702) are not judged. |
| MNT002 | invalid-config | all | The config cannot be trusted; nothing else runs. See `configuration.md`. |
| MNT003 | syntax-error | Py, TS | A file the parser rejects. It is not checked further. |
| MNT004 | misplaced-noqa | Py, TS, Style | A noqa in a place `noqa.md` does not accept; it suppresses nothing. |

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
| MNT102 | stutter | Py, TS | A module whose name is its folder's name or starts with it: `foo/foo.ts`, `foo/foo-create.ts`. |
| MNT103 | max-lines | Py, TS | A module longer than `[max-lines] max` (1000), tests included. |
| MNT104 | small-module | Py, TS | A new module (with `--base`) whose public surface is one name or none. |
| MNT105 | single-use-module | Py, TS | A new module (with `--base`) that exactly one production module imports and no test imports. |

**MNT101.** A module and its test are one unit (`cache.py`, `test_cache.py`,
`_cache.py`; `cache.ts`, `cache.test.ts`). A sibling folder is a unit too
(`app/baz-tools/` beside `app/baz-command.ts`), and a folder and a
module of one name (`foo.ts`, `foo/`) are one; the findings sit on the
modules, so sibling folders with no module among them are not reported. Python modules whose first word is
`init`, `main`, `conftest`, `test` or a number, and `index.*` in JS/TS, are not
grouped. Fix: merge the siblings into one module, or move them into a package
named for the shared words (`foo-bar/target.ts`, `foo-bar/web-url.ts`).
Frontends often have a written threshold for grouping ("five files with one
prefix"); set it for their folders with `[[shared-prefix]]`
(`configuration.md`) and read checklist B.

**MNT102.** Name the module by its role inside the package (`foo/create.ts`).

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
`if (import.meta.main)`); JS/TS tool configs (`*.config.*`) whose only
export is the default one the tool reads; and, when a lint config in the
repository (`oxlint.config.*`, `.oxlintrc*`, `eslint.config.*`, `.eslintrc*`)
turns on `react/no-multi-comp`, a `.tsx` or `.jsx` module that exports a
component (a PascalCase or default export): one component per file leaves it
nowhere to go. The finding sits on the one
public definition, or on the first statement when there is none. Fix: move the
code into the module that owns it. A test that mocks the module whole
(`vi.mock`) is no reason to keep it: when the owner is not the module under
test, the test replaces only that name (`importOriginal` in Vitest,
`jest.requireActual` in Jest). Keep a one-name module when it is a role
module for one leaf (a command, a group catalog) or owns one concept used by
several packages; say so in a noqa. Of the files `[files] tests` matches, only
test modules (`test_*.py`, `*_test.py`, `conftest.py`, `*.test.*`, `*.spec.*`)
are skipped; a helper beside them is checked like any module.

**MNT105.** Checklist B: a helper module that only one module imports, and
that has no tests of its own, merges into that module. Imports are resolved as
for MNT201, type-only and dynamic ones included; a module importing it twice
counts once. A module mock (`vi.mock`, `vi.doMock`, `jest.mock`,
`jest.doMock`, `jest.unstable_mockModule`, `mock.module` from `bun:test`)
counts as an import, so the test that mocks a module is one of its users:
moved into its importer, the code could no longer be mocked. Not checked:
what MNT104 leaves out (package markers, entry scripts, tool configs) and a TS
module with `export *`; a module whose one
importer is a package marker (`__init__.py`, `index.*`), which re-exports it
to users the script cannot see; and, under `react/no-multi-comp`, a component
module whose importer exports a component too (a component module imported by
a module without one is still reported). A helper among `[files] tests` counts too: when
one test module is its only importer, it merges into that test. A production module
whose only importer is a test is not reported. The finding sits where MNT104's
does. Fix: move the code into the importer. Keep it, with a noqa, when the
project keeps one role per file by a written convention no lint rule states,
or when the module owns a concept the importer only uses.

## Dependencies (MNT2xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT201 | layer-boundary | Py, TS | An import whose target is in a layer the importer's layer may not import (`[layers.*]`). |
| MNT202 | import-private-name | Py | `import a.pkg._mod` (or `from a.pkg._mod import x`) from outside a `pkg` directory. |
| MNT203 | copied-library-value | Py | A string, or the text of an f-string, equal to a string constant of a library the file imports. |

**MNT201.** Move the shared type or value down into a layer both may import,
or invert the dependency through a parameter. Test files and
`composition-roots` are not checked. Never add a module to
`composition-roots` to silence a finding.

**MNT202.** Import what the package offers through its public module (its
facade). The package is the segments between the top-level package and the
first `_private` segment; a private module right under the top-level package
is not checked. Third-party private modules count too: import their public
API, or pin the reason in a noqa when the library offers no public path.

**MNT203.** A value a library owns (a URI scheme, a metadata key, a tool
name) changes with the library; a copy does not, and nothing fails until the
two disagree at run time. Read: the module-level string constants of each
module the file imports, and of every module directly inside an imported
package, since a package often keeps its values in private modules beside
`__init__.py`. A constant shorter than 6 characters or made of letters only
(`response`) is too common to count. Libraries are read from the `.venv`
beside the repository root or beside a folder's `pyproject.toml` (uv's default
place); a file reads the nearest one. Without a `.venv` the rule reports
nothing. Test files and TypeScript are not checked. Fix: import the constant.
When it is private (`_NAME`), get the value through the library's public API
(the function that builds or parses it), or say in a noqa why the copy is
safe. A module that must keep the value as it was, such as a data migration
that reads rows written under it, goes in `[per-file-ignores]` with that
reason.

## Declarations and placement (MNT3xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT301 | duplicate-declaration | Py, TS | A module-level name declared in two modules of the same language, tests included. |
| MNT302 | class-location | Py, TS | A public class whose direct base matches `[[class-location]] extends`, in the wrong file. |
| MNT303 | banned-api | Py, TS | A use of a `[[banned-api]]` name outside its `allow` files. |
| MNT304 | duplicate-shape | Py, TS | Different names for the same value, function or type shape, or an inline copy of a named shape. |
| MNT305 | function-location | Py, TS | A module-level function whose name matches `[[function-location]] names`, in the wrong file. |
| MNT306 | duplicate-css-value | Style | A value written in two or more declarations of the repository's style sheets, or a copy of a value a `$variable` or custom property holds. |
| MNT307 | duplicate-api-call | Py, TS | The same HTTP request (method and path) sent from two or more modules of the same language. |
| MNT308 | sass-variable-in-custom-property | Style | In SCSS, a custom property whose value holds a `$variable` or `module.$variable` outside `#{}`. |

**MNT301.** Checked names: Python `class`, `def`, `type` aliases, and
assignments to `UPPER_SNAKE`, `PascalCase` or a `lambda`; TypeScript
`UPPER_SNAKE` and PascalCase constants, functions, function-valued bindings,
types, interfaces, classes and enums. Other bindings are compared only against
those. `main` in an entry script (see MNT104) is not checked: every script
names its own. Names are compared only within one program: two files are in
one when both import one module, or one file imports both, directly or through
other modules. An app and a CLI beside it that never import each other may
repeat a name, even when their build files share a module. A file that imports
no repository file and that nothing imports is compared with every module.
Decide whether the two are one concept (keep one in the owning module and
import it) or two (rename both so each states its meaning). Before renaming,
search the repository for the new name: when another module already declares
it, MNT301 reports the new name too. Known noise: a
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

Functions are also compared with their literal values left out, including
values read from constants and the text of f-strings and templates. Two that
match then, but not as written, are reported with the values that differ:
keep one function and pass the values in. Literals and constants that are
structure must still match: keys (`{ "foo-id": id }`, `row["foo"]`,
`{ [FOO]: id }`); cases a parameter is tested for (`state === "foo"`,
`name.endsWith(SUFFIX)`, `case Kind.Foo:`) and what such a case returns,
since two functions with other cases or results are two lookup tables; and
anything in a Python decorator, which names the key the function is
registered under. A key or case named by a constant reads as the constant's
value. A result checked against a literal (`result.kind === "foo"`) is still
a value.

Not compared without their literals: type guards, which exist for the type
they narrow to (as for MNT401); functions without parameters that return one
expression of names, literals and calls
(`() => ({ name: "foo", scopes: ["read"] })`), which are tables like
constants; functions under 12 syntax nodes once their literals are left out
(`["foo", "bar"].includes(value)`); functions in test modules
(`test_*.py`, `*_test.py`, `conftest.py`, `*.test.*`, `*.spec.*`; fixtures and
helpers beside them are compared); and constants and types, where one table
per mode or environment is normal. Two functions whose whole body is one call
of names and literals, or of choices between them
(`click(screen.getByRole("button", { name: "Open" }))`; a JSX element such as
`<Layout title="Foo" />` calls its component), are reported only when they
share a value and pass the same text. When they share nothing, or pass another
address, label or message, each is one use of the function it calls, whatever
method or schema they also pass.

Functions are also compared with three things left out of their bodies: reads
of their own parameters, fixed values (a module-level or builtin name, or a
property or template of one, such as `Kind.Foo`, but not a callee or a key),
and literals. Their parameter lists are ignored. When two then match and, at
some places, one reads a parameter where the other has a value, both are
reported: one is the other called with those values. Every other value must be
the same in both, and each parameter must line up with the same thing in the
other function everywhere it is read. The functions left out above are left
out here too, and two functions that each make one call are not compared this
way.

Not compared: classes, shapes under 12 syntax nodes as written (literals
count twice, and a regex one more per four characters of its pattern, so a
40-character pattern is compared on its own; a bare alias or
`z.string().min(1)` is too small), tests against production, and same-name
pairs (MNT301). Module-specific values such as `__file__` and `import.meta`
differ per file.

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

**MNT306.** Reads the style sheets that are checked and are not tests. Compared:
each call of a function that states a value (`calc`, `cubic-bezier`, `rgb`,
`color-mix`, `repeat`; not `var`, `env` or `url`), and the whole declaration
value when it holds such a call. Both need a number or hex color and a size of
at least 6, counted as in MNT304: a number or hex color counts two, a name,
`$variable` or operator one, punctuation nothing. So `calc(1.25 / 0.875)` is
compared and `scale(0.95)`, `minmax(0, 1fr)`, `#fff` and padding shorthands
are not. Spacing does not matter; comments are skipped, `//` only in SCSS. A
reported value covers the smaller ones inside it on the same declaration.
When a `$variable` or custom property (`--name`) holds the value as its whole
value, that declaration is the owner and the others are told to use it.
Fix: declare the value once (a `$variable`, or a custom property on `:root`)
and use the name. Not for a value that reads `var()`: a custom property takes
the `var()` from where the property is declared, so one on `:root` ignores a
`--foo` that a component scope sets again. The script never points such a
value to a custom property. In SCSS use a `$variable`, which Sass substitutes
at each use; in CSS use a custom property only when every copy is in the scope
that declares it, otherwise keep the copies and say why in a noqa. To pass a
`$variable` into a custom property, interpolate it (MNT308). A custom
property's name must pass the repository's style
lint as well: stylelint-config-standard's `custom-property-pattern` accepts
kebab-case only, in declarations and in `var()`, so Tailwind v4's theme names
(`--text-sm--line-height`) fail it. In SCSS a `$variable` avoids the question;
in CSS pick a kebab-case name, or ask before changing the lint config. When two values only look alike today, keep both and say
why in a noqa: `// noqa: MNT306 -- reason` in SCSS, `/* noqa: MNT306 --
reason */` in CSS, at the end of a line of the declaration (`noqa.md`).

**MNT307.** A call of a method named `get`, `post`, `put`, `patch` or
`delete` whose first argument is a string literal starting with `/` (a TS
template without `${}` counts) is a request. The query (`?limit=5`) is dropped
before comparing. Not compared: a path of one segment (`/health`), a path with
`:id` or `{id}`, a call that also passes an inline function (a route such as
`app.get("/x", () => ...)`, or an `http.get` mock), a Python decorator
(`@router.get("/x")`), and requests in test modules that `[files] tests`
matches; a helper there is checked. Each copy parses the response on its own, so a change to the
endpoint has to find every one. Fix: put the request and its response parsing
in one function, in the module that owns that API's calls, and call it.
Known false positive: an Express or Hono route whose handler is a name
(`router.get("/a/b", handler)`) looks like a request.

**MNT308.** Sass copies a custom property's value as written and evaluates
only `#{}` in it, so `--foo: bar.$baz;` puts the text `bar.$baz` into the CSS
and every `var(--foo)` reads that text. Neither Sass nor stylelint reports it.
Reads the checked SCSS files that are not tests. Fix: interpolate,
`--foo: #{bar.$baz};`, or `calc(#{$bar} * 2)` inside a function.

## Functions (MNT4xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT401 | thin-wrapper | Py, TS | A named function whose whole body returns its argument unchanged, one property read, one comparison, or one call that passes on only its own parameters, their attributes or spreads of them. |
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
init)`), an injection default that binds the global at each call. Nor a
function whose call passes a value it does not take: a literal, a name from
outside the function, or a property of one (`foo(BAR_ID, "user", extra)`). It
binds that value, as `functools.partial` does, so its callers need not repeat
it. TS has no `partial`: a function that makes the call binds the same way and
needs no spread around the call (`(extra) => foo(BAR_ID, "user", extra)`). The
object a method is called on is what the function calls, not a value it
passes: `DECODER.decode(data)` binds nothing and is reported. Fix: call the
target at each call site, and move the reason the name carried into a comment
there or onto a constant. Keep, with a noqa: injection defaults that bind a
process API, or a global not reached through `globalThis`, and a function
that names a contract several modules share.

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
| MNT503 | suppression-without-reason | TS | An `oxlint-disable` or `eslint-disable` comment (`-next-line`, `-line` or a block) with nothing after ` -- ` and no comment, other than a directive, ending on the line above it. |

**MNT501.** Narrow with a check (`isinstance`, a type predicate, a schema
parse), or fix the declared type. `sqlalchemy.cast` and other same-named calls
are not `typing.cast`. Not reported: `Any` and `: any` annotations and
narrowing assertions (`value as Foo`); the repository's linter (ruff ANN401,
oxlint `no-explicit-any`, `typescript/no-unsafe-type-assertion`) owns those,
and checklist G lists the ones on parsed text for reading. A repository whose
linter already reports these bypasses under its own code can turn MNT501 off
with `[rules] ignore`.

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

**MNT503.** Checklist G: a suppression states its reason. Write it in the
directive, after ` -- `:
`// oxlint-disable-next-line no-console -- the logger owns the console`. A
comment on the line above counts too, unless it is a directive itself
(`@ts-expect-error`, another disable). Python's `# type: ignore` and
`# pyrefly: ignore` are MNT501 with or without a reason; `# noqa` for ruff or
flake8 is not checked.

## Schema (MNT6xx, off by default)

Turn on with `[rules] extend-select`. They read SQLAlchemy and Alembic code;
see `frameworks/sqlalchemy.md` and `frameworks/alembic.md`.

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT601 | new-table | Py | With `--base`: a class whose string `__tablename__` no Python file of the base commit declares (a rename is a new table). |
| MNT602 | unused-column | Py | A `Mapped[...]` column no code reads. With `--base`, only columns on changed lines. |
| MNT603 | multiple-revisions | Py | With `--base`: two or more new Alembic revision modules; one finding on each `revision = ...` line. |

**MNT602.** A read is a Python attribute read or a JS/TS `.name` property read
anywhere in the repository. Not reads: assignment, deletion or loop targets;
copying into a same-named field (`x=row.x`, `{"x": row.x}`); inside the module
that declares the column, anything but `self.x` and `cls.x`; reads in test
files, in files `[files] include` and `exclude` leave out, and in the files
`[alembic] version-locations` matches. Indirect reads (`model_validate`, serializers) are
invisible: confirm before deleting a column, and ask the user.

**MNT601, MNT603.** Each is a question for the user unless the change states
why the table or the extra revision is needed.

**MNT601.** The base's names come from its `__tablename__ = "..."` lines in
the files the config checks, so a renamed class, an edited header comment or
a table moved to another module is not new. A computed `__tablename__` (a
name, an f-string) falls back to the lines: the module is new, or its class
header or `__tablename__` line changed.

## Removal (MNT7xx)

| Code | Name | Lang | Reports |
| --- | --- | --- | --- |
| MNT701 | removed-text-assertion | Py, TS | With `--base`: a test asserting that a text is absent, when a non-test file held the text at the base and no file holds it now outside such assertions; or a Python test asserting a 404 for a path whose route the change removed. |
| MNT702 | orphaned-export | Py, TS | With `--base`: an export of a module that existed at the base, when the change removed its last production import. |

**MNT701.** Checklist I: removing a feature leaves no test that only asserts
it is gone. Code without the text cannot show it, so the assertion cannot
fail. Assertions read: a Testing Library or Playwright query by text, role
name, label, placeholder, display value, alt text, title or test id
(`queryByText("x")`, `getByRole("button", { name: "x" })`, `getByLabel("x")`)
under `.not.toBeInTheDocument()`, `.not.toBeVisible()`, `.not.toBeAttached()`,
`.toBeNull()`, `.toBeHidden()`, `.toHaveCount(0)` or `.toHaveLength(0)`; and
`.not.toHaveTextContent("x")`, `.not.toHaveText("x")`,
`.not.toContainText("x")`. Only string literals are read: not regexes or
template literals with substitutions. Every repository file counts, locale
files included, outside the `.gitignore`. Only files `[files] tests` matches
are reported (without that key MNT701 reports nothing), and
an assertion that did not change is reported too, because the change that
removed its text is what made it unable to fail. Not read: Python text
assertions, and generic containment checks (`expect(html).not.toContain("x")`,
`assert "x" not in body`), which also guard against leaks (a traceback in a
response) that never had the text in the code; the search in checklist I finds
those. A text built at run time from parts (a markdown link's label, a
template) was never in a file as written, so it is not judged. Fix: delete the
assertion; when the test checks nothing else, delete the test.

In Python, a test function that asserts `== 404` (or `status.HTTP_404_NOT_FOUND`,
`HTTPStatus.NOT_FOUND`) is read for the paths it writes: strings and f-strings
starting with `/` in its body and decorators. It is reported when one literal
segment of such a path (`/foo` in `/api/foo/{id}`) was in a changed production
file at the base and is in no production code file now. Not reported: a path
whose literal segments are all still in production code, even in another
route, and a removed part that a parametrize value fills in
(`f"/api/{resource}"`). Fix: as above.

**MNT702.** Checklist I and E: a change that removes the last production use
of a name leaves the export behind, with tests that only keep it alive. Read
with `--base`: every import of each changed or deleted file at the base, and
every import now. An export is reported when a production module imported
that name at the base, none does now, and the exporting module existed at the
base. Exports: Python `__all__`, or the module's public names without one; TS
`export` declarations and lists. A Python `import foo`, a TS `import * as foo`,
`export *` and a dynamic `import()` count as using every name. Fix: delete the export, and its
tests when only tests import it. When the module still uses the name, stop
exporting it (drop it from `__all__` or `export`; in Python without `__all__`,
add the leading underscore).
