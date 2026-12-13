---
name: github-pr-review
description: "Use when drafting a GitHub pull request review, or when submitting selected findings from an existing PR review draft. PR 리뷰 초안 작성, PRF-* 항목 제출, GitHub review payload 검수/승인."
---

# GitHub PR Review

Review GitHub pull requests in explicit modes: draft, submit selected draft findings, or YOLO draft-and-submit/request-changes/approve when the user explicitly opts in.

## Non-Negotiables

```text
RESOLVE DRAFT VS SUBMIT VS YOLO MODE BEFORE REVIEW WORK.
NO GITHUB MUTATION DURING DRAFT MODE.
NO SUBMISSION WITHOUT AN EXISTING PRF-* DRAFT, EXCEPT YOLO MODE'S SAME-RUN DRAFT.
NO USER-APPROVAL BYPASS OUTSIDE EXPLICIT YOLO MODE.
YOLO MODE ONLY WHEN THE RESOLVED CLASSIFIER RETURNS VALID MODE `yolo`.
NO NEW FINDINGS DURING NORMAL SUBMIT MODE.
YOLO MODE WITH ZERO ACTIONABLE FINDINGS MUST APPROVE THE PR UNLESS APPROVAL IS FORBIDDEN, EXCEPT SELF-AUTHORED PRS MUST FALL BACK TO COMMENT.
YOLO MODE OWNS THE REVIEW EVENT.
YOLO MODE WITH BLOCKING MUST FIX MUST REQUEST CHANGES, EXCEPT SELF-AUTHORED PRS MUST FALL BACK TO COMMENT.
ALWAYS ANSWER THE USER IN KOREAN.
```

## Required Capabilities

Draft and mode resolution require:

- authenticated GitHub provider read access through `gh`
- bounded process execution for `uv` (runs the classifier on Python 3.15t) and `gh`; pass raw user input as one argument after `--` or over stdin, never by unquoted shell interpolation
- access to this skill's bundled `scripts/detect_mode.py` through the active skill-resource mechanism

Normal Submit additionally requires a structured user-input mechanism for exact-payload approval. Any Submit or YOLO mutation additionally requires authenticated GitHub Review API write access.

Choose tools by their exposed capability, not by an assumed product-specific name. Resolve the bundled classifier from this skill's own resources, never relative to the target repository's working directory; references call the resulting absolute or runtime-resolved path `<classifier-path>`.

Run `uv run --script --python 3.15t "<classifier-path>" -- "<raw latest user input>"` with a bounded timeout. Only exit code `0` plus well-formed JSON whose `mode` is exactly `draft`, `submit`, or `yolo` is an explicit classification. Exit code `1` plus `"mode": null` means no explicit keyword and permits normal Draft/Submit intent resolution. A missing `uv`, interpreter, or script, timeout, malformed JSON, inconsistent output, or any other status is a classifier failure: it never enables YOLO. If the user requested YOLO, stop that path; otherwise retain Draft as the safe default and require normal Submit barriers.

An ambiguous request uses the available structured user-input mechanism with only Draft and Submit choices. Normal Submit uses a separate structured exact-payload approval gate. If structured user input is unavailable, Draft remains available, but ambiguous publication intent and normal Submit must stop before mutation. Ordinary prose is never a substitute for either structured interaction.

## Supporting References

Open only the reference needed for the current mode:

- `references/mode-selection.md` — classify user intent as Draft, Submit, YOLO, or ambiguous.
- `references/draft-mode.md` — read-only PR review workflow and draft output contract.
- `references/submit-mode.md` — selected finding submission workflow and GitHub mutation guardrails.
- `references/yolo-mode.md` — same-run draft and review-event submission/approval workflow without user inspection.
- `scripts/detect_mode.py` — explicit `draft`/`submit`/`yolo` mode keyword classifier.
- `references/payload-approval.md` — exact preview and mandatory structured exact-payload approval gate for normal Submit mode.

## Use When

Use this skill for:

- drafting a GitHub pull request review
- resolving a PR from a number, branch name, or current branch
- producing stable review finding IDs for later submission
- submitting selected `PRF-*` findings from an existing draft
- running explicit `yolo` draft-and-submit/request-changes/approve in one pass
- preserving excluded review context for future reviewers

Do not use this as a generic code review workflow when there is no GitHub PR context.

## Step 1 — Resolve Mode From User Input

Before inspecting the PR, reading a diff, or preparing a payload, classify the user's latest request.

```text
first word is exact `draft` or `draft,`
    └─ Draft mode

first word is exact `submit` or `submit,`
    └─ Submit mode

first word is exact `yolo` or `yolo,`
    └─ YOLO mode: draft, choose review event, and submit/approve in one run without a structured exact-payload approval gate

unclear whether the user wants review analysis or GitHub publication
    └─ Ambiguous: use a structured mode-selection interaction, then continue in the selected mode
```

Use `references/mode-selection.md` for the exact classifier. Resolve `<classifier-path>` from this skill's bundled resources and run it first; explicit `draft`, `submit`, and `yolo` classifications override LLM inference, while the defined no-keyword result falls back to normal Draft/Submit intent resolution.

