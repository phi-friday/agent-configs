# Submit Mode

Normal Submit mode publishes selected findings from an existing draft. It must never be used as an independent review command. YOLO mode is defined separately in `yolo-mode.md`.

## Prerequisite

A usable draft must already exist in the current conversation.

Stop immediately if:

- no completed draft exists for the target PR
- the draft has no actionable `PRF-*` IDs
- the target PR or repository is ambiguous
- requested IDs are unknown
- selected inline findings lack exact anchors
- selected file/general findings lack enough text to submit faithfully
- an ID collision maps one `PRF-*` ID to different concerns

Never inspect the diff to discover or revise findings. Diff inspection is allowed only to validate selected anchors and file paths.

## Selection Rules

Parse the user's latest instruction plus any command arguments.

Supported intents:

- include only: `PRF-001만`, `PRF-001 PRF-003만 포함`, `include PRF-002`
- exclude: `PRF-002 제외`, `except PRF-003`, `PRF-001 빼고`
- mixed: include set minus exclude set
- submit/post/upload with no explicit selection: include all actionable current draft findings

If the user indirectly refers to a finding, such as `그것만` or `그건 제외`, resolve it only when the current conversation makes the target ID unambiguous.

If selection is ambiguous, ask one concise clarification question before any GitHub mutation.

If selection resolves to an empty set, stop and report that there is nothing to submit.

Selectable IDs include:

- current actionable draft IDs
- prior excluded-context IDs surfaced by the latest draft, when there is enough text to submit faithfully

Do not include draft sections that are not review points: PR metadata, context summaries, validation observations, or final assessment, unless the user explicitly asks to include them in the top-level review body.

## Context Confirmation

Before preparing the payload, re-confirm with non-mutating checks:

```sh
pwd
git status --short --branch
git branch --show-current
git remote -v
gh repo view --json nameWithOwner,url
gh api user --jq .login
gh pr view <number> --json number,title,state,isDraft,author,baseRefName,headRefName,headRefOid,url,reviewDecision,mergeStateStatus
```

Record an immutable mutation snapshot containing repository `nameWithOwner`, PR number, PR author login, viewer login, `headRefOid`, selected `PRF-*` IDs, requested and effective event, and the exact payload bytes. Use those values before composing the preview so the approved payload already shows the effective GitHub Review API event.

Use these commands only to validate selected inline anchors and file paths against the PR diff:

```sh
gh api "repos/{owner}/{repo}/pulls/<number>/files" --paginate --jq '.[].filename'
gh pr diff <number> --patch --color never
```

## Target Validation

For each selected finding, extract `Submission target: inline | file | general` from the draft.

`inline` requires:

- `path`
- `line`
- `side: RIGHT | LEFT`
- optional `start_line` and `start_side` together for ranges

Confirm the path exists in the PR diff and the target line is on the requested side. Do not move anchors, choose nearby lines, or infer missing fields during Submit mode.

Record the `headRefOid` used for validation and include it as `commit_id` in the payload. If the PR head changes before submission, stop, rebuild the payload, and repeat approval.

`file` requires:

- `path` exactly as it appears in the PR diff or selected draft context

Do not invent a line number for `file` findings.

`general` requires enough draft text to submit faithfully without a file or line anchor.

If validation fails, stop before approval and report the blocked IDs.

## Compose Review Content

Inline comment bodies:

- include only selected `inline` findings
- preserve each selected `PRF-*` ID at the start
- preserve severity, file/function context, risk, and suggested fix from the draft when present
- do not mention excluded IDs unless a prior excluded-context ID is now selected for visible submission
- do not add new findings
- do not renumber IDs

Top-level review body:

- must be non-empty when `event` is `COMMENT` or `REQUEST_CHANGES`
- must start with `리뷰 상태:`. Use one of these labels:
  - `리뷰 상태: 코멘트(COMMENT)`
  - `리뷰 상태: 수정 요청(REQUEST_CHANGES)`
- includes selected `file` findings
- includes selected `general` findings
- includes excluded-context details when needed
- does not duplicate selected inline findings already in `comments[]`
- if there are only inline findings and no excluded context, use the event label first, then a short summary such as `인라인 리뷰 코멘트를 남겼습니다.`

## Excluded Review Context

If one or more draft IDs are excluded, preserve a compact note in the top-level body.

Carry forward still-relevant prior excluded-context entries unless the same ID is selected for visible submission or the latest draft says the exclusion is obsolete.

Default Korean block:

```md
<details>
<summary>제외된 리뷰 컨텍스트 (제출하지 않음)</summary>

이 draft 리뷰 항목들은 검토했지만 의도적으로 제출하지 않았습니다. 새로운 근거가 제외 결정을 무효화하지 않는 한 후속 리뷰에서 다시 제기하지 마세요.

이번 리뷰에서 새로 제외:

- `PRF-002` — 사용자 선택으로 제외됨; 기술적 판단은 제공되지 않았습니다. 원본 draft: <severity/file/summary>.

이전 제출에서 유지:

- `PRF-004` — <recorded exclusion reason>. 원본 draft: <severity/file/summary>.

</details>
```

Rules:

