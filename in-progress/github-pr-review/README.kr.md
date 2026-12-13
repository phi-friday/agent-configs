# github-pr-review

[English](README.md) | [한국어](README.kr.md)

`github-pr-review`는 GitHub PR review draft, 통제된 review submission, explicit YOLO draft-and-submit/request-changes/approve를 위한 in-progress skill이다.

Review draft, normal GitHub publication, YOLO publication을 별도 mode로 다룬다. 먼저 user input에서 mode를 resolve하고, ambiguous request는 structured mode-selection interaction을 거친 뒤 선택된 mode를 계속 수행한다.

## 파일 구성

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

## 파일 역할

- `SKILL.md`: 기본 skill 정의, mode summary, safety-critical contract.
- `SKILL.kr.md`: `SKILL.md`의 한국어판.
- `README.md`: 영어 README.
- `README.kr.md`: 한국어 README.
- `references/mode-selection.md`: user input을 Draft, Submit, YOLO, ambiguous로 분류하는 규칙.
- `references/draft-mode.md`: read-only PR review workflow(head commit 확인, repository coding-standards 탐색, `spec-silent` 표시)와 판단 보류 항목을 포함한 draft output format.
- `references/submit-mode.md`: selected `PRF-*` submission workflow와 mutation scope.
- `references/yolo-mode.md`: classifier가 explicit mode `yolo`를 반환할 때만 enable되는 same-run draft and review-event submit/request-changes/approve workflow.
- `references/payload-approval.md`: normal Submit mode의 exact preview format과 mandatory structured exact-payload approval gate.
- `scripts/detect_mode.py`: 이 skill 자체의 resource에서 resolve하는 explicit `draft`, `submit`, `yolo` mode keyword bundled classifier.

## Requirements

Draft에는 authenticated `gh` read access, bounded `uv`(Python 3.15t)/`gh` process execution, bundled classifier 접근이 필요하다. Normal Submit에는 structured user input과 GitHub Review API write access가 추가로 필요하고, YOLO에는 write access가 필요하지만 structured payload-approval gate만 bypass한다.

- Product-specific name이 아니라 capability를 기준으로 tool을 선택한다.
- Bundled file은 target repository working directory가 아니라 active skill의 resource에서 resolve한다.
- Classifier failure는 절대 YOLO를 enable하지 않는다.
- Structured user input을 사용할 수 없으면 Draft는 read-only로 유지하고 normal Submit은 mutation 전에 중단한다.
- Normal Submit은 latest structured gate에서 승인된 exact payload byte만 보존하고 제출하며, YOLO만 해당 gate를 bypass한다.

## Scope

다음에 사용한다.

- GitHub PR을 review하되 comment를 제출하지 않을 때
- stable `PRF-*` review finding ID를 만들 때
- draft finding을 later submission으로 handoff할 때
- existing draft에서 selected finding을 제출할 때
- user inspection gate 없이 explicit `yolo`/`yolo,` draft-and-submit/request-changes/approve를 실행할 때
- 의도적으로 제외된 review context를 보존할 때

GitHub PR target이 없는 generic code review skill로 사용하지 않는다.

## Core Flow

```text
user input
    │
    ▼
resolve mode
    │
    ├─ Draft mode ──▶ context 읽기 → diff review → PRF-* finding을 chat에만 보고
    │
    ├─ Submit mode ─▶ PRF-* 선택 → anchor validate → exact payload preview → structured approval → submit
    │
    └─ YOLO mode ───▶ draft → event 선택 → blocker는 request changes, 그 외 comment, clean이면 approve; self-authored PR approve/request changes는 comment로 fallback
```

핵심 규칙:

```text
mode resolve → explicit `draft`/`submit`/`yolo` keyword가 있으면 사용 → resolved classifier가 valid mode `yolo`를 반환하지 않으면 structured approval bypass 금지
```

## 레퍼런스 출처

이 skill의 Draft workflow는 다음 reference도 참고했다.

- `mattpocock/skills/skills/engineering/code-review/SKILL.md`
- `obra/superpowers/skills/requesting-code-review/code-reviewer.md`
- `obra/superpowers/skills/subagent-driven-development/scripts/review-package`

## 참고한 파일

다음 파일이 업데이트되면 이 스킬도 다시 검토한다.

- `references/mattpocock/skills/skills/engineering/code-review/SKILL.md`
- `references/obra/superpowers/skills/requesting-code-review/code-reviewer.md`
- `references/obra/superpowers/skills/subagent-driven-development/scripts/review-package`

원본 저장소의 라이선스 고지는 루트 `NOTICE.md`를 따른다.