If mode is ambiguous, do not ask in ordinary prose and stop. Use a structured mode-selection interaction with Draft and Submit choices, then continue the chosen workflow after the answer. YOLO is never an ambiguous-mode choice because it requires an explicit successful classifier result.

## YOLO Mode Summary

YOLO mode runs Draft mode, then owns the GitHub Review API event: approve clean PRs, request changes for high-confidence blocking `Must Fix` findings, and comment otherwise. If a self-authored PR would require `APPROVE` or `REQUEST_CHANGES`, submit the review with `COMMENT` instead.

Hard boundaries:

- only use when the resolved classifier returns a valid mode `yolo` result for the user's latest input
- do not infer YOLO mode from uppercase `YOLO`, suffixes like `yolox`, later words like `XXX yolo`, or synonyms such as “auto”, “바로 제출”, or “검수 없이”; `yolo,` is the only allowed punctuation form
- do not use a structured exact-payload approval gate
- still validate PR context, anchors, file paths, payload shape, and GitHub mutation scope before submitting
- if any selected finding cannot be faithfully submitted, stop before mutation and report the blocker
- if the same-run draft finds no actionable findings and validation shows no failing or pending merge-blocking checks, submit exactly one `APPROVE` review without asking, unless the same request explicitly forbids approval or the self-authored PR fallback below applies
- if any selected finding is a high-confidence blocking `Must Fix`, submit exactly one `REQUEST_CHANGES` review without asking, unless the self-authored PR fallback below applies
- if the PR author login equals the current viewer login, GitHub may reject `APPROVE` and `REQUEST_CHANGES`; when Event Mode would choose either event for a self-authored PR, use `COMMENT` instead and still submit the review content
- use `COMMENT` for non-blocking findings, uncertain evidence, pending or unclear validation, or explicit comment-only behavior

YOLO mode submits every actionable draft finding by default unless the same YOLO request explicitly includes or excludes IDs/categories. It does not require the user to preselect `COMMENT` vs `REQUEST_CHANGES`; Event Mode in `references/yolo-mode.md` controls that decision.

Use `references/yolo-mode.md` for the full workflow.

## Global Language Rule

- Always answer the user in Korean.
- Draft findings are Korean by default.
- GitHub review comments are Korean by default.
- Use English for GitHub comments only when the user explicitly requests English in the current invocation.
- Keep identifiers unchanged: file paths, function names, APIs, commands, branch names, and `PRF-*` IDs.

## Draft Mode Summary

Draft mode analyzes a PR and reports findings to the user only.

Hard boundaries:

- never mutate GitHub
- never submit, approve, request changes, comment, edit, merge, close, reopen, label, or assign
- never run `gh pr review`, `gh pr comment`, `gh pr merge`, `gh pr edit`, or mutating `gh api`
- never publish local changes with `git commit` or `git push`

Draft mode must:

1. confirm local repository context with non-mutating checks
2. resolve the target PR
3. read existing PR context before the diff
4. inspect the diff and validation evidence
5. report actionable findings with stable `PRF-*` IDs
6. attach a submission target to every actionable finding: `inline`, `file`, or `general`
7. list behaviors reviewed but deliberately not judged under a "검토 후 보류한 항목" section, without `PRF-*` IDs

Use `references/draft-mode.md` for the full workflow and output format.

## Draft Finding Contract

Every actionable finding that might later be submitted must include:

```md
- `PRF-001` [Must Fix] <summary>
  - Submission target: inline | file | general
  - Inline anchor: `path/to/file.ts:42` (`side: RIGHT`) <!-- inline only -->
  - File: `path/to/file.ts` <!-- file only -->
  - Risk: <what can go wrong>
  - Suggested fix: <concrete fix>
```

Rules:

- Collect existing `PRF-*` IDs before assigning new ones.
- New IDs start after the highest observed numeric suffix.
- Never reuse an ID for a different concern.
- Do not assign IDs to metadata, context summaries, validation observations, declined-to-judge items, or final assessment.
- If no faithful inline diff anchor exists, write `Inline anchor: unavailable` and explain why.

## Submit Mode Summary

Submit mode publishes selected findings from an existing draft. It is not a second review pass.

Submit mode requires a completed draft in the current conversation with actionable `PRF-*` IDs.

Hard boundaries:

- never create new findings
- never materially rewrite or strengthen draft findings
- inspect the diff only to validate selected anchors and file paths
- submit exactly one GitHub PR review only after the structured exact-payload approval gate authorizes the latest preview
- never use `APPROVE` in normal Submit mode, and do not merge, close, reopen, label, assign, edit, commit, or push

Submit mode must:

1. validate that a usable draft exists
2. resolve included and excluded `PRF-*` IDs from the user's instruction
3. validate selected submission targets
4. preserve excluded review context when findings are not submitted
5. compose exact inline comments, top-level body, and API payload
6. show the exact preview
7. run the structured exact-payload approval gate
8. submit only after approval
9. report the observed submission result

Use `references/submit-mode.md` for selection, validation, excluded-context, and result rules.
Use `references/payload-approval.md` for the approval preview and structured exact-payload approval gate in normal Submit mode.
