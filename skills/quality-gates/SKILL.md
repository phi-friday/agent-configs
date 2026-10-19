---
name: quality-gates
description: "Use before claiming work is done, fixed, passing, ready, reviewed, mergeable, or before committing, opening a PR, closing a bug, accepting subagent work, or reporting success. 완료, 수정됨, 통과, 준비됨, 리뷰됨, 병합가능, 커밋, PR, 버그 종료, 서브에이전트 결과 수락, 성공 보고 전."
---

# Quality Gates

Do not declare success from confidence, intent, or agent reports. Declare only what fresh evidence proves.

## Non-Negotiables

```text
NO COMPLETION CLAIMS WITHOUT FRESH VERIFICATION EVIDENCE.
NO MERGE-READY CLAIMS WITHOUT REVIEW WHEN REVIEW IS WARRANTED.
NO BLIND IMPLEMENTATION OF REVIEW FEEDBACK.
NO DESTRUCTIVE FOLLOW-UPS UNTIL LATEST SYNC/PARITY EVIDENCE COVERS EVERY REQUIRED CONNECTED OUTPUT.
```

Evidence comes before claims. Review is a quality gate, not a ceremony. Feedback is evaluated technically, not accepted performatively.

## Supporting References

Keep this file as the operating checklist. Open supporting references when needed:

- `references/verification-evidence.md` — mapping claims to proof and reading command output.
- `references/code-review-request.md` — when and how to request focused code review.
- `references/review-feedback-handling.md` — evaluating and applying review feedback rigorously.

## Use When

Use this before:

- saying work is done, fixed, passing, ready, complete, clean, reviewed, or mergeable
- marking a task complete
- moving to another task after a meaningful change
- creating a commit, PR, or merge request
- accepting subagent work as complete
- responding to code review feedback
- closing a bug or claiming a regression is fixed

## Phase 1 — Identify The Claim

Before speaking, identify the exact claim you are about to make.

Examples:

- “tests pass”
- “bug is fixed”
- “requirements are met”
- “review feedback is addressed”
- “ready to merge”

If the claim is vague, rewrite it into something verifiable.

Before gathering proof, inventory the claim's outputs:

- List the outputs directly required by the claim.
- Follow each output's declared dependencies, generated or derived outputs, and references recursively. Include transitive required outputs and connected outputs whose state must stay in parity.
- Classify each output and each piece of evidence as required or optional. A missing required output or required evidence blocks the claim; an optional absence is a skipped check that must be reported.

Treat this as an output graph, not a flat list of changed files.

Bad:

```text
Looks good.
```

Better:

```text
The targeted unit tests pass, and the original repro no longer fails.
```

## Phase 2 — Match Claim To Evidence

Every claim needs specific proof.

| Claim | Required evidence |
|---|---|
| Tests pass | fresh test command output with 0 failures |
| Build succeeds | fresh build command exit 0 |
| Lint/typecheck clean | corresponding command output with 0 errors |
| Bug fixed | original repro or regression test passes |
| Regression test works | test failed before fix and passes after fix |
| Requirements met | checklist against requirements, not just tests |
| Agent completed task | inspect diff/output; do not trust report alone |
| Review feedback addressed | each item mapped to fix, rejection, or clarification |
| Ready to merge | relevant verification and review gates passed |

Run the full relevant command, not a convenient subset, unless the claim is explicitly scoped to that subset.

For completion claims, a scoped subset is not enough. Before claiming completion, run the project's full test suite (the repository's standard test command), not only the tests for the files you touched. If the full suite cannot run (too slow, missing services, no access), say so explicitly and report the subset you ran as a scoped claim. Report every failure by test name, including failures you did not cause; never dismiss a failure as "unrelated" without naming it.

Use `references/verification-evidence.md` for claim-to-proof rules.

### Output And Gate Coverage

Use the inventory from Phase 1:

1. Check every direct output and every transitive required output, then check connected outputs for valid references and parity.
2. Evaluate three separate gates:
   - **Completeness** — every required output, requirement, and scenario is present or explicitly accounted for; no required output or evidence is silently skipped.
   - **Correctness** — each output's behavior or content satisfies the applicable requirement and scenario; presence alone is not proof.
   - **Coherence** — connected outputs agree on interfaces, assumptions, references, and design decisions; a consumer or derived output must not be stale.

