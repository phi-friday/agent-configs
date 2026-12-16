---
name: maintainability
description: "코드를 추가·이동·리팩터링할 때, 그리고 구현·수정·리팩터링 완료를 보고하기 전 항상: 느슨한 결합, 레이어 방향, 패키지로 묶기, 소유자별 위치, 선언 방식, thin wrapper 제거, 단일 출처, 타입 우회 금지, 완전한 제거. \"유지보수성 점검\", \"이번 브랜치 전수검사\", \"컨벤션 지켜서\", \"모듈 파편화\", \"패키지로 묶어\", \"wrapper 정리\", \"중복 선언 정리\". Use whenever you add, move, or refactor a module, package, model, constant, exception, helper, router, command, or type, and ALWAYS before reporting an implementation, fix, or refactor as done, even if nobody asked; also for maintainability reviews, convention checks, layering checks, and dedupe requests."
---

# Maintainability

The same structural feedback was given more than 200 times across several
repositories, and each cleanup was followed by a branch that broke the same
rules again. The failures that kept returning:

- needless fragmentation, or the opposite: too much in one module;
- wrappers that add nothing;
- code that ignores the repository's existing conventions;
- bypassing the type system without need;
- modules listed as `foo_*` siblings instead of grouped into a package.

This skill makes the check happen while code is written and before anyone says
"done". It has two halves: a checklist you read, and a script that finds
candidates for part of it. **The script is an aid, not the audit.** It misses
things and it misfires; a clean run proves nothing about placement,
duplication, single source of truth or minimal surface.

## Finding the convention

Every path and name in this skill is an example. When one does not exist in
the repository, search for its role and keep going. When sources disagree:

1. The rules in this skill and its references: they record repeated feedback.
2. The most specific `AGENTS.md` (or equivalent) for the files you touch.
3. The shape most current siblings share in the same package. Open two or
   three and count; do not copy one file.
4. One nearby file is the weakest evidence. Older files hold most of the
   exceptions.

A sibling's exception is precedent only when its reason applies to your code.
If siblings split evenly and nothing dominates, ask the user in one line
instead of inventing a third shape.

## While writing

Before you create a file, a module-level name, or a helper:

1. **Name its role**: model, constant, exception, service, provider, router or
   command, handler, client, data access, fixture, helper, or none.
2. **Find where that role already lives** and look at two or three instances.
3. **Put it there, in that shape.** Create a module only when no owner exists.
   When your file would be the second sibling sharing a prefix, decide then:
   merge into one module, or make a package.
4. **Import downward only.** A type a lower layer needs moves down.
5. **Search before you declare** a constant, helper, schema, type or fixture.
6. **Prefer what the framework and library provide.** If a library has no
   option for what you are about to hand-roll, suspect the requirement first.
7. **Do not add what nobody asked for**: a table, column, option, fallback,
   compatibility path, or guard. If you think one is needed, ask.

## Before reporting done

The scope is the branch diff plus uncommitted and untracked files. When the
user narrows it (a directory, a layer, a feature), edit only inside it; a
finding outside it is a question.

1. **Run the script** from anywhere inside the repository:

   ```bash
   bun <this skill's directory>/scripts/check.ts --base
   ```

   - `--base` compares with the merge-base of the default branch
     (`origin/HEAD`, else `main`); `--base <rev>` compares with that commit.
     Without `--base` the whole repository is reported. With it, a finding
     shows when its statement changed; a definition counts as changed when
     any line of its body did, and new, untracked and renamed files count
     whole. `--whole-files` (only with `--base`) also reports unchanged lines
     of changed files. `--json` prints `{"docs": [...], "findings": [...]}`.
     `--config <path>` names a config; a missing file is MNT002.
   - Paths report only the findings in files under them, relative to where
     it runs: `check.ts src/foo backend/app/foo`. Every file is still checked,
     since a copy or a layer crossing depends on files outside them. A word
     right after `--base` is its revision, so put paths first:
     `check.ts src/foo --base`.
   - Exit 0: nothing found. Exit 1: findings. Exit 2: bad arguments, a path
     that does not exist, an unknown revision, or a broken tool; read stderr.
   - Needs `bun`, `uv`, `rg` and `git`. The first run downloads the
     free-threaded Python (uv) and the oxlint (bunx) that
     `scripts/orchestrator/versions.ts` pins. Nothing is written to the
     repository.
   - The first lines name the framework docs to read
     (`Framework docs to read:`), chosen from the root `pyproject.toml`
     (`[project].dependencies`, `[dependency-groups]`) and `package.json`
     (`dependencies`, `devDependencies`); other dependency lists are not
     read. Without the script,
     compare those dependency names with the file names in
     `references/frameworks/`.

2. **Walk the checklist.** For every letter the change touches, read that
   section of `references/checklist.md` and run its check commands, including
   letters that have a script rule. Read `references/python.md` or
   `references/typescript.md`, and each framework doc the script listed.

