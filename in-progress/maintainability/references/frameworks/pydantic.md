# Pydantic

Read this when the repository depends on `pydantic`. It adds to
`../checklist.md` letters C, D, F and G.

## Conversion is a classmethod on the target (D)

**Rule.** A model that is built from another shape owns that conversion as a
`from_*` classmethod: `from_dto`, `from_database`, `from_request`. A free
factory is for unions or for building several models at once.

**Why.** The reader of a model finds every way to build it in one place, and
the next conversion copies the nearest precedent instead of inventing a
`.build()` helper.

```bash
# the repository's conversion names, to copy the nearest one
rg -o -N --no-filename 'def from_\w+' --type py . | sort | uniq -c | sort -rn
```

**Script support.** MNT401 (thin-wrapper) skips functions named `from_*`; a
conversion classmethod is never a thin wrapper.

## Settings are read where they are used (E, F)

- A runtime setting is a field of the settings object, read inline at the call
  site (`settings.group.field == Kind.A`). A function that only returns or
  compares one setting is a thin wrapper (MNT401 reports the plain cases),
  even when two call sites share it.
- One environment variable per value; no JSON blob in one variable.
- Direct `os.environ` reads outside the settings package bypass the single
  source. `[[banned-api]]` (MNT303):

```toml
[[banned-api]]
names = ["os.environ", "os.getenv"]
allow = ["backend/app/env/**"]
message = "read settings through the settings object"
```

## Validators only for declared fields (G)

- No validator for a field the model does not declare; it pushes hidden
  behavior into every mirror of the model.
- Classify failures by `ValidationError` details or typed fields, not message
  text.
- Structured data stays structured through export and import.

## Mirrors in another language (F)

When the repository mirrors exported models in TypeScript (Zod schemas,
generated types), a model added to, moved into, or changed in an exported
package changes its mirror in the same change. Run the repository's sync check
(for example a `pydantic-to-zod` script) and name it in the report. Moving a
model into the exported package counts as exporting it.
