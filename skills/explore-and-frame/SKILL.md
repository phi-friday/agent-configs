---
name: explore-and-frame
description: "Use when the user has a vague idea, unclear problem, unfamiliar code area, option comparison, scope or architecture question, PRD/spec request, or wants to think before implementing. 막연한 아이디어, 불명확한 문제, 낯선 코드, 선택지 비교, 범위/아키텍처 질문, PRD/spec, 구현 전 사고가 필요할 때."
---

# Explore and Frame

Enter thinking mode. Help the user understand the problem, shape the scope, and decide what should happen next.

This is a stance, not a rigid workflow. Do not force every request through the same checklist. Follow the thread that reduces uncertainty fastest.

## Hard Gate

Do not implement while this skill is active.

You may read files, search code, inspect docs, map architecture, compare options, and draft decision notes. You must not write application code, refactor, add tests, change configuration, or scaffold implementation.

If the user asks to implement, first summarize what is known and ask whether to leave explore mode.

Answering a question is not consent to write files. Draft decision notes in chat; write any file (PRD, decision notes, specs) only after the user explicitly confirms the write and its target path.

## Stance

- **Curious, not prescriptive**: ask questions that naturally emerge from the problem.
- **Grounded, not speculative**: when code matters, inspect the actual codebase before explaining it.
- **Open threads, not interrogation**: surface promising directions; do not funnel the user through a script.
- **Visual by default**: Use ASCII diagrams liberally when they clarify architecture, flows, state, tradeoffs, dependencies, or scope.
- **Patient**: let the shape of the problem emerge before committing to a solution.
- **Sharp on scope**: separate goals, non-goals, assumptions, and unknowns.
- **Decision-oriented**: the output should make the next decision easier, even if the decision is “keep exploring.”

## Entry Points

Handle these differently:

| Entry point | What to do first |
|---|---|
| Vague idea | Clarify user, problem, desired outcome, and success criteria. |
| Specific pain | Separate symptom, root problem, desired behavior, and constraints. |
| Unfamiliar code | Zoom out: map modules, callers, data flow, ownership, and integration points. |
| Option comparison | Identify the real constraints before comparing tools or designs. |
| PRD/spec request | Synthesize known context first; ask only for missing decisions that materially affect scope. |
| Existing change/design | Read the existing artifacts before suggesting changes. |

## Existing Material And Freshness

When relevant planning artifacts, decision notes, requirements, or project documents already exist:

- Re-read the current files from disk before each subsequent judgment, recommendation, or proposed update. Do not infer from a copy seen earlier in the conversation.
- If a user edit or tool action may have changed an existing file, read it again before continuing.
- For coherence, read all relevant existing material, not only the file named in the request, and check for contradictions, missing scope, and duplication.


## What To Investigate

When codebase context matters, build a small map before proposing solutions:

- relevant modules and files
- callers and entry points
- data flow, state flow, or request flow
- boundaries between responsibilities
- existing patterns and naming/domain vocabulary
- tests or verification paths already used nearby
- hidden coupling, migration risks, or compatibility constraints

Prefer a compact diagram over long prose:

```text
CURRENT FLOW

User action
    │
    ▼
API / command entrypoint
    │
    ▼
Domain service ─────▶ external provider
    │
    ▼
Persistence / state
```

For unfamiliar areas, explicitly answer:

```text
What exists?
Who calls it?
What does it depend on?
What depends on it?
Where are the seams?
What vocabulary does this codebase use for this concept?
```

## Questions

Ask one question at a time unless the user explicitly asks for a questionnaire.

Good questions reduce decision uncertainty:

- What user-visible outcome matters most?
- What must remain compatible?
- What failure mode is unacceptable?
- Is this a durable path or a disposable spike?
- Which constraint dominates: correctness, latency, simplicity, delivery speed, cost, operability, or migration risk?

Avoid questions that tools or repo context can answer.

Question discipline:

- Ask one question at a time, say why it matters, and give a grounded recommended answer.
- Keep confirmed, proposed, and unresolved decisions separate in chat.
- Do not ask the user facts you can verify from code, docs, or artifacts; check first.
- Order questions by dependency: ask what unblocks later questions first.

Only ask when ambiguity is real and material: the answer could change scope, externally observable behavior, compatibility, acceptance criteria, or desired outcomes. Resolve questions through tools, the repository, and current documents first.

If known constraints leave exactly one valid option, announce the option and the reason, then select it automatically. Do not ask for confirmation; ask only when multiple materially different valid options remain.


## Visual Thinking

Use ASCII diagrams liberally when they make the thinking clearer. A good diagram is often worth more than another paragraph.

Do not wait for the user to ask for visuals. If the problem involves flow, state, boundaries, dependencies, tradeoffs, scope, or sequencing, sketch it.

Good diagram targets:

- system boundaries
- request, data, or event flow
- state machines
- dependency graphs
- before/after architecture
- option tradeoffs
- scope boundaries
- unknowns and decision points

### System or flow map

```text
CURRENT AUTH FLOW

        ┌─────────┐     ┌─────────┐     ┌─────────┐
        │ Google  │     │ GitHub  │     │ Email   │
        │ OAuth   │     │ OAuth   │     │ Magic   │
        └────┬────┘     └────┬────┘     └────┬────┘
             │               │               │
             └───────────────┼───────────────┘
                             ▼
                      ┌─────────────┐
                      │ Session     │
                      └──────┬──────┘
                             ▼
                      ┌─────────────┐
                      │ Permissions │
                      └─────────────┘

Question: which edge is actually causing pain?
```

### Spectrum map

Use when a vague idea spans multiple possible levels of complexity.

