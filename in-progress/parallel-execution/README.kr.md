# parallel-execution

[English](README.md) | [한국어](README.kr.md)

독립적인 작업을 여러 subagent에 분산하고, controller가 통합과 최종 검증을 책임지는 in-progress 스킬이다.

## 구성

```text
parallel-execution/
├─ SKILL.md
├─ SKILL.kr.md
├─ README.md
├─ README.kr.md
└─ references/
   ├─ task-decomposition.md
   ├─ subagent-prompts.md
   └─ review-integration.md
```

## 파일 역할

- `SKILL.md`: 기본 스킬 정의와 병렬 실행 checklist.
- `SKILL.kr.md`: `SKILL.md`의 한국어판.
- `README.md`: 영어 원본 README.
- `README.kr.md`: 이 README의 한국어 번역본.
- `references/task-decomposition.md`: 병렬화 가능한 task와 순차화해야 하는 task를 구분하는 기준.
- `references/subagent-prompts.md`: self-contained subagent assignment 작성 기준과 template.
- `references/review-integration.md`: subagent 결과 검토, 증거 기반의 multi-session plan 재개, conflict 확인, 최종 검증 기준.

## 사용 범위

사용할 때:

- 독립적인 implementation task가 여러 개 있을 때
- 서로 다른 file/subsystem의 failure를 나눠 조사할 때
- codebase investigation이나 review를 병렬화할 때
- 겹치지 않는 파일의 mechanical edit를 분산할 때

핵심 규칙:

```text
분해 → self-contained dispatch → 결과 검토 → 통합 → 중앙 검증
```

subagent는 자기 task를 수행하고 보고한다. 통합과 최종 검증은 controller가 수행한다.

## Contract note

- contract는 independence, shared Goal/Constraints/Contract, slice별 Target/Change/Acceptance, dependency barrier, integration, final verification을 정의한다.
- 독립 작업 전체를 같은 controller turn과 wave에서 dispatch한다. 지원되면 하나의 multi-item fan-out을 사용하고, 그렇지 않으면 사용 가능한 concurrent scheduling mechanism으로 worker마다 delegation 하나를 보낸다.
- 일반 non-agent operation의 동시 실행은 subagent fan-out을 대신하지 않는다. 노출된 field와 result channel만 사용하고 concurrency count를 hardcode하지 않는다.
- 작고 형태가 같은 작업은 worker당 하나의 slice로 묶고(reviewer는 여전히 파일별로 확인), conflict gate 결과는 task 쌍 표로 기록하며, worker는 추가 위임을 하지 않고, 리뷰는 "Declined to judge" 항목을 나열한다.
- 내용을 붙여 넣기보다 읽을 수 있는 path/reference로 handoff한다. isolated worktree/checkout을 쓸 때는 handoff 파일을 repo 밖 absolute path에 두고 controller를 통해 통합한다. polling이나 sleep loop를 쓰지 말고 runtime의 completion signal을 기다리며 dispatch한 worker와 받은 result를 대조한다.
- 큰 slice의 리뷰는 필요할 때만 read-only reviewer를 사용한다. 모든 handoff는 receiver의 execution context와 workspace에서 읽을 수 있어야 하고 persistent artifact identity와 cleanup ownership을 기록해야 한다.
- 여러 session/context reset에 걸친 plan은 identity, source에 연결된 완료 증거, ruling, 다음 dependency-ready task를 갖는 허가된 durable 실행 기록을 재사용한다. 재dispatch 전에 저장 상태를 대조하고 다른 plan의 기록은 보존하며 증거가 없으면 unproven으로 둔다. 짧은 일회성 작업에는 ledger가 필요 없다.

## 레퍼런스 출처

이 스킬은 다음 레퍼런스를 바탕으로 정리했다.

- `obra/superpowers/skills/subagent-driven-development`
- `obra/superpowers/skills/dispatching-parallel-agents`
- `mattpocock/skills/skills/engineering/implement-spec`

## 참고한 파일

다음 파일이 업데이트되면 이 스킬도 다시 검토한다.

- `references/obra/superpowers/skills/subagent-driven-development/SKILL.md`
- `references/obra/superpowers/skills/subagent-driven-development/implementer-prompt.md`
- `references/obra/superpowers/skills/subagent-driven-development/task-reviewer-prompt.md`
- `references/obra/superpowers/skills/subagent-driven-development/scripts/task-brief`
- `references/obra/superpowers/skills/subagent-driven-development/scripts/review-package`
- `references/obra/superpowers/skills/dispatching-parallel-agents/SKILL.md`
- `references/mattpocock/skills/skills/engineering/implement-spec/SKILL.md`

원본 저장소의 라이선스 고지는 루트 `NOTICE.md`를 따른다.