All three are distinct required gates for the parts of the claim they cover. If a gate has no applicable input, mark it **Not applicable** with the reason. A required check that was skipped, could not run, or lacks evidence is **Not verified**, never a pass. Not applicable (the check does not apply) and Not verified (the check applies but has no proof) are different states; never merge them. Missing required evidence is a failure, never a pass.

## Phase 3 — Run And Read Verification

Run fresh verification in the current state.

Then read:

- exit code
- failure count
- skipped tests if relevant
- warnings or errors
- whether the command actually covered the claim
- whether output was truncated or filtered
- whether every direct, transitive required, and connected output was checked
- whether synchronization and parity were rechecked after the latest producer or source change

If verification fails, report the actual failure. Do not soften it into “almost done.”

If verification is partial, scope the claim honestly:

```text
Targeted parser tests pass. Full suite was not run.
```

### Sync/Parity Gate Before Destructive Follow-Ups

Before archive, move, delete, or another hard-to-reverse follow-up:

1. Identify every required and connected output affected by the action.
2. Require the latest evidence that synchronization and parity are complete across all of them after the last change. Compare producer/source and consumer/target state; do not rely on intent or a single command's exit status.
3. If synchronization is pending, failed, partial, or its evidence is stale or missing, stop before the action.
4. Run the destructive action only after the parity recheck passes. If no synchronization is needed, record why the affected outputs are already in parity.
5. If a cleanup or removal command (for example worktree or branch removal) is refused because of uncommitted or untracked files, never retry with a force flag. Show the files (for example `git status --porcelain -uall`) and let the user choose to commit, move, or delete them.

## Phase 4 — Request Review When Warranted

Request review for:

- major features
- security, data, migration, auth, payments, or infra changes
- complex bug fixes
- broad refactors
- work produced by subagents that affects production code
- anything that will be merged or handed off as complete

A review request summary must include:

- exact review target (one of the following):
  - `[BASE]..[HEAD]` commit range
  - GitHub PR (`https://github.com/<owner>/<repo>/pull/<n>` or `owner/repo#n`)
  - explicit file set (paths, globs, or hunks)
  - artifact URI
- what changed
- requirements or plan
- review focus
- known risks or areas of uncertainty
- reviewer contract:
  - default read-only reviewer
  - no delegation: the reviewer does not delegate to subagents or start further agents, and does all of the review itself
  - no inference from hidden conversations
  - requirements, focus, and risks must be self-contained in the request itself
- required finding contract:
  - each finding must include severity, `file:line` or artifact evidence, risk, and required action

Use `references/code-review-request.md` for the review request template and evidence format.

## Phase 5 — Handle Review Feedback

Read all feedback before implementing any item.

For each item:

1. understand the technical request
2. verify it against the codebase
3. decide: fix, reject with reason, or ask clarification
4. implement one item or coherent group
5. test the affected behavior
6. mark the item resolved with evidence

Do not blindly implement review comments. Do not perform agreement. Technical correctness wins over social comfort.

Use `references/review-feedback-handling.md` for multi-item feedback and pushback rules.

## Phase 6 — Final Report

Only after verification and required review gates, report:

```md
## Status

## Evidence

## Review

## Changes

## Remaining Risk
```

For claims involving outputs, also report:

- which direct, transitive required, and connected outputs were checked
- the completeness, correctness, and coherence result for the claim
- every skipped check and every Not applicable or Not verified check, each with its reason; a skipped or unverified check never counts as pass
- every failure by test name, including failures you did not cause
- for a destructive follow-up, the latest sync/parity evidence and the affected outputs

Every statement in the report must be backed by observed evidence.

Never claim "ready" or "done" while any required check is Not verified; list the Not verified checks and their reasons instead.

If something was not run, say so. If review was not requested because the change was small, state the reason.

## Graceful Degradation Without False Success

- If an optional output or optional evidence is absent, skip only that check and name the reason.
- If a required output, dependency, or evidence is absent or unresolved, block the claim and state what is missing.
- If only part of the output graph or only some gates can be verified, make a narrowly scoped claim and list the unverified portion. Never report an all-clear result from partial evidence.

## Red Flags

Stop and verify if you are about to say:

- “done”
- “fixed”
- “passes”
- “looks good”
- “should work”
- “probably”
- “ready”
- “review addressed”
- “agent completed it”

Stop and reassess if:

- you are trusting a previous run
- a subagent says success but you have not inspected evidence
- tests pass but requirements were not checked
- review feedback is unclear
- review suggestion may break compatibility
- you want to batch many feedback items without testing between them
- you are tempted to thank or agree instead of technically evaluating

Quality gates exist to prevent false completion.
