# shadcn

Read this when the repository depends on `shadcn`. It adds to
`../checklist.md` letters C, E and H.

## Stock components first (E, H)

**Rule.** Before writing a component, look in the shadcn registry and the
registries the repository already uses. Among the options, pick the one that
leaves the least repository-specific code.

**Why.** shadcn is the component base, and in-house implementations are kept
to a minimum. Hand-built components are what makes the frontend expensive to
maintain.

**Judge.**
- Evaluate a replacement with its stock behavior. Do not re-add old
  customizations unless the user named them.
- Keep stock variants and icons. Apply the repository's look from outside
  (tokens, `data-*` selectors), not by forking or editing generated files.
- Do not call something "shadcn" while keeping a hand-built list; adopt the
  primitive or say it is custom.

## Generated files are read-only (C)

The generated component folder (`components.json` names it) is not edited by
hand. Generated utilities and hooks stay under the generated path;
hand-written helpers stay outside it.

```bash
# generated paths the repository configures
rg -n '"(components|utils|ui|lib|hooks)"' components.json
```

**Script support.** `[files] exclude` keeps generated folders out of every
rule, so their size or names never ask for an edit:

```toml
[files]
exclude = ["src/components/ui/**"]
```
