# Subagent Prompts

Subagents must receive all context required for their slice. Never rely on inherited controller conversation history.

## Prompt Requirements

Every wave has one logical shared context with:

- **Goal** — what the whole wave accomplishes
- **Constraints** — rules and decisions shared by every task
- **Contract** — stable interfaces, ownership boundaries, and output expectations

Every assignment uses **Target**, **Change**, and **Acceptance** and includes:

- exact target files, symbols, tests, or artifacts
- the slice-specific change or investigation
- relevant context and existing patterns
- constraints and non-goals
- expected output format and evidence
- whether edits are allowed or read-only
- instruction to skip project-wide gates, formatters, and final verification
- Do not delegate to subagents or start further agents; do all of the work yourself, in multiple passes if the target is large, and say so in your report.

Deliver shared context through the active runtime: serialize it separately when supported, repeat it in each assignment, pass a runtime-readable handoff path, or intentionally use a supported context fork. If the runtime has no controller/subagent communication channel and information is missing, return **NEEDS_CONTEXT** with the exact question instead of guessing.

Do not ask a subagent to infer its task from a large plan. Extract the exact slice.

Pass paths and references the worker can read instead of pasting large content. Do not duplicate the shared context in each assignment when a readable handoff reference already carries it.

For larger slices, use a handoff reference every receiving agent can resolve from its execution context and workspace.

Briefs contain exact target and constraints; implementation reports contain concrete evidence; review or diff-evidence packages contain exact target/evidence. State repository/worktree and path visibility, and assign cleanup ownership. The controller owns cleanup unless a named task accepted it before dispatch.

For a handoff, report, or review package that persists beyond the current dispatch or may be read after context compaction, record plan identity, task identity, and source context—including repository/worktree and relevant input artifact or revision—in the artifact itself. Consumers verify the match before use. Ephemeral same-dispatch output does not need durable scratch metadata.

## Shared Context Template

The logical shared context uses these top-level headings. Deliver it separately when supported; otherwise repeat it in each assignment, reference a readable handoff, or intentionally use a supported context fork:

```md
# Goal

<What the whole batch accomplishes.>

# Constraints

<Rules and decisions shared by every task.>

# Contract

<Shared interfaces, boundaries, and output expectations.>
```

## Implementation Assignment Template

Every task assignment uses the required `# Target`, `# Change`, and `# Acceptance` top-level headings:

```md
# Target

<Exact files/symbols/artifacts. Explicit non-goals.>

# Change

<Step-by-step change, relevant context, existing patterns, and boundaries.>

- Do not touch <files/areas>.
- Do not run project-wide build/test/lint or formatters.
- Do not perform final verification; report suggested checks instead.
- Use a runtime-native controller/subagent channel for questions; otherwise return NEEDS_CONTEXT with the exact missing information.
- Use only a runtime-readable handoff reference for large requirement/report artifacts.
- Do not delegate to subagents or start further agents; do all of the work yourself, in multiple passes if the target is large, and say so in your report.

# Acceptance

<Observable result the controller can inspect.>

Return:
- Status: DONE | DONE_WITH_CONCERNS | NEEDS_CONTEXT | BLOCKED
- Files changed
- What changed
- Concerns or assumptions
- Suggested verification for controller
```

## Investigation Assignment Template

```md
# Target

<Exact files/subsystem/logs/artifacts to inspect. Mark the task read-only and state explicit non-goals.>

# Change

<Specific question to answer and context required to answer it.>

- Read-only: do not edit files.
- Do not run project-wide gates.
- Do not broaden beyond this subsystem unless required to answer the question.
- Do not delegate to subagents or start further agents; do all of the work yourself, in multiple passes if the target is large, and say so in your report.

# Acceptance

Return:
- Answer
- Evidence with file paths and line references
- Unknowns
- Recommended next step
```

## Review Assignment Template

```md
# Target

<Exact files, diff, artifact, or implementation report. State explicit non-goals.>

# Change

Read-only review. Include the self-contained review goal, requirements, criteria, focus, known risks, and compatibility constraints.

- Do not edit unless explicitly asked to patch in a later task.
- Do not run project-wide gates.
- Keep transcript size low: point to a runtime-readable handoff for larger context.
- Do not delegate to subagents or start further agents; do all of the work yourself, in multiple passes if the target is large, and say so in your report.

# Acceptance

For every actionable finding, return:
- Severity: Critical | Important | Minor
- Exact `file:line` or artifact evidence
- Concrete risk
- Required action

- Declined to judge: list behaviors you examined but deliberately did not rule on, one line each with the reason (out of scope, needs a product decision, insufficient evidence). Write "none" if empty. The requester decides each item.

Also return strengths and assessment: approved | with fixes | not ready.
```

## Status Meanings

- **DONE**: best-effort claim that the task completed within scope.
- **DONE_WITH_CONCERNS**: best-effort claim that work completed but a correctness, scope, or maintainability concern remains.
- **NEEDS_CONTEXT**: specific information is required before proceeding safely.
- **BLOCKED**: task cannot be completed as assigned.

These are text self-reports, not trusted schema or runtime-completion proof. The controller validates the runtime outcome, evidence, artifact identity, integration, and final checks. Treat `DONE_WITH_CONCERNS` as requiring controller review before integration.

## Common Prompt Failures

- too broad: “fix all tests”
- hidden context: “use the approach we discussed”
- missing boundaries: no files or non-goals
- missing output contract: no way to integrate result
- asking subagent to verify the whole project
- assigning concurrent writes to the same file without runtime-guaranteed isolation, merge, and conflict handling
