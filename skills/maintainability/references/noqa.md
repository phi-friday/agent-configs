# Writing a noqa

A finding is fixed, or, when it is a false positive, passed with a noqa comment
that names its code. This file says where the comment goes so that it never
changes what the repository's other tools (ruff, oxlint, oxfmt, the type
checker) read.

## The rule

Put our noqa **at the end of a line of the statement that has the finding**,
and make it **the last piece of that comment**. Never put it on a line of its
own. A reason after ` -- ` is optional; write one.

```text
# noqa: MNT401 -- <why this is not a thin wrapper>     (Python)
// noqa: MNT401 -- <why this is not a thin wrapper>    (TypeScript)
```

- The comment counts anywhere in the lines of the smallest statement around the
  finding, so a formatter that splits a long statement and moves the comment to
  another of its lines does not break it.
- For a function, class, `if`, `for` and other compound statements, only the
  header counts: from the first line (decorators included) to the line where
  the body opens. A noqa inside the body never covers the header. A TS arrow
  function with an expression body has no body statement: all its lines count.
- Only comment tokens count. `noqa` inside a string is ignored.
- A noqa without codes (`# noqa`) suppresses nothing of ours. Codes of other
  tools may share the list (`# noqa: F401, MNT201`); only MNT codes are read.
- A noqa whose MNT code suppressed nothing in this run is MNT001
  (unused-noqa). A noqa in a place this file does not accept is MNT004
  (misplaced-noqa) and suppresses nothing.
- Findings about a file's name or size (MNT101, MNT102, MNT103) have no
  statement; pass them with `[per-file-ignores]` in the config instead, with
  the reason in a TOML comment. Every other finding sits on a statement and
  takes a noqa there, even when a file has several. `[per-file-ignores]` for
  those codes is only for a whole folder that follows one convention
  (generated code, migrations, file routes).

## Python

```python
# basic
from app.routers.user import router  # noqa: MNT201 -- the app factory wires every router

# another tool's noqa on the line: one list
from app.routers.user import router  # noqa: F401, MNT201 -- re-exported for the app factory

# after `# type: ignore[...]` or `# fmt: skip`: a separate `#` piece
value = cast(Any, raw)  # type: ignore[assignment]  # noqa: MNT501 -- untyped SDK response


# a function or class: the end of the header line (ruff format keeps it there)
def first_tag(tags: list[str]) -> str:  # noqa: MNT401 -- public name of the plugin API
    return tags[0]
```

```python
# wrong: a line of its own (MNT004)
# noqa: MNT401 -- reason
def first_tag(tags: list[str]) -> str: ...


# wrong: ours before another tool's: ruff no longer reads the F401 behind it
import os  # noqa: MNT201 -- reason  # noqa: F401

# wrong: joined with `;`: ruff no longer reads `fmt: skip`
IDENTITY = [1, 0, 0, 1]  # fmt: skip; noqa: MNT301 -- reason
```

## TypeScript

Only `//` line comments count.

```ts
// basic
const raw = response as any; // noqa: MNT501 -- the SDK response has no type

// an oxlint or eslint directive on the line: after its ` -- ` description
const raw = response as any; // oxlint-disable-line typescript/no-explicit-any -- untyped SDK; noqa: MNT501 -- reason

// a next-line directive or @ts-expect-error above stays; ours goes at the end of the code line
// oxlint-disable-next-line typescript/no-explicit-any -- untyped SDK
const raw = response as any; // noqa: MNT501 -- reason

// a function or class: the end of the header line
export function firstTag(tags: string[]): string { // noqa: MNT401 -- public name of the plugin API

// an arrow function with a block body: the end of a header line, up to the one with `{`
export const deleteFoo = async (id: string): Promise<void> => { // noqa: MNT304 -- reason
  await send(`/foo/${id}`, { method: "DELETE" });
};

// an arrow function with an expression body: the end of any of its lines
export const lockFoo = (id: string): Promise<Foo> => // noqa: MNT304 -- reason
  send(`/foo/${id}/lock`, { method: "POST" });
```

oxfmt moves a comment after `{`, `(`, `[` or `=>` to the next line. That spot
counts too, for the line the comment was moved from:

```ts
export function firstTag(tags: string[]): string {
  // noqa: MNT401 -- public name of the plugin API
  return tags[0];
}

export const deleteFoo = async (id: string): Promise<void> => {
  // noqa: MNT304 -- reason
  await send(`/foo/${id}`, { method: "DELETE" });
};

export const lockFoo = (id: string): Promise<Foo> =>
  // noqa: MNT304 -- reason
  send(`/foo/${id}/lock`, { method: "POST" });
```

A noqa on a line of a block body belongs to the statement there, not to the
function. It suppresses nothing, and the MNT001 it gets names the lines where
the function's noqa goes:

```ts
// wrong: MNT001, and the function's MNT304 stays
export const deleteFoo = async (id: string): Promise<void> => {
  await send(`/foo/${id}`, { method: "DELETE" }); // noqa: MNT304 -- reason
};
```

```ts
// wrong: a line of its own between a next-line directive and the code: the repository's oxlint breaks
// oxlint-disable-next-line typescript/no-explicit-any -- reason
// noqa: MNT501 -- reason
const raw = response as any;

// wrong: ours before the directive: oxlint ignores the directive
const raw = response as any; // noqa: MNT501 -- reason; oxlint-disable-line typescript/no-explicit-any

// wrong: attached to a directive without ` -- `: oxlint reads `noqa` as a rule name
const raw = response as any; // oxlint-disable-line typescript/no-explicit-any // noqa: MNT501

// wrong: a block comment counts toward the line length and makes the formatter wrap
const raw = response as any; /* noqa: MNT501 -- reason */
```

## Style sheets

MNT306 and MNT308 read SCSS and CSS. Put the noqa at the end of a line of the
declaration, as the first thing in its comment: `//` in SCSS, `/* */` in CSS,
which has no line comment.

```scss
.title {
  line-height: calc(1.25 / 0.875); // noqa: MNT306 -- the vendor sheet's value
}
```

```css
.title {
  line-height: calc(1.25 / 0.875); /* noqa: MNT306 -- the vendor sheet's value */
}
```

A noqa on a line of its own is MNT004 here too.

## A comment that is itself the finding

MNT501 reports `# type: ignore`, `# pyrefly: ignore`, `@ts-ignore`,
`@ts-expect-error` and `@ts-nocheck`. The finding belongs to the statement the
comment covers: the statement on its line, or, for a comment on a line of its
own, the next statement. Put our noqa at the end of that statement's line.

## Repository settings

- **Python (ruff)**: add `"MNT"` to `external` under `[lint]`, so ruff does not
  report our codes as unknown (RUF102). Keep existing entries:
  `external = ["FOO", "MNT"]`. flake8 needs nothing.
- **TypeScript (oxlint)**: nothing by default; oxlint does not read `noqa`. A
  repository that turns on `no-inline-comments` or `capitalized-comments`
  exempts ours:

  ```json
  "eslint/no-inline-comments": ["error", { "ignorePattern": "^\\s*noqa:" }],
  "eslint/capitalized-comments": ["error", "always", { "ignorePattern": "noqa" }]
  ```

- ruff's E501 does not count a trailing noqa toward the line length.
