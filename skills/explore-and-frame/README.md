# explore-and-frame

[English](README.md) | [한국어](README.kr.md)

`explore-and-frame` is an in-progress skill for pre-implementation exploration, problem framing, code-context discovery, option comparison, and PRD/decision-note drafting.

Its goal is not to “start building immediately.” Its goal is to clarify what should be built and why before implementation begins.

## File Layout

- `SKILL.md`: The actual skill definition. Its description includes both English and Korean so English and Korean requests can both trigger it.
- `SKILL.kr.md`: Korean translation of `SKILL.md`; use it as the source for reviewing or editing the skill in Korean.
- `README.md`: English source README explaining which reference elements were selected and how they were combined.
- `README.kr.md`: Korean translation of this README.

## Composition

This skill combines four reference roles with a small set of general planning-hygiene rules.

```text
brainstorming                       → questions and requirement clarification
openspec-explore                    → free-form exploration stance + strong visualization
historical zoom-out (removed)       → mapping the existing code at a higher level
to-spec (formerly to-prd)           → compressing settled decisions into a PRD/decision frame

                explore-and-frame
        explore → visualize → map context → frame why/what → (when needed) design how/alternatives/trade-offs
```

It does not copy `brainstorming`’s heavy approval procedure for every task, and it keeps the flexibility of `openspec-explore`’s exploration stance. To keep exploration from ending vaguely, it adds `historical zoom-out`’s code-context mapping and `to-spec`’s documentation frame.

## Decision Rules And Boundaries

- **Freshness**: If relevant planning artifacts, decision notes, requirements, or project documents exist, re-read the current files from disk before each subsequent judgment, recommendation, or proposed update. Never rely on a stale conversational copy.
- **Sole option**: If known constraints leave exactly one valid option, announce the option and why, then choose it automatically. Ask only when multiple materially different valid options remain.
- **Material ambiguity**: Ask questions only when the answer could change scope, externally observable behavior, compatibility, acceptance criteria, or outcomes. Resolve what tools, repository context, and current documents can answer without asking.
- **Write confirmation**: Answering a question is not consent to write files. Decision notes are drafted in chat; any file (PRD, notes, specs) is written only after the user explicitly confirms the write and target path. A "capture/save" request confirms only the scope asked.
- **Question discipline**: One question at a time, with why it matters and a grounded recommended answer; confirmed / proposed / unresolved decisions kept separate; facts verifiable from code, docs, or artifacts are checked, not asked; questions ordered by dependency.
- **Boundary**: Framing captures why/what—problem, intent, scope, and outcomes. A follow-up design step captures how, alternatives, and trade-offs. Do not settle design during framing.
- **Handoff**: When a next step or worker needs it, carry confirmed why/what, unresolved how, constraints/risks, observable verification goals, and explicit approval scope. Reuse existing artifacts; goal/scope agreement is not design, plan, implementation, or publication approval, and a handoff does not require a new planning skill or file.


## Elements Taken From Each Reference

### `obra/superpowers/brainstorming`

Elements taken:

- Confirm intent, constraints, and success criteria before implementation.
- Ask one question at a time.
- Split possible approaches into 2–3 options with tradeoffs and a recommendation.
- Check the user’s goal and current project context first.
- Apply a YAGNI stance to cut unnecessary scope.

Adaptations:

- The original hard gate, spec storage, commit, and user-approval loop are not copied as-is.
- This skill is for exploration and framing, so documents are saved only when the user wants them.
- The question procedure is reduced from a checklist to “ask the one question that reduces the largest uncertainty.”

### `Fission-AI/OpenSpec` `openspec-explore`

Elements taken:

- The view that exploration is a stance, not a workflow.
- Explore mode for thinking, researching, forming hypotheses, comparing options, and summarizing without implementation.
- Keeping multiple threads open instead of forcing the user’s idea into one direction.
- Grounding code-related exploration in the actual codebase.
- The `Use ASCII diagrams liberally` principle.
- Visualizing problem space, current structure, options, risks, and unknowns.
- Offering to capture decisions instead of automatically saving them.
- The `Planning a Change` / Guardrails idea from `skills/openspec-explore/SKILL.md`: do not write artifacts or implement while exploring; capture only when the user asks. This grounds the write-confirmation rule.

The visual side directly reflects these patterns:

| OpenSpec pattern | Form in this skill |
|---|---|
| architecture sketch | `System or flow map` |
| collaboration spectrum example | `Spectrum map` |
| option table | `Option comparison` |
| scope visualization | `Scope map` |
| decision path | `Decision tree` |

Adaptations:

- OpenSpec-specific CLI commands, named change artifacts, and other system dependencies were removed.
- Only visualization and exploration patterns that work in general codebases and general work conversations remain.
- “Update planning material” is generalized into “offer to save a decision note or PRD.”

