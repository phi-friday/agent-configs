# Payload Approval

Normal Submit mode requires exact content approval through a structured exact-payload approval gate before any GitHub-mutating command runs.

This approval gate does not apply to explicit YOLO mode. YOLO mode is enabled only when the resolved classifier returns a valid `"mode": "yolo"` result for the user's latest input and follows `yolo-mode.md`.

Selecting `PRF-*` IDs is not approval to submit. Submit wording in the current or a prior request, ordinary prose, freeform text, an option/ID named outside the latest structured interaction, or permission to run a shell command is not approval.

## Required Preview

Before the structured exact-payload approval gate, show the exact payload that will be posted.

Use this structure:

````md
## 리뷰 제출 전 검수

- Repository: `<owner>/<repo>`
- PR: #<number> <url>
- Viewer / PR author: `<viewer-login>` / `<author-login>`
- Head commit: <headRefOid used as `commit_id`>
- 제출 예정 항목: <PRF-001, PRF-003>
- 인라인 항목: <PRF-001 or 없음>
- 상위 본문 항목: <PRF-003 or 없음>
- 제외 항목: <PRF-002 or 없음>
- Requested GitHub Review API event: <COMMENT | REQUEST_CHANGES>
- Effective GitHub Review API event: <COMMENT | REQUEST_CHANGES>
- 제출 방식: <review comments | request changes; explain self-authored PR fallback when requested/effective differ>
- 제출 언어: <Korean by default; English only if explicitly requested>
- 인라인 코멘트 수: <n>
- 제외 컨텍스트: <details block included | 없음>
- Review body first line: `리뷰 상태: 코멘트(COMMENT)` | `리뷰 상태: 수정 요청(REQUEST_CHANGES)`
- API: `POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews`

## 실제 GitHub 인라인 코멘트

### `PRF-001` — `path/to/file.ts:42` (`side: RIGHT`)

```md
<exact GitHub inline comment body to submit>
```

## 실제 GitHub 상위 리뷰 본문

```md
<exact non-empty top-level review body to submit>
```

## 실제 GitHub API payload

```json
{
  "event": "COMMENT",
  "body": "<exact top-level review body above>",
  "commit_id": "<headRefOid>",
  "comments": [
    {
      "path": "path/to/file.ts",
      "line": 42,
      "side": "RIGHT",
      "body": "<exact inline comment body above>"
    }
  ]
}
```
````

If there are no inline comments, omit `comments` from the payload.

If the repository identity, PR number, viewer or author login, selected IDs, requested/effective event, head SHA, or payload changes after preview approval, the approval is invalid. Do not submit the old payload; rebuild the full preview and repeat the structured exact-payload approval gate.

Normal Submit never offers or serializes `APPROVE`. If a self-authored PR cannot receive `REQUEST_CHANGES`, the preview must show `COMMENT` in the actual payload and explicitly state that approval submits review comments instead of the requested event.

If the submission language is not Korean, include a Korean inspection section before the actual GitHub content. If the submission language is Korean, do not duplicate the same content in a separate Korean inspection copy.

## Structured Exact-Payload Approval Gate

Immediately after the preview, launch the runtime's structured exact-payload approval interaction. Do not add extra prose between the preview and the interaction.

The approval question must state that approval posts the exact shown inline comments, top-level body, and API payload to the displayed repository and PR.

Offer exactly these choices:

1. `Approve this exact GitHub review payload and submit to GitHub`
2. `Do not submit`

Recommended default: `Do not submit`.

Only an explicit selection of the first option in this structured interaction, attached to the latest complete preview, permits the GitHub-mutating command. If the runtime provides no structured-input capability mapped in the SKILL adapter, stop before mutation.

## If The User Does Not Approve

Do not submit when:

- the user chooses `Do not submit`
- the user asks for wording changes
- the user adds or removes IDs
- the user changes submission mode or language
- the response is ambiguous
- the response is ordinary prose or freeform text
- the user repeats prior submit wording, selects finding IDs, names an option/ID outside the latest gate, or grants shell-command permission
- the response belongs to an earlier preview or interaction

If the user requests changes, revise the payload, show the full exact preview again, and run a new structured exact-payload approval gate.

## Approval Binding And Byte Preservation

The JSON content inside the latest preview's payload fence defines the approved UTF-8 byte sequence. After approval, serialize that sequence byte-for-byte to a runtime-created temporary file or provide those same bytes on stdin to `gh api --input -`. Do not parse and re-encode, reformat, reorder keys, change escaping or newlines, append a trailing newline, template, merge, or otherwise transform the approved bytes.

Immediately before POST, compare the bytes about to be sent with the approved sequence. A mismatch invalidates approval. Do not invoke `gh api` until the exact approved bytes have been materialized for input. Keep a temporary file only through the POST response and any required post-read or reconciliation; remove it after that outcome has been captured.

## Payload Shape

Use `line`/`side` anchors, plus `start_line`/`start_side` for ranges. Do not use diff `position` when a line/side anchor is available.

With inline comments:

```json
{
  "event": "COMMENT",
  "body": "리뷰 상태: 코멘트(COMMENT)\n\n인라인 리뷰 코멘트를 남겼습니다.",
  "commit_id": "<headRefOid>",
  "comments": [
    {
      "path": "path/to/file.ts",
      "line": 42,
      "side": "RIGHT",
      "body": "`PRF-001` ..."
    }
  ]
}
```

With only file/general findings:

```json
{
  "event": "COMMENT",
  "body": "리뷰 상태: 코멘트(COMMENT)\n\n<selected file/general findings>",
  "commit_id": "<headRefOid>"
}
```

For range comments, include both optional fields:

```json
{
  "path": "path/to/file.ts",
  "start_line": 40,
  "start_side": "RIGHT",
  "line": 42,
  "side": "RIGHT",
  "body": "`PRF-001` ..."
}
```
