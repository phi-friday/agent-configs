# maintainability

[English](README.md) | [한국어](README.kr.md)

`maintainability`는 코드를 쓰는 동안 유지보수성을 지키고, 완료를 보고하기 전에 변경을
점검하는 in-progress 스킬이다: 의존 방향, 접두어 형제 대신 패키지, 소유자별 위치, 선언 방식,
thin wrapper 없음, 단일 출처, 타입 우회 없음, 완전한 제거.

저장소 전용 스킬 두 개(Python·React 저장소용 하나, TypeScript CLI용 하나)를 하나로 합쳤다.
저장소마다 다른 점은 저장소당 설정 파일 하나에 두고, 스킬 자체는 어디서나 같다.

## 구성

```text
maintainability/
├─ SKILL.md
├─ SKILL.kr.md
├─ README.md
├─ README.kr.md
├─ references/
│  ├─ checklist.md
│  ├─ codes.md
│  ├─ configuration.md
│  ├─ noqa.md
│  ├─ python.md
│  ├─ typescript.md
│  └─ frameworks/        alembic, fastapi, pydantic, react, shadcn, sqlalchemy, yargs, zod
└─ scripts/
   ├─ check.ts           진입점
   ├─ resolve.ts         TypeScript import 해석, check.ts가 실행
   ├─ orchestrator/      bun: 설정, 파일 규칙, 판정, --base, 출력
   ├─ python/            Python 엔진(stdlib ast)
   └─ oxlint/            TypeScript 엔진(oxlint JS 플러그인 규칙 하나)
```

## 파일 역할

- `SKILL.md`: 절차(작성 중, 완료 보고 전, 보고), 체크리스트 요약, 먼저 물을 것.
- `SKILL.kr.md`: `SKILL.md`의 한국어판.
- `references/checklist.md`: A–I 글자별 규칙, 이유, 명령, 스크립트 코드.
- `references/codes.md`: `MNT` 코드별로 잡는 것과 알려진 오탐.
- `references/noqa.md`: 다른 도구가 계속 동작하도록 억제 주석을 두는 자리.
- `references/configuration.md`: `.maintainability.toml`의 모든 키.
- `references/python.md`, `references/typescript.md`: 언어별 관례.
- `references/frameworks/`: 패키지당 문서 하나. 저장소가 그 패키지에 의존하면 스크립트가
  목록에 낸다.
- `scripts/check.ts`: 두 엔진과 `rg`, `git`을 동시에 돌리고 결과를 출력한다.

## 필요한 것

- `PATH`에 `bun`, `uv`, `rg`, `git`.
- 처음 실행할 때 `scripts/orchestrator/versions.ts`가 고정한 free-threaded Python(`uv`)과
  oxlint(`bunx`)를 내려받는다. 그다음에는 네트워크가 필요 없다.
- 스킬에도 검사 대상 저장소에도 `package.json`, `node_modules`, 가상환경이 필요 없다.
  스크립트는 임시 폴더에만 쓴다.

## 사용 범위

사용할 때:

- 모듈, 패키지, 모델, 상수, 예외, helper, router, command, 타입을 추가·이동·리팩터링할 때
- 구현, 수정, 리팩터링 완료를 보고할 때
- 브랜치의 유지보수성이나 관례 어긋남을 점검할 때

스크립트는 체크리스트의 보조이고 대신하지 않는다. 놓치기도 하고 잘못 짚기도 한다.

## 핵심 흐름

```text
작성 중:     역할 이름 붙이기 → 그 역할이 사는 곳 찾기 → 거기에, 그 모양으로
완료 전:     check.ts --base → 변경이 닿는 체크리스트 글자
             → 고치기 / 이유 단 noqa / 묻기 → 보고
보고:        고친 것 · 유지한 것(이유) · 확인 필요 · 돌린 검사 · 스크립트 개선 제안
```

## 개발

테스트(`scripts/tests/`, `scripts/python/tests/`)는 원본 저장소에만 있고,
`scripts/publish-skills.ts`가 배포본에서 뺀다. 저장소 루트(`agent-configs`)에서:

```sh
bun test ./in-progress/maintainability          # check.ts 종단 테스트
uv run pytest in-progress/maintainability       # Python 엔진 테스트
bun run lint && bun run typecheck && bun run format:check
uv run ruff check in-progress/maintainability && uv run pyrefly check in-progress/maintainability
```

도구 버전은 `scripts/orchestrator/versions.ts`에만 둔다. 거기서 `OXLINT`를 바꾼 뒤 저장소 루트에서
`bun run sync:oxlint`를 실행한다. 같은 oxlint를 개발 의존성으로 설치하며, 플러그인 타입과 저장소
린트가 거기서 온다. 둘이 다르면 테스트가 실패한다.

설계 결정은 스킬 밖, 저장소 루트의 `maintainability-skill-decisions.md`와
`maintainability-implementation-progress.md`에 기록한다.
