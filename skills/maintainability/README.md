# maintainability

[English](README.md) | [한국어](README.kr.md)

`maintainability` is an in-progress skill that keeps code maintainable while it
is written and audits a change before it is reported as done: dependency
direction, packages instead of prefixed siblings, placement by owner,
declaration style, no thin wrappers, single source of truth, no type
bypasses, and complete removal.

It merges two repository-specific skills (one for a Python and React
repository, one for a TypeScript CLI) into one. Differences between
repositories live in one config file per repository; the skill itself stays
the same everywhere.

## File Layout

```text
maintainability/
├─ SKILL.md
├─ SKILL.kr.md
├─ README.md
├─ README.kr.md
├─ references/
│  ├─ checklist.md
│  ├─ codes.md
│  ├─ configuration.md
│  ├─ noqa.md
│  ├─ python.md
│  ├─ typescript.md
│  └─ frameworks/        alembic, fastapi, pydantic, react, shadcn, sqlalchemy, yargs, zod
└─ scripts/
   ├─ check.ts           entry point
   ├─ resolve.ts         TypeScript import resolution, run by check.ts
   ├─ orchestrator/      bun: config, file rules, judging, --base, output
   ├─ python/            Python engine (stdlib ast)
   └─ oxlint/            TypeScript engine (one oxlint JS plugin rule)
```

## File Roles

- `SKILL.md`: The procedure (while writing, before reporting done, report),
  the checklist summary, and what to ask first.
- `SKILL.kr.md`: Korean translation of `SKILL.md`.
- `references/checklist.md`: Rule, reason, commands and script codes for
  letters A–I.
- `references/codes.md`: What each `MNT` code reports and its known false
  positives.
- `references/noqa.md`: Where a suppression comment goes so that other tools
  keep working.
- `references/configuration.md`: Every key of `.maintainability.toml`.
- `references/python.md`, `references/typescript.md`: Language conventions.
- `references/frameworks/`: One file per package, listed by the script when
  the repository depends on it.
- `scripts/check.ts`: Runs both engines, `rg` and `git` concurrently and
  prints the findings.

## Requirements

- `bun`, `uv`, `rg`, `git` on `PATH`.
- The first run downloads the free-threaded Python (through `uv`) and the
  oxlint (through `bunx`) that `scripts/orchestrator/versions.ts` pins. After
  that it needs no network.
- No `package.json`, `node_modules` or virtual environment in the skill or in
  the checked repository. The script writes only to a temporary folder.

## Scope

Use this skill when:

- adding, moving, or refactoring a module, package, model, constant,
  exception, helper, router, command, or type
- reporting an implementation, fix, or refactor as done
- reviewing a branch for maintainability or convention drift

The script is an aid to the checklist, not a replacement: it misses things and
it misfires.

## Core Flow

```text
while writing:  name the role → find where it lives → put it there, in that shape
before done:    check.ts --base → checklist letters the change touches
                → fix / noqa with a reason / ask → report
report:         fixed · kept (why) · questions · checks run · script improvement notes
```

## Development

The test suites (`scripts/tests/`, `scripts/python/tests/`) live only in the
source repository; `scripts/publish-skills.ts` leaves them out of the published skill.
Run from the repository root (`agent-configs`):

```sh
bun test ./in-progress/maintainability          # end-to-end tests of check.ts
uv run pytest in-progress/maintainability       # Python engine tests
bun run lint && bun run typecheck && bun run format:check
uv run ruff check in-progress/maintainability && uv run pyrefly check in-progress/maintainability
```

Tool versions live only in `scripts/orchestrator/versions.ts`. After changing
`OXLINT` there, run `bun run sync:oxlint` at the repository root: it installs
the same oxlint as a dev dependency, which the plugin's types and the
repository's lint come from. A test fails while the two differ.

Design decisions are recorded outside the skill, in
`maintainability-skill-decisions.md` and
`maintainability-implementation-progress.md` at the repository root.
