# yargs

Read this when the repository depends on `yargs`. It adds to
`../checklist.md` letters B, E and G.

## Leaf commands are folders (B)

**Rule.** A leaf command is a folder holding its adapter (`command.ts`), with
the handler, client and model it shares with sibling commands one level up. A
group's catalog is `group.ts`.

**Why.** A command's parts then live in one place, and a sibling command finds
the shared handler instead of writing its own.

**Script support.** MNT101 (shared-prefix) reports sibling modules that share a
first name segment (`detail-client.ts` beside `detail-model.ts`). MNT102
(stutter) reports a module named after its own folder
(`issue/issue-create.ts`). `[layers.*]` expresses the role order when the role
is the file name:

```toml
[layers.command]
files = ["src/**/command.ts", "src/**/*-command.ts"]
can-import = ["command", "handler", "client", "model"]

[layers.handler]
files = ["src/**/handler.ts", "src/**/*-handler.ts"]
can-import = ["handler", "client", "model"]

[layers.client]
files = ["src/**/client.ts", "src/**/*-client.ts"]
can-import = ["client", "model"]

[layers.model]
files = ["src/**/model.ts", "src/**/*-model.ts"]
can-import = ["model"]

[layer-boundary]
unlayered-can-import = ["client", "model"]
composition-roots = ["src/index.ts"]
```

## Let yargs parse (E, G)

- Do not hand-build a parser for input that yargs (`choices`, `coerce`,
  `conflicts`, `implies`, `demandOption`) or a schema already accepts. If yargs
  has no option for what you are about to write, suspect the requirement
  first: a missing option usually means the approach is wrong.
- Tests that need malformed arguments pass them through the parameter's
  declared type (`Arguments` has an `unknown` index signature) instead of an
  assertion.
- A removed command or option also leaves its group registration, handler,
  help text and docs behind; remove all of them (letter I).
