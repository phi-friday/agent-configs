---
name: parallel-execution
description: "Use when work has two or more independent tasks, files, failures, subsystems, reviews, investigations, or implementation slices that can proceed without shared state or sequential dependency. 독립적인 작업, 파일, 실패, 서브시스템, 리뷰, 조사, 구현 slice가 둘 이상일 때."
---

# Parallel Execution

Use parallel agents to reduce wall-clock time without losing control of scope, quality, or integration.

## Non-Negotiables

```text
PARALLELIZE ONLY INDEPENDENT WORK.
EVERY SUBAGENT GETS A SELF-CONTAINED CONTRACT.
THE CONTROLLER OWNS INTEGRATION AND FINAL VERIFICATION.
DISPATCH EVERY INDEPENDENT SUBAGENT IN THE SAME WAVE.
Concurrent ordinary non-agent tool calls are not a substitute for subagent fan-out.
Use only fields and channels exposed by the active runtime's live schema.
```

Do not dispatch agents into the same unclear problem and hope they converge. Decompose first.

## Supporting References

Keep this file as the operating checklist. Open supporting references when needed:

- `references/task-decomposition.md` — deciding what can run in parallel and what must be sequenced.
- `references/subagent-prompts.md` — writing self-contained assignments with scope, constraints, and output contracts.
- `references/review-integration.md` — reviewing subagent output, resolving conflicts, and verifying the combined result.

## Use When

Use this for:

- multiple independent implementation tasks
- failures grouped by different files or subsystems
- independent codebase investigations
- parallel review of separate artifacts
- mechanical edits across disjoint files
- plan execution where tasks do not need each other's outputs

Do not use this when:

- one task defines an API, schema, or contract that others must consume
- agents would concurrently write the same files or shared state without runtime-guaranteed isolation, merge, and conflict handling
- the real root cause may be common across failures
- the problem is still too vague to split safely
- you need one coherent design decision before implementation

## Phase 1 — Map Independence

Before the first dispatch, build candidate tasks and run one **pre-flight conflict gate**.

For each candidate task, identify:

- exact files or subsystem
- goal and non-goals
- API/schema/output overlap with other tasks
- dependencies on other tasks
- expected output
- whether it can succeed without another task's finished output
- likely conflicts with other tasks

Parallelize only when tasks can complete correctly with the context provided up front.

Read-only overlap is safe. Concurrent writes require disjoint ownership unless the active runtime explicitly guarantees isolation, merge, and conflict handling; logical dependencies always sequence. If the runtime offers isolated worktrees/checkouts, see "Overlapping writes via isolated checkouts" in `references/task-decomposition.md` before relying on them.

Batch small, same-shape work (for example the same mechanical edit across many files) into one slice for one worker instead of one worker per file; the controller or reviewer still checks each file in the slice individually.

Write the gate result as a table of task pairs: task A | task B | shared files/contracts | verdict (parallel / sequence / merge into one slice). Template in `references/task-decomposition.md`.

If the gate finds overlap:

- split by domain,
- sequence dependent work first,
- then dispatch non-conflicting tasks in a batch.

Use `references/task-decomposition.md` for the decision rules.

## Phase 2 — Create Focused Contracts

Each subagent assignment must be self-contained.

Use one contract shape for every delegated task:

- shared context: `# Goal`, `# Constraints`, `# Contract`
- each task assignment: `# Target`, `# Change`, `# Acceptance`

The shared context states batch intent, common rules, stable interfaces, ownership boundaries, and output expectations. Each assignment contains only its exact slice. Never rely on inherited controller conversation history.

Include:

- target files, symbols, or artifacts
- specific change or investigation goal
- constraints and non-goals
- context needed to avoid re-discovery
- acceptance criteria
- expected response format
- instruction to skip project-wide gates, formatters, and final verification

Deliver the shared context separately when supported; otherwise repeat it in each assignment, pass a handoff reference every worker can read, or intentionally use a supported context fork. Do not make a subagent read a large plan and infer its slice.

Pass paths and references the worker can read instead of pasting large content into the prompt. Do not duplicate the shared context in each assignment when a readable handoff reference already carries it.

Use `references/subagent-prompts.md` for assignment templates.

For large briefs, reports, or review packages, use a handoff reference that the receiving runtime can actually read. State the repository/worktree and path visibility explicitly. The controller owns cleanup unless ownership is assigned to a named task and accepted before dispatch.

### Persistent scratch identity

If a task uses scratch state that survives the current dispatch or turn (for example, a durable handoff, report, review package, or progress record), record in the artifact itself:

- a stable plan identity
- a unique task identity
- the source context needed to interpret it, including repository/worktree and the input artifact or revision it describes

Consumers MUST verify those fields match the current run before reading or merging the state. Do not reuse a same-named scratch artifact from another plan or task. Ephemeral state used only within one dispatch does not need this durable identity record.

### Resumable plan execution

For plans spanning sessions or context resets, keep a minimal execution record in an authorized persistent location; reuse an existing durable repository or harness record rather than creating a second ledger. Do not require a ledger for short, single-pass work.

Before redispatching or consuming saved completion, reconcile the record's plan/task identity, repository/worktree, source revision, actual outputs, and runtime outcomes. A saved status or job ID alone proves neither completion nor a live worker.

