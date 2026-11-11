# Review and Integration

The controller owns integration. Subagent reports and status labels are inputs, not proof.

## Dependency Barrier Before Integration

Use the skill's dependency barrier before reading or dispatching any dependent review, fix, or integration step. Dispatch is not completion. Receive every required producer's foreground result, completion notification, or final runtime result through a supported channel; do not assume polling exists. Then confirm each result is readable, evidence-backed, identity-matched when applicable, and contract-valid. Scheduling state, partial text, one returned result, or a self-reported **DONE** label does not release the full barrier.

For persistent handoff artifacts, verify plan/task identity, repository/worktree, and source context before accepting them.

## Resuming Multi-Session Plans

Use a persistent execution record only when a plan spans sessions/context resets or the user requests resumability. Reuse the repository's or harness's durable record in an authorized location; do not create a duplicate ledger or impose one on short, single-pass work.

Record only what recovery needs:

- **Identity:** stable plan/task IDs, repository/worktree, source/spec revision, and the task's baseline revision or equivalent source identity.
- **Progress and evidence:** pending/running/unproven/complete state, worker/result identity, actual output paths, integrated revision/range when applicable, acceptance/review evidence, and verification command, observed result, and log/artifact location tied to the verified source.
- **Decisions:** the ruling, reason, affected task/interface, and consequence if wrong. Include deferred findings and unresolved blockers.
- **Resume point:** the next dependency-ready work and the evidence or input still needed.

Update a task to complete only after the runtime result is received, required outputs and acceptance/review gates are checked, and verification evidence covers the integrated source. A report's DONE label or a checked box is not that proof.

Before dispatch after a restart:

1. Match the identity header to the current plan, repository/worktree, and source context. Leave a foreign record untouched; do not reuse its task completions.
2. Reconcile each recorded task with actual outputs, integrated changes, and saved runtime/verification evidence. Retain proven work instead of reimplementing it. If relevant source, spec, or dependencies changed, revalidate the affected evidence before relying on it.
3. Mark a completion without required evidence as unproven. Inspect the existing work and recover the missing evidence or run the narrow missing verification; do not assume it failed or blindly redo it.
4. Reconcile recorded running workers with the runtime's supported result/history channels. A persisted job ID is not proof of a live worker, and a missing live job is not proof its output was lost. Locate a settled result or actual output before deciding whether redispatch is necessary; do not poll.
5. Resume dependency-ready work. Keep consumers of an unproven producer blocked, but continue unrelated ready tasks. Record the next resume point and blockers.

A ledger is recovery evidence, not fresh verification for changed code, final integration proof, or permission to commit, push, publish, delete, or perform security-sensitive actions. Follow the existing scope and safety gates; keep the record until its consumers no longer need it.



## Read Every Result First

Before editing or running final checks, read every required report after its dependency barrier passes.

Create a small integration map. Treat Status as best-effort report text and Runtime outcome as the authoritative delivery state:

```text
Task                Files touched       Runtime outcome   Report status       Concern
────────────────────────────────────────────────────────────────────────────────────
Auth copy update    login.tsx, copy.ts  completed         DONE                none
Pricing test audit  pricing.test.ts     completed         DONE_WITH_CONCERNS  flaky setup
Docs references     README.md           failed            DONE                result unusable
```

The controller validates runtime outcome, report evidence, artifact identity, integration, and final checks instead of trusting the label.

## Spec Compliance Before Quality

First ask:

- Did the subagent do exactly what was requested?
- Did it miss any acceptance criteria?
- Did it add unrequested behavior?
- Did it touch files outside scope?

For a slice that batches many same-shape edits, check each file in the slice individually, not just a sample or the worker's summary.

If the report has a "Declined to judge" list, the controller rules on each item or carries it to the final report. Do not silently drop items.

Only after this passes, ask:

- Is the implementation maintainable?
- Are names and boundaries consistent?
- Are tests behavior-focused?
- Did parallel work create duplication or inconsistent patterns?

## File-Based Large-Slice Review

For larger or higher-risk slices, optionally use one read-only reviewer with a runtime-readable handoff.

Use the Review Assignment template in `references/subagent-prompts.md` and pass:

- a task brief with exact target and scope
- an implementation report with concrete findings and evidence
- a review package with exact target/evidence and the relevant diff/evidence bundle

Use a handoff reference the receiving agent can resolve from its execution context and workspace. Record repository/worktree, path visibility, persistent artifact identity, and cleanup ownership. The controller cleans temporary handoffs after all consumers and dependency barriers finish unless a named task accepted cleanup ownership.

Do not force this flow for every small task.

## Conflict Checks

Check for:

- the same file or shared state concurrently written without runtime-guaranteed isolation, merge, and conflict handling
- isolated worktrees whose outputs cannot be located or merged
- the same concept named differently
- duplicated helpers or abstractions
- inconsistent error handling
- one task invalidating another's assumptions
- generated files or lockfiles changed unexpectedly
- test expectations that conflict across files

Read-only overlap is safe. Overlapping writes may be safe only when the active runtime explicitly guarantees isolation, merge, and conflict handling; the controller still reviews the merged result. Logical dependencies always sequence.

If conflicts exist, sequence a follow-up task rather than letting both versions stand. Resuming the original implementer is optional and runtime-dependent: do so only when supported and its context still matches the plan, task, source context, and scope. Otherwise dispatch a fresh focused assignment. Apply the dependency barrier before consuming the fix.

## Review Loop

```text
agent result
  ↓
spec compliance review
  ↓ if issues
focused fix
  ↓
quality/integration review
  ↓ if issues
focused fix
  ↓
central verification
```

Do not move to final verification while known spec gaps remain.

## Final Verification

Run relevant checks after all changes are integrated.

Choose checks based on changed scope:

- tests added or modified by the work
- tests for directly affected modules
- typecheck or lint only when relevant to the changed language/project
- targeted e2e or browser checks for user-facing flows

Do not claim broad verification unless it was actually run.

## Final Report Shape

```md
## Parallelized Work

## Integrated Changes

## Review Findings

## Verification

## Remaining Risks
```

Remaining risks should be explicit, not hidden behind “done.”
