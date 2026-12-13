# Mode Selection

Resolve the user's latest request before doing review work. The possible modes are Draft, normal Submit, YOLO, and Ambiguous.

## Explicit Keyword Classifier

Resolve this skill's bundled `scripts/detect_mode.py` through the active skill-resource mechanism, never relative to the target repository working directory. Call the resulting absolute or runtime-resolved path `<classifier-path>`, then run it before LLM intent inference with `uv run --script --python 3.15t` and a bounded timeout:

```sh
uv run --script --python 3.15t "<classifier-path>" -- "<raw latest user input>"
```

Pass the raw input without unquoted shell interpolation. Exit code `0` and well-formed, internally consistent JSON whose `"mode"` is `"draft"`, `"submit"`, or `"yolo"` means the user explicitly selected that mode. Exit code `1` plus `"mode": null` means no explicit keyword was found; continue normal Draft/Submit/Ambiguous inference below.

A missing `uv` or Python 3.15t interpreter, unresolved/missing script, timeout, malformed JSON, inconsistent fields, or any status other than the two defined outcomes is a classifier failure. It never enables YOLO. Stop an explicit YOLO request without mutation and report the classifier failure; otherwise keep Draft as the safe default or apply the full normal Submit workflow.

The script's rule is case-sensitive and first-word exact. It accepts lowercase `draft`, `submit`, or `yolo` as the first whitespace-delimited word. It also accepts exactly one trailing comma as a separator: `draft,`, `submit,`, or `yolo,`. It rejects uppercase, suffixes such as `yolox`, `submitx`, `drafting`, `yolo모드`, comma-plus-suffix forms such as `yolo,review`, and later words such as `XXX yolo`.

Examples:

- `draft review PR #123`
- `draft, PR #123 봐줘`
- `submit PRF-001`
- `submit, PRF-002 제외하고 제출해`
- `yolo, review PR #123`

Do not infer YOLO mode from uppercase, suffixes, later words, or synonyms such as `auto`, `자동`, `한번에`, `바로 제출`, `검수 없이`, or `no approval`.

YOLO mode means: run Draft mode, choose the GitHub Review API event from the same-run findings, then submit or approve without a structured exact-payload approval gate. Use `references/yolo-mode.md`.

Use Draft mode when the user asks to analyze or review a PR without explicit publication wording.

Examples:

- `review this PR`
- `PR #123 봐줘`
- `이 브랜치 리뷰해줘`
- `문제 있는지 확인해줘`
- a PR number or branch name by itself

Use Submit mode when the user asks to publish selected draft findings to GitHub.

Examples:

- `PRF-001 올려`
- `PRF-002 제외하고 제출해`
- `submit the review comments`
- `post all findings`
- `request changes로 제출해`

Treat these as Submit mode only after validating that a usable draft exists in the current conversation. If no usable draft exists, report that the user must run Draft mode first.

## Ambiguous Requests

A request is ambiguous when both interpretations are plausible.

Examples:

- `리뷰 코멘트 달아줘`
- `이거 리뷰해줘, 필요하면 올려줘`
- `저번 것 처리해줘`
- `코멘트 작성해줘`

When ambiguous, use a structured mode-selection interaction. Do not ask in ordinary prose and stop.

Offer one mode-selection question with exactly these publication-safety choices:

1. `Draft review only` — Analyze the PR and report findings in chat without writing to GitHub.
2. `Submit existing draft findings` — Publish selected `PRF-*` findings from an existing current-conversation draft after structured exact-payload approval.

Recommended default: `Draft review only`.

Do not offer YOLO here. Exact first-word `yolo` or `yolo,` would already have produced an explicit successful classifier result, so YOLO cannot be an ambiguous choice.

After the user answers:

- If Draft is selected, continue Draft mode in the same turn.
- If Submit is selected, validate the current-conversation Submit prerequisite, then continue normal Submit mode.
- Freeform text or a typed third path does not authorize publication or bypass any safety gate. If a later message starts a new explicit `yolo` request, classify that latest raw input again before considering YOLO.

## Do Not Infer Publication Permission

These are not approval to submit GitHub comments:

- the user invoked this skill
- the user said `review this PR`
- the user selected Submit mode
- the user selected `PRF-*` IDs
- a previous message sounded positive
- the user asked for automatic submission without explicit first-word `yolo` or `yolo,`

Outside explicit YOLO mode, GitHub mutation still requires the exact payload preview and structured exact-payload approval gate from `payload-approval.md`.
