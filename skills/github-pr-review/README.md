# github-pr-review

[English](README.md) | [한국어](README.kr.md)

`github-pr-review` is an in-progress skill for GitHub PR review drafting, controlled review submission, and explicit YOLO draft-and-submit/request-changes/approve.

It treats review drafting, normal GitHub publication, and YOLO publication as separate modes. The mode is resolved from the user's input first; ambiguous requests use a structured mode-selection interaction and then continue in the selected mode.

## File Layout

```text
github-pr-review/
├─ SKILL.md
├─ SKILL.kr.md
├─ README.md
├─ README.kr.md
├─ references/
│  ├─ mode-selection.md
│  ├─ draft-mode.md
│  ├─ submit-mode.md
│  ├─ yolo-mode.md
│  └─ payload-approval.md
└─ scripts/
   └─ detect_mode.py
```

## File Roles

- `SKILL.md`: Base skill definition, mode summary, and safety-critical contracts.
- `SKILL.kr.md`: Korean translation of `SKILL.md`.
- `README.md`: English README.
- `README.kr.md`: Korean README.
- `references/mode-selection.md`: Rules for classifying user input as Draft, Submit, YOLO, or ambiguous.
- `references/draft-mode.md`: Read-only PR review workflow (head-commit check, repository coding-standards discovery, `spec-silent` labeling) and draft output format including declined-to-judge items.
- `references/submit-mode.md`: Selected `PRF-*` submission workflow and mutation scope.
- `references/yolo-mode.md`: Same-run draft and review-event submit/request-changes/approve workflow, enabled only when the classifier returns explicit mode `yolo`.
- `references/payload-approval.md`: Exact preview format and mandatory structured exact-payload approval gate for normal Submit mode.
- `scripts/detect_mode.py`: Bundled classifier for explicit `draft`, `submit`, and `yolo` mode keywords, resolved from this skill's own resources.

## Requirements

Draft requires authenticated `gh` read access, bounded `uv` (Python 3.15t)/`gh` process execution, and access to the bundled classifier. Normal Submit additionally requires structured user input and GitHub Review API write access; YOLO requires write access but bypasses only the structured payload-approval gate.

- Select tools by capability rather than product-specific names.
- Resolve bundled files from the active skill's resources, never from the target repository working directory.
- Classifier failures never enable YOLO.
- If structured user input is unavailable, Draft remains read-only and normal Submit stops before mutation.
- Normal Submit preserves and submits only the exact payload bytes approved through the latest structured gate; YOLO alone bypasses that gate.

## Scope

Use this skill when:

- reviewing a GitHub PR without submitting comments
- creating stable `PRF-*` review finding IDs
- preparing a handoff from draft findings to later submission
- submitting selected findings from an existing draft
- running explicit `yolo`/`yolo,` draft-and-submit/request-changes/approve without a user inspection gate
- preserving intentionally excluded review context

Do not use it as a generic code review skill without a GitHub PR target.

## Core Flow

```text
user input
    │
    ▼
resolve mode
    │
    ├─ Draft mode ──▶ read context → review diff → report PRF-* findings in chat only
    │
    ├─ Submit mode ─▶ select PRF-* → validate anchors → preview exact payload → structured approval → submit
    │
    └─ YOLO mode ───▶ draft → choose event → request changes for blockers, comment otherwise, approve when clean; self-authored PR approve/request changes fall back to comment
```

Core rule:

```text
resolve mode → use explicit `draft`/`submit`/`yolo` keywords when present → never bypass structured approval unless the resolved classifier returns valid mode `yolo`
```

## Reference Sources

This skill's Draft workflow also draws on these references:

- `mattpocock/skills/skills/engineering/code-review/SKILL.md`
- `obra/superpowers/skills/requesting-code-review/code-reviewer.md`
- `obra/superpowers/skills/subagent-driven-development/scripts/review-package`

## Reference Files

Review this skill again when these files change:

- `references/mattpocock/skills/skills/engineering/code-review/SKILL.md`
- `references/obra/superpowers/skills/requesting-code-review/code-reviewer.md`
- `references/obra/superpowers/skills/subagent-driven-development/scripts/review-package`

<!-- publish-skills:reference-commits:start -->
## Reference Commits

Published against these submodule commits.

- `references/mattpocock/skills`: `4ae2317ddb22b046e26455e4f9c9b3aaaf62212d`
- `references/obra/superpowers`: `22f0b463e7a5e579904dd6211a520321035526f7`
<!-- publish-skills:reference-commits:end -->

License notices for the original repositories are covered by the root `NOTICE.md`.