Use [Resuming Multi-Session Plans](references/review-integration.md#resuming-multi-session-plans) for the record fields, evidence gate, and recovery rules. Recording a decision does not authorize destructive, security-sensitive, or external actions.

## Phase 3 — Dispatch In Parallel

Dispatch the full independent fan-out in the same wave. "Full fan-out" means every independent slice, not one worker per tiny edit; batch small same-shape work into one slice first (Phase 1). Do not serialize independent work to satisfy an arbitrary limit, and do not hardcode a concurrency count. Split waves only for logical dependencies, shared-contract decisions, concurrent-write risk, or an active runtime boundary.

### Fan-Out Requirements

Inspect the available subagent delegation mechanism and use only the fields and result channels it exposes.

- Schedule the complete independent set in the same controller turn and wave.
- If one delegation invocation accepts multiple task items, submit the wave as one fan-out. Otherwise emit one delegation per worker through the mechanism's supported concurrent scheduling.
- Deliver the shared Goal/Constraints/Contract separately when supported; otherwise repeat it in each assignment, pass a handoff reference every worker can read, or intentionally use a supported context fork. Never rely on inherited conversation history.
- If the available mechanism cannot execute the selected fan-out concurrently, report that limitation instead of claiming parallel execution.

Ordinary concurrent reads, shell commands, or other non-agent operations do not satisfy an explicit subagent-parallelization request.

The controller remains responsible for:

- answering questions through a runtime-native controller/subagent channel
- preventing scope drift
- coordinating discovered overlap
- deciding whether to sequence follow-up work
- tracking runtime outcomes

If no runtime-native communication channel is available, the subagent returns **NEEDS_CONTEXT** with the exact missing information instead of assuming or polling for controller input.

Status labels such as **DONE**, **DONE_WITH_CONCERNS**, **NEEDS_CONTEXT**, and **BLOCKED** are best-effort text self-reports, not trusted schema or completion proof. The controller validates the runtime outcome, report evidence, artifact identity, integration result, and final checks. Never force a blocked agent to retry unchanged.

## Dependency Barriers

Dispatch is not completion. Before any dependent review, aggregation, fix, or integration consumes output, the controller establishes one barrier for the complete dependency set:

1. Identify every required producer and its runtime result channel.
2. Receive each producer's foreground result, completion notification, or final runtime result through the active runtime's supported channel. Never poll or sleep-loop; wait for the runtime's completion signal. Do not treat scheduling, running state, partial text, or a self-reported status label as completion.
3. Read each final result or report and confirm it is available, readable, evidence-backed, identity-matched when persistent scratch is used, and satisfies the agreed output contract.
4. Before proceeding, reconcile the list of dispatched workers against the results received, so no worker is missing or counted twice. Proceed only when every required result is consumable or an explicit degraded-path policy says how to continue. Otherwise keep dependent work blocked and handle failed, missing, or incompatible results before consuming them.

Unrelated work may continue, but its output is not an input until its own dependency barrier passes. Logical dependencies always sequence regardless of runtime isolation.

## Phase 4 — Review and Integrate

After the dependency barrier passes, read every required result before editing or dispatching dependent work.

Check:

- did each task meet its acceptance criteria?
- did any agent exceed scope?
- did two agents edit the same file or contract?
- did one result invalidate another?
- are there duplicated abstractions or inconsistent naming?
- are there follow-up tasks that must now be sequenced?

For large, production-impact slices, optionally dispatch one read-only task reviewer in a separate wave.

Use handoff references that every receiving agent can resolve from its execution context and workspace. Avoid external script or prompt dependencies.

- Include exact target/scope in the brief, concrete evidence in the implementation report, and exact target/evidence plus the relevant diff package in the review package.
- State repository/worktree, path visibility, and persistent artifact identity.
- Record who owns temporary handoff cleanup; by default, the controller cleans it after all consumers and dependency barriers finish.

Do not force reviewer dispatch for every small task.

When a review identifies a fix, resuming the original implementer is optional and runtime-dependent. Resume only when the runtime supports it and the context still matches the same plan, task, source context, and requested scope. Otherwise dispatch a fresh focused task with the current findings and source context. Apply the dependency barrier again before any re-review or integration consumes the fix result.

Spec compliance comes before code quality. First verify that the work matches the assignment; then review whether it is maintainable.

Use `references/review-integration.md` for integration gates.

## Phase 5 — Verify Centrally

Subagents do not own final verification. The controller runs the final checks after integrating the combined work.

Run only the relevant tests/checks for the changed scope unless the user asked for broader verification.

Final output must state:

- what was parallelized
- what changed
- what was verified
- unresolved risks or follow-up decisions, if any

## Red Flags

Stop and regroup if any of these appear:

- agents need each other's unfinished outputs
- several agents would concurrently write the same file or shared state without explicit runtime isolation, merge, and conflict handling
- assignment says “update all” or uses broad globs without file boundaries
- subagent prompt depends on hidden conversation history
- agent returns work outside its scope
- agent asks a question that reveals missing requirements
- two agents solve the same concept differently
- review finds spec gaps but integration proceeds anyway
- final verification is skipped because agents “said it passed”

Parallel execution is a coordination technique, not a substitute for ownership.
