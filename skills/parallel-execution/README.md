# parallel-execution

[English](README.md) | [한국어](README.kr.md)

`parallel-execution` is an in-progress skill for splitting independent work across subagents while the controller owns integration and final verification.

## Layout

```text
parallel-execution/
├─ SKILL.md
├─ SKILL.kr.md
├─ README.md
├─ README.kr.md
└─ references/
   ├─ task-decomposition.md
   ├─ subagent-prompts.md
   └─ review-integration.md
```

## File Roles

- `SKILL.md`: Base skill definition and parallel-execution checklist.
- `SKILL.kr.md`: Korean translation of `SKILL.md`.
- `README.md`: English source README.
- `README.kr.md`: Korean translation of this README.
- `references/task-decomposition.md`: Criteria for separating parallelizable tasks from tasks that must remain sequential.
- `references/subagent-prompts.md`: Criteria and templates for self-contained subagent assignments.
- `references/review-integration.md`: Standards for reviewing subagent results, checking conflicts, and doing final verification.

## Scope

Use this skill when:

- There are multiple independent implementation tasks.
- Failures in different files or subsystems can be investigated separately.
- Codebase investigation or review can be parallelized.
- Mechanical edits to non-overlapping files can be distributed.

Core rule:

```text
decompose → self-contained dispatch → review results → integrate → central verification
```

Subagents perform and report on their own tasks. The controller performs integration and final verification.

## Contract note

- Contracts define independence, shared Goal/Constraints/Contract, per-slice Target/Change/Acceptance, dependency barriers, integration, and final verification.
- Dispatch the complete independent set in the same controller turn and wave. Use one multi-item fan-out when supported; otherwise issue one delegation per worker through the available concurrent scheduling mechanism.
- Ordinary concurrent non-agent operations are not a substitute for subagent fan-out. Use only exposed fields and result channels, and do not hardcode a concurrency count.
- Large review slices may optionally use a read-only reviewer. Every handoff must be readable from the receiver's execution context and workspace, identify persistent artifacts, and assign cleanup ownership.

## Reference Sources

This skill is based on these references:

- `obra/superpowers/skills/subagent-driven-development`
- `obra/superpowers/skills/dispatching-parallel-agents`

## Reference Files

Review this skill again when these files change:

- `references/obra/superpowers/skills/subagent-driven-development/SKILL.md`
- `references/obra/superpowers/skills/subagent-driven-development/implementer-prompt.md`
- `references/obra/superpowers/skills/subagent-driven-development/task-reviewer-prompt.md`
- `references/obra/superpowers/skills/subagent-driven-development/scripts/task-brief`
- `references/obra/superpowers/skills/subagent-driven-development/scripts/review-package`
- `references/obra/superpowers/skills/dispatching-parallel-agents/SKILL.md`

<!-- publish_skills:reference-commits:start -->
## Reference Commits

Published against these submodule commits.

- `references/obra/superpowers`: `f2cbfbefebbfef77321e4c9abc9e949826bea9d7`
<!-- publish_skills:reference-commits:end -->

License notices for the original repositories are covered by the root `NOTICE.md`.