- Use the user's stated exclusion reason when provided.
- If the user excludes an ID without a reason, use `사용자 선택으로 제외됨; 기술적 판단은 제공되지 않았습니다.`
- Never invent a technical resolution for an excluded item.
- Omit the block when there are no newly excluded IDs and no carried-forward prior exclusions.

## Mutation Protocol

After the mandatory structured exact-payload approval gate in `payload-approval.md`, submit at most one GitHub PR review POST. This gate applies to normal Submit mode only; explicit YOLO mode follows `yolo-mode.md`, but it uses the same preflight, byte-preservation, post-read, and reconciliation rules.

### Immediate Preflight

Immediately before mutation, re-read the authenticated repository identity, PR number and author, current viewer, and PR `headRefOid`. In normal Submit, re-derive the selected IDs and requested/effective event from the latest approved interaction and byte-compare the materialized payload input with the exact approved payload. In YOLO, derive them from the frozen same-run mutation snapshot and compare against its frozen payload bytes.

Compare every field with the immutable mutation snapshot:

- repository `nameWithOwner`
- PR number
- `headRefOid`
- viewer login and PR author login
- selected `PRF-*` IDs
- requested and effective event
- exact payload bytes

Any difference invalidates approval. Do not POST; rebuild the payload, show a new full preview, and repeat the structured exact-payload approval gate. In YOLO mode, any difference stops the old mutation and requires rebuilding and revalidating the same-run payload.

### One POST

For normal Submit, the source byte sequence is the exact payload in the latest approved preview from `payload-approval.md`. For YOLO, it is the exact payload frozen in the same-run mutation snapshot. Materialize that source sequence byte-for-byte, then issue one POST:

```sh
gh api -X POST "repos/{owner}/{repo}/pulls/<number>/reviews" --input "<temporary-payload-file>"
```

The byte-identical stdin form `--input -` is also allowed. Capture the complete provider response and command/transport status. Do not regenerate or transform the payload between preflight and POST.

Rules:

- Use `COMMENT` by default.
- Use `REQUEST_CHANGES` only when the user explicitly requests it, the PR author login differs from the viewer login, and the user approves that exact effective event in the payload preview.
- For a self-authored PR, GitHub rejects `REQUEST_CHANGES`; if the user requested request changes, set the effective event to `COMMENT`, disclose the fallback in the preview/result, and still submit the selected findings as review comments after approval.
- Never use `APPROVE` in normal Submit mode; it is YOLO-only.
- Do not use `gh pr review` for inline comments; it cannot submit the `comments[]` inline-review payload.
- Do not use `gh pr comment` unless the user explicitly approves a separate fallback plan.
- Never merge, close, reopen, label, assign, edit, commit, or push.

### Provider Post-Read

When POST returns a review identity, read that exact review and its comments from the provider before reporting success:

```sh
gh api "repos/{owner}/{repo}/pulls/<number>/reviews/<review-id>"
gh api "repos/{owner}/{repo}/pulls/<number>/reviews/<review-id>/comments" --paginate
```

Verify repository and PR endpoint, review author, commit, effective event/state (`COMMENT` → `COMMENTED`, `REQUEST_CHANGES` → `CHANGES_REQUESTED`, `APPROVE` → `APPROVED` in YOLO), exact body, and the complete inline-comment multiset including body and every approved anchor field. A returned identity without an exact post-read match is not success.

### Ambiguous Transport Reconciliation

If the transport times out, disconnects, or otherwise leaves acceptance unknown, never blind-retry the POST. Record the attempt window, list provider reviews for that exact PR, and read each plausible candidate plus all its comments. Reconcile the one attempted POST against the exact repository, PR, viewer/author, commit, effective event/state, body, and complete comment multiset.

Classify and report:

- `success` — the returned review identity post-reads exactly, or reconciliation finds one exact matching provider review associated with the attempt
- `failed` — the provider definitively rejected the request before accepting a review
- `unknown` — reconciliation is unavailable/incomplete or cannot determine whether acceptance occurred
- `ambiguous` — multiple exact candidates or conflicting provider evidence prevent attribution

Never claim exactly-once delivery. Include the returned or candidate review identity/identities and evidence supporting the classification. Do not retry from `unknown` or `ambiguous`; ask the user to inspect/resolve the provider state before any new submission attempt. Keep the exact temporary payload through post-read/reconciliation, then remove it after the outcome classification and evidence are captured.

## Result Format

Answer in Korean.

```md
## 제출 결과

- 상태: <success | failed | unknown | ambiguous>
- PR: #<number> <url>
- GitHub review identity: <returned/candidate ID and URL, or 없음>
- 제출한 인라인 항목: <PRF-001 or 없음>
- 제출한 상위 본문 항목: <PRF-003 or 없음>
- 인라인 위치: <PRF-001 path/to/file.ts:42 RIGHT or 없음>
- 제외한 항목: <PRF-002 or 없음>
- 유지한 이전 제외 컨텍스트: <PRF-004 or 없음>
- 요청된 제출 방식: <review comments | request changes>
- 실제 제출 방식: <review comments | request changes | 확인 불가>
- GitHub Review API event: <COMMENT | REQUEST_CHANGES | 확인 불가>

## 비고

- <post-read/reconciliation evidence, failure details, fallback note, or omitted if not needed>
```