### `mattpocock/skills` historical `zoom-out` (removed)

Elements taken:

- Look one level above the details before diving into unfamiliar implementation.
- Identify related modules, callers, data flow, dependencies, and seams first.
- Explain using the project’s domain vocabulary.

Adaptations:

- The original is close to a very short instruction.
- This skill expands it into a `What To Investigate` section that makes code-exploration checks explicit.
- It connects that exploration to later option comparison and PRD/decision framing instead of stopping at explanation.

### `mattpocock/skills` `to-spec` (formerly `to-prd`)

Elements taken:

- Compress conversation and codebase understanding into a PRD-style document.
- Separate problem, goals, user stories, implementation decisions, and testing decisions.
- Write implementation decisions around modules, interfaces, boundaries, and data flow.
- Write testing decisions around external behavior, verification scope, and existing high-level testing seams, not implementation details.
- Keep framing's why/what separate from follow-up design's how/alternatives/trade-offs; do not pre-decide design in framing.


Adaptations:

- The original includes publishing to an issue tracker; this skill does not require publishing.
- A PRD is not always produced. It is an option when the exploration result is stable enough or when the user asks for one.
- The intent to avoid excessive file paths and snippets is preserved, but generalized to allow paths when a decision is tied to specific files.

## Role Split Inside The Final Skill

```text
1. Entry Points
   - brainstorming requirement clarification
   - openspec-explore handling of many entry points

2. What To Investigate
   - historical zoom-out (removed) code-context mapping
   - openspec-explore codebase grounding

3. Questions
   - brainstorming one-question-at-a-time
   - questions focused on goal, constraints, and success criteria

4. Visual Thinking
   - openspec-explore ASCII-diagram-heavy exploration
   - flow, spectrum, option, scope, and decision-tree patterns

5. Comparing Approaches
   - brainstorming comparison of 2–3 approaches
   - constraint-driven recommendation

6. Framing The Result
   - to-spec (formerly to-prd) PRD structure
   - added decision frame for smaller tasks
   - follow-up design frame for how/alternatives/trade-offs

7. Capturing Decisions
   - openspec-explore’s “offer instead of auto-saving” stance
8. Decision Rules
   - re-read relevant existing material from disk before each subsequent judgment
   - announce and automatically select the sole valid option
   - ask only about ambiguity that materially changes the decision

9. Framing And Design Boundary
   - framing: why/what (problem, intent, scope, outcomes)
   - follow-up design: how/alternatives/trade-offs
```



## Intentionally Excluded

- Implementation-phase instructions
- Test-writing instructions
- OpenSpec-specific CLI usage
- GitHub issue publishing procedure
- Mandatory commit procedure
- A rule that every exploration must end in a PRD
- A procedure that forces a user-approval gate at every step

This skill handles only exploration and framing before implementation, not the entire implementation process.

## Reference Files

Review this skill again when these files change:

- `references/obra/superpowers/skills/brainstorming/SKILL.md`
- `references/obra/superpowers/skills/brainstorming/visual-companion.md`
- ~~`references/obra/superpowers/skills/brainstorming/spec-document-reviewer-prompt.md`~~ (removed upstream; replaced by `builder-check-prompt.md`; no element of it is used here)
- `references/Fission-AI/OpenSpec/src/core/templates/workflows/explore.ts`
- `references/Fission-AI/OpenSpec/openspec/explorations/explore-workflow-ux.md`
- `references/mattpocock/skills/skills/engineering/to-spec/SKILL.md`
- Historical upstream source for the removed `zoom-out` concept: https://github.com/mattpocock/skills/blob/694fa30311e02c2639942308513555e61ee84a6f/skills/engineering/zoom-out/SKILL.md (commit-pinned historical reference, not a current replacement)
- `references/Fission-AI/OpenSpec/skills/openspec-explore/SKILL.md`
- `references/Fission-AI/OpenSpec/skills/openspec-update-change/SKILL.md`
- `references/Fission-AI/OpenSpec/skills/openspec-propose/SKILL.md`


<!-- publish_skills:reference-commits:start -->
## Reference Commits

Published against these submodule commits.

- `references/Fission-AI/OpenSpec`: `a959be77cf045ea3156dc5089c9e2f1d6ce9ce70`
- `references/mattpocock/skills`: `4ae2317ddb22b046e26455e4f9c9b3aaaf62212d`
- `references/obra/superpowers`: `22f0b463e7a5e579904dd6211a520321035526f7`
<!-- publish_skills:reference-commits:end -->

## License Note

The reference repositories use the MIT License. If original text, checklists, templates, or scripts are substantially copied or modified into this repository, keep the notice in the root `NOTICE.md`.
