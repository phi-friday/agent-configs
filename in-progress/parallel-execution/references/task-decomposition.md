# Task Decomposition

Parallel execution starts by proving tasks are independent.

## Independence Test

A task can run in parallel when all are true:

- it has a clear target file, artifact, subsystem, or failure group
- it can complete without another task's unfinished output
- any concurrent writes have disjoint ownership, unless the active runtime explicitly guarantees isolation/merge and conflict handling for the overlap
- it does not change a shared contract another task depends on
- success can be reviewed independently
- final integration can be verified after all required results pass their dependency barrier

Read-only overlap is safe because it does not create a write conflict. Shared files, repositories, or worktrees alone are not proof of a conflict; concurrent mutation is the risk. Runtime isolation can make overlapping writes mechanically safe only when merge and conflict handling are also explicit. It never makes logical dependencies independent.

If any answer is uncertain, sequence the tasks or split further.

## Grouping Patterns

Good parallel groups:

| Work | Split by |
|---|---|
| Failing tests | test file, feature area, or root-cause domain |
| Codebase investigation | subsystem or question |
| Mechanical edits | disjoint files or packages |
| Reviews | artifact, diff range, or concern type |
| Implementation | independent plan tasks with stable interfaces |

Bad parallel groups:

- multiple agents concurrently writing the same core module without runtime-guaranteed isolation, merge, and conflict handling
- one agent defining types while another consumes those types
- several agents investigating symptoms that may share one root cause
- broad “fix all tests” tasks
- tasks with unclear ownership boundaries

## Sequencing Rules

Sequence when:

```text
Task B needs Task A's output to be correct.
Task A changes a public contract Task B consumes.
Tasks need the same write-owned file or migration without guaranteed isolation/merge/conflict handling.
One decision should govern all implementations.
```

Dispatch is a scheduling event, not completion. If a dependent task consumes producer output, the controller must pass the dependency barrier in the main skill first: receive each foreground result, completion notification, or final runtime result through a supported channel, then confirm every required result is readable, evidence-backed, identity-matched when applicable, and contract-valid. Do not assume polling exists. A started job, partial result, or text status label is insufficient.

Parallelize when:

```text
Tasks touch different files.
Tasks answer independent questions.
Tasks can coordinate through a small explicit contract.
Tasks only need final integration after completion.
```

## Fan-Out

Dispatch the full set of independent tasks in the same controller turn and wave. Use one multi-item fan-out when the available delegation mechanism supports it; otherwise issue one delegation per worker through its supported concurrent scheduling. If the mechanism cannot execute the selected fan-out concurrently, report that limitation instead of claiming parallel execution. Concurrent ordinary non-agent operations are not a substitute.

Do not hardcode a concurrency count or serialize independent work merely to keep a wave small. Control integration risk with narrow assignments, explicit write ownership, and the pre-flight conflict gate. Split into later waves only for logical dependencies, shared-contract decisions, concurrent-write risk, or an active runtime boundary.

## Task Card Shape

Shared context owns Goal, Constraints, and Contract. Before dispatch, every task assignment fits this shape:

```md
# Target

Exact files, symbols, tests, or subsystem. Include explicit non-goals and write ownership.

# Change

One concrete change or question, plus the existing pattern and shared-contract context needed for this slice.

# Acceptance

Observable result, evidence, and report shape the controller can review.
```
