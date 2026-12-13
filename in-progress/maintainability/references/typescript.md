# TypeScript and JavaScript

Language details for `checklist.md`. Frameworks have their own files in
`frameworks/`.

## How the script reads TypeScript

- The engine is an oxlint plugin with one rule, run as `bunx --bun
  oxlint@<version>` (`scripts/orchestrator/versions.ts`) from a fresh
  temporary folder. The first run downloads that
  oxlint version into Bun's cache. The repository's own oxlint config, nested
  configs and ignore files are not read, and its disable comments do not hide
  our findings: the script already chose the files.
- Files: `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`.
  Declaration files (`.d.ts`) are not checked.
- Imports resolve with `Bun.resolve`, which reads the repository's
  `tsconfig.json` `paths` and `package.json` `imports`. Packages that are not
  installed resolve to nothing; the script never installs them.
- Names resolve through the file's imports: `import { Component } from
  "react"` makes `Component` the name `react.Component`; a default or
  namespace import is the module itself. A name that was not imported stays as
  written (`fetch`, `process.env`).
- The rules read syntax, names and imports only. They have no type
  information, so narrowing assertions (`value as Foo`) and `: any`
  annotations are the repository's type-aware lint
  (`typescript/no-unsafe-type-assertion`, `typescript/no-explicit-any`).

## Repository settings

Nothing by default: oxlint does not read `noqa`. A repository with
`no-inline-comments` or `capitalized-comments` adds the `ignorePattern` in
`noqa.md`.

## Conventions by letter

### B. Modules and packages

- A module and its `.test.ts` are one unit for MNT101; `index.*` barrels are
  skipped by MNT101 and MNT104.
- When the role is the last kebab-case segment of the file name
  (`detail-client.ts`, `command.ts`), layers are globs over that suffix; see
  `frameworks/yargs.md` for an example.

### C. Placement

- Schemas and the types inferred from them live in the owning model module
  (`frameworks/zod.md`).
- Test data and helpers that two test files share live in the owning
  package's `fixtures.ts`, which never imports the test runner.

```bash
# fixtures that import the test runner
rg -n 'bun:test|vitest|@jest/globals' --glob '**/fixtures.ts' .
# test helpers declared in more than one changed test file
changed_files | rg '\.test\.[cm]?[jt]sx?$' | xargs -r rg -o -N --no-filename '^(async )?function \w+' | sort | uniq -d
```

### D. Declaration style

- Follow the repository's export style: an explicit export list at the end of
  the module (`export type { ... }`, then `export { ... }`), or inline
  `export`, whichever the siblings use.
- A module-level value with a literal initializer is `UPPER_SNAKE_CASE`;
  callables are camelCase; types and schemas PascalCase.

### E. Wrappers

- Keep type predicates (`isRecord(value): value is Record<...>`): TypeScript
  narrows only through a function. Keep injection defaults that bind a global,
  and reach the global through `globalThis`
  (`defaultFetch = (input, init) => globalThis.fetch(input, init)`): that
  states the binding, and MNT401 does not report it.

### G. Types

- Validate untrusted data with a schema; narrow with control flow.
- Iterate over a typed tuple list instead of `Object.entries` when the entry
  type matters.
- In `.mjs` and `.js`, a JSDoc `@type` cast is an assertion too; use a type
  predicate.

```bash
# TypeScript directive comments and disable comments without a reason
rg -n '@ts-(ignore|expect-error|nocheck)' .
rg -n 'oxlint-disable|eslint-disable' . | rg -v ' -- '
```
