# React

Read this when the repository depends on `react`. It adds to
`../checklist.md` letters B, C and I.

## One component, not forked copies (B, F)

**Rule.** When two screens show the same thing with a few features toggled,
build one shared component with options, placed in a folder named after the
domain, not inside either consumer's folder.

**Why.** Two components that show the same thing and differ only in which
features are switched on are two copies to maintain, and they drift apart with
every change.

**Judge.**
- Reuse an existing control instead of a near copy. Do not add props only to
  serve one new panel.
- A module with one consumer merges into that consumer. Under
  `react/no-multi-comp` a component cannot join its consumer's file, so it
  keeps its own file (MNT105 does not report it when the consumer is a
  component). Write its JSX in the consumer instead when it only fixes the
  props of one element or library component
  (`<Button asChild variant="link"><a href={href}>…</a></Button>`) and has no
  state, effect or handler of its own. A barrel `index.ts` that re-exports it
  is not a second consumer.
- A destructive or irreversible warning uses the same confirmation the
  repository already uses for deletion, not a toast.

**Check.**

```bash
# components with the same name in several folders
rg --files --type ts | rg '\.tsx$' | sed -E 's#.*/##' | sort | uniq -d
# who uses a component, its own file, barrels and tests left out (set name)
name=FooButton; rg -l "\b${name}\b" --type ts | rg -v "(^|/)index\.tsx?$|\.test\.|/${name}\.tsx$"
```

**Script support.** MNT301 (duplicate-declaration) reports the same function
or PascalCase name declared in two modules. MNT101 (shared-prefix) reports
sibling files that share a first name segment; follow the repository's own
threshold for grouping them (for example "five files with one prefix go into a
subfolder").

## State follows the data (C)

- Consume an event stream as it arrives and derive display state in one
  projection; do not reorder or mutate the received items.
- Type safety holds in config and build files too (`vite.config.ts`): no
  type-losing workaround, no experimental flag to make a build pass.

## Removal is complete (I)

When a backend feature is removed, remove its frontend types, components,
events, styles and translation keys in the same change.