3. **Handle every finding.** Each one is an error.
   - Correct: fix the code.
   - A self-evident false positive: a noqa with the reason, as
     `references/noqa.md` shows (`# noqa: MNT401 -- reason`), on the
     statement, even when one file has several. File-level codes (MNT101–103)
     go in the config's `[per-file-ignores]`, and so does a whole folder that
     follows one convention (generated code, migrations); never a file or
     folder entry for statements a noqa can name.
   - Not self-evident: ask the user.
   - Never change the config, or the skill, to hide a correct finding. A
     `[per-file-ignores]` entry with its reason is only for a self-evident
     false positive.

4. **Fix what reading finds** in the files you touched, including problems that
   predate you. A problem you found is fixed, not reported as remaining. Items
   under "Ask the user first" wait for an answer.

5. **List the repository's own checks the change triggers** (linters, type
   checkers, tests, generated-type sync) and make the change pass them. When
   one cannot run here, still make the edit it would demand and name the
   check you did not run.

6. **Report** in the format below.

## Ask the user first

Ask, wait for the answer, then continue. Do not decide alone and mention it
afterwards. Batch the questions into one message and finish the work that does
not depend on them first.

- Deleting code nothing calls yet that you did not write in this session; it
  may be work in progress.
- Removing or renaming a feature, command, option, output field, table or
  column that users or other code rely on.
- Editing files outside the scope the user named.
- Adding something nobody asked for: a module, provider, dependency, table,
  option, or lint rule.
- A noqa whose reason is not self-evident.
- A large split or move: show the proposed tree first.

## Checklist

Details, reasons and commands: `references/checklist.md`. Script codes:
`references/codes.md`.

| Letter | Topic | Script helps with |
| --- | --- | --- |
| A | Coupling and dependency direction: imports flow down; no value copied from another system; workarounds behind one seam | MNT201–203 |
| B | Modules and packages: no prefixed siblings, no module named after its folder, no one-item or one-consumer helper module, no over-concentration | MNT101–105 |
| C | Placement by owner: models, constants, exceptions, settings, fixtures each have one home | MNT302, MNT303, MNT305 |
| D | Declaration style and names: sibling conventions, one name per concept, values built once at module level | MNT402 |
| E | Wrappers and abstraction: no function that only reads, compares, forwards or constructs; no unused Protocol or option | MNT401, MNT702 |
| F | Single source of truth: one definition per policy value, helper, schema and type | MNT301, MNT303, MNT304, MNT306–308 |
| G | Types: narrowing and schemas instead of casts and suppressions; typed signals, never message text | MNT501, MNT502 |
| H | Minimal surface: every table, column, option and compatibility path has a stated requirement | MNT601–603 |
| I | Removal and replacement: a removed feature leaves nothing behind | MNT701, MNT702 |

## Configuration

A repository describes its layers, placement rules and exceptions in
`.maintainability.toml` at its root (or `.agents/.maintainability.toml`).
Without one, the general rules run. All keys: `references/configuration.md`.
Do not point a repository's own lint config at this skill; the skill runs its
tools itself.

## Report format

Lead with what changed, grouped by checklist letter, each with `file:line`.
Then what you deliberately kept, with one concrete reason each. Questions go
in their own section. Do not end with a "remaining issues" list for things you
could have closed. The last section collects evidence for improving the
script: false positives, misses, and the user's corrections, each with
`file:line`; the user applies them to the skill.

```text
유지보수성 점검: 이번 브랜치 변경분 (base 10b0c1d)

고친 것
- B. src/commands/foo/bar-target.ts, bar-web-url.ts → src/commands/foo/bar/target.ts, web-url.ts
- E. backend/app/services/foo.py:41 설정 값을 비교만 하던 _is_enabled() 제거, 호출부 2곳에서 직접 비교

유지한 것 (이유)
- E. src/foo/client.ts:54 defaultFetch: fetch를 주입 기본값으로 묶음 (noqa: MNT401)
- D. backend/app/foo/bar.py:88 함수 안 select: 조건 CTE가 호출마다 달라짐 (noqa: MNT402)

확인 필요
- F. FooCreateSchema와 FooEditSchema가 같은 정책인지

검증
- bun <skill>/scripts/check.ts --base: 0 findings
- 저장소 검사: ruff, pyrefly, bun typecheck, bun lint, 관련 테스트 결과

스크립트 개선 제안
- 오탐: src/routes/index.tsx:3 MNT301 Route — 파일 라우트마다 Route를 선언하는 프레임워크 관례
```

## Relation to AGENTS.md

This skill adds to the repository's `AGENTS.md`; it does not replace it.
Naming, imports, error handling, testing and documentation rules there still
apply to every file you touch.

## Reference files

- `references/checklist.md`: rule, reason, commands and script codes per
  letter. Read the section of every letter the change touches.
- `references/codes.md`: what each MNT code reports, how to fix it, and its
  known false positives.
- `references/noqa.md`: where a noqa goes in Python, TypeScript and style
  sheets, and the repository settings it needs.
- `references/configuration.md`: every config key, with examples.
- `references/python.md`, `references/typescript.md`: language conventions and
  how the script reads each language.
- `references/frameworks/<package>.md`: rules for one framework, read when the
  repository depends on that package.
- `scripts/check.ts`: the script.
