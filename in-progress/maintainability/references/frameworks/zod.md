# Zod

Read this when the repository depends on `zod`. It adds to `../checklist.md`
letters C, F and G.

## Schemas live in the owning model (C)

**Rule.** A schema, and every type inferred from it, lives in the model module
of the package that owns the data. Another module imports it from there.

**Why.** A schema declared next to its first consumer (a client, a handler, a
command) is invisible to the second consumer, which then declares its own
copy, and the two drift.

**Check.**

```bash
# schema declarations outside model modules; command argument schemas are not data models
rg -n 'z\.(object|strictObject|discriminatedUnion)\(' --type ts --glob '!**/*model.ts' --glob '!**/*.test.ts' .
```

**Script support.** MNT301 (duplicate-declaration) reports a PascalCase schema
constant declared under the same name in two modules, tests included. MNT304
(duplicate-shape) reports matching schemas under different names and inline
copies of a named schema, including copies inside `z.object`. Renaming a
`.refine` or `.transform` parameter does not make a new shape. Read for small
schemas (`z.string().min(1)`) and copies without a named original. For leaf
inputs that must evolve separately, see `[duplicate-shape] ignore-names` in
`../configuration.md`.

MNT303 (banned-api) reports a schema built outside a model module once the
config bans the object builders everywhere else:

```toml
[[banned-api]]
names = ["zod.{z.,}{object,strictObject,looseObject,discriminatedUnion}"]
allow = ["**/{*-model,model}.{ts,mts}"]
message = "a schema lives in the model module of the package that owns the data"
```

`zod.z.object` is `z.object` after `import { z } from "zod"`; `zod.object` is
the same call after `import * as z from "zod"`. Add to `allow` the other files
the repository lets build schemas (command argument parsers, tests). When the
repository keeps its schemas in model modules and its config has no such
entry, propose the entry to the user.

## Untrusted data is parsed, not asserted (G)

**Rule.** Data from outside the process (HTTP responses, files, environment,
command arguments) is parsed with a schema. Inside the program, narrow with
control flow or type predicates.

**Why.** An assertion moves the type error to run time, where it shows up as
a wrong output instead of a compile failure. Type safety is not traded for
convenience.

**Script support.** MNT501 (type-bypass) reports `as any`, `as unknown as T`,
and `@ts-ignore`, `@ts-expect-error` and `@ts-nocheck` comments. Narrowing
assertions (`value as Foo`) need the repository's type-aware lint
(`typescript/no-unsafe-type-assertion`); the skill has no type information.

**Judge.**
- Branch on a discriminated field (`state.kind`), never on message text.
- `safeParse` at the boundary and map the failure to a typed state; do not
  rethrow a parse error as a string.
- A schema that mirrors a model from another language (for example a Pydantic
  model) changes in the same change as the model.

## One schema per policy (F)

Two schemas with the same shape are one schema only when they state one
policy: if one changes, must the other? If yes, keep one and import it. If no,
keep both and make each name state its purpose.