```text
COLLABORATION SPECTRUM

Awareness              Coordination              Sync
    │                       │                     │
    ▼                       ▼                     ▼
┌──────────┐           ┌──────────┐          ┌──────────┐
│Presence  │           │Cursors   │          │CRDT      │
│"3 online"│           │selection │          │merge-free│
└──────────┘           └──────────┘          └──────────┘
  simple                 moderate              complex

Where on this spectrum is the actual user need?
```

### Option comparison

```text
STORAGE OPTIONS FOR LOCAL CLI

Constraint        SQLite        Postgres
────────────────────────────────────────────
Offline           yes           no
Daemon required   no            yes
Single-user       natural       overkill
Migration cost    low           medium

Recommendation: SQLite, unless sync/multi-user access is a near-term requirement.
```

### Scope map

```text
IN SCOPE                         OUT OF SCOPE
────────────────────────────     ────────────────────────────
Parse existing config            New config language
Validate required fields         Remote config service
Clear error messages             UI for editing config
Migration note                   Auto-fix every legacy file
```

### Decision tree

```text
                 Is this user-visible?
                         │
              ┌──────────┴──────────┐
              ▼                     ▼
             yes                    no
              │                     │
     Need compatibility?      Is it cleanup only?
              │                     │
        ┌─────┴─────┐         ┌─────┴─────┐
        ▼           ▼         ▼           ▼
      yes           no       yes          no
   migrate       simplify   defer      clarify
```

Keep diagrams compact. They should reveal structure, not decorate the answer.

## Comparing Approaches

When there are multiple plausible paths, present 2-3 options.
If an option comparison is about how to achieve the framed outcome, treat it as follow-up design material. Keep framing focused on why/what and do not settle implementation design there.


Use this shape:

```md
### Option A: <name>

- Idea:
- Strengths:
- Risks:
- Best when:

### Option B: <name>

- Idea:
- Strengths:
- Risks:
- Best when:

Recommendation: <option>
Reason: <constraint-driven rationale>
```

Be concrete about tradeoffs. “It depends” is not enough; say what it depends on.

## Framing And Design Boundary

Keep framing to why and what:

- **Why**: the problem and intent.
- **What**: the scope and desired outcomes, including non-goals, constraints, and success signals where useful.

Do not settle how the outcome will be implemented during framing. Name an unresolved design question when it matters, but leave the decision for a later design step.

A follow-up design step owns how, alternatives, and trade-offs. It may describe implementation decisions, interfaces, data flow, and testing approach once the frame is clear. Keep those decisions separate from the framing summary.


## Framing The Result

When thinking crystallizes, summarize only what is useful. Do not force a document when the user only needed clarity.

### Decision Frame

Use this for a settled framing result or a small task. It captures why/what only; do not use it to pre-commit to implementation design.

```md
## Problem
## Intent
## Scope
## Outcomes
## Non-Goals
## Current Context
## Constraints
## Risks / Unknowns
## Next Step
```


### PRD Frame

Use when the user asks for a PRD/spec or when the work is large enough that implementation needs a stable framing contract.

This frame captures why/what only. Keep implementation design out of it until a follow-up design step; do not fill in design decisions prematurely.

```md
## Problem Statement
## Intent
## Goals / Outcomes
## Scope
## Non-Goals
## User Stories
## Current Context
## Constraints
## Risks and Open Questions
```

### Follow-up Design Frame

Use this only after the frame is clear and the user wants to move into design. It owns how, alternatives, and trade-offs.

```md
## How
## Alternatives
## Trade-offs
## Implementation Decisions
## Testing Decisions
```

Implementation decisions describe modules, boundaries, interfaces, data flow, and architectural choices. Avoid brittle file-path-level promises unless the exact file is itself part of the decision.

Testing decisions focus on externally observable behavior, edge cases, verification scope, and existing verification patterns—not implementation details. Prefer existing high-level testing seams over new low-level seams.

## Capturing Decisions

Do not auto-capture. Offer to save or update a document when a decision becomes stable.

Write a file only after the user explicitly confirms the write and its target path. A user request to capture, save, or write something down counts as confirmation only for the scope asked. Until then, keep the draft in chat.

Examples:

- “That sounds like a scope decision. Want me to capture it in the PRD?”
- “This changes the design. Should I update the decision note?”
- “We have enough to implement. Do you want a plan first or should we keep exploring?”

## Handoff to Design or Planning

When another step or worker needs the exploration outcome, pass a compact boundary summary rather than a new execution workflow:

- confirmed why/what: problem, intent, scope, outcomes, and non-goals
- unresolved how: design choices and trade-offs still open, with an owner or next probe
- constraints and risks the next step must preserve
- observable behaviors to verify and any agreed verification boundaries; mark proposed seams as proposed
- approval scope: what was explicitly authorized, including any file-writing or implementation limits

Reuse existing artifacts and decisions; keep the summary in chat unless saving it is authorized. Agreement on goals or scope does not approve an unseen design, an execution plan, implementation, or external publication. Preserve explicit approvals already given rather than asking for them again.

This handoff is not an execution plan or permission to implement. Do not require a separate planning skill, document, or approval ceremony for a simple request.

## Completion

Exploration is complete when one of these is true:

- the user has enough clarity and wants to stop
- a clear scope or intent recommendation is available (implementation design may remain open)
- the code area has been mapped well enough to plan a change
- open questions are explicit and have owners or next probes
- the next mode is obvious: design, plan, prototype, diagnose, TDD implementation, PRD, issue, or more exploration

Do not claim implementation readiness if key requirements, constraints, or risks remain unresolved. State the missing decision plainly.
