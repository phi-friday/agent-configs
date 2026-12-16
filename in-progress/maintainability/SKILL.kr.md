---
name: maintainability
description: "코드를 추가·이동·리팩터링할 때, 그리고 구현·수정·리팩터링 완료를 보고하기 전 항상: 느슨한 결합, 레이어 방향, 패키지로 묶기, 소유자별 위치, 선언 방식, thin wrapper 제거, 단일 출처, 타입 우회 금지, 완전한 제거. \"유지보수성 점검\", \"이번 브랜치 전수검사\", \"컨벤션 지켜서\", \"모듈 파편화\", \"패키지로 묶어\", \"wrapper 정리\", \"중복 선언 정리\". Use whenever you add, move, or refactor a module, package, model, constant, exception, helper, router, command, or type, and ALWAYS before reporting an implementation, fix, or refactor as done, even if nobody asked; also for maintainability reviews, convention checks, layering checks, and dedupe requests."
---

# Maintainability

같은 구조 피드백이 여러 저장소에서 200번 넘게 나왔고, 정리할 때마다 다음 브랜치가 같은
규칙을 다시 어겼다. 되풀이된 실패는 다음과 같다:

- 불필요한 파편화, 또는 반대로 한 모듈에 너무 많이 모으기
- 하는 일이 없는 wrapper
- 저장소의 기존 컨벤션을 따르지 않는 코드
- 불필요한 타입 시스템 우회
- 패키지로 묶지 않고 `foo_*` 형제 모듈로 나열하기

이 스킬은 코드를 쓰는 동안, 그리고 "끝났다"고 말하기 전에 점검이 일어나게 한다. 두 부분이
있다: 직접 읽는 체크리스트, 그중 일부의 후보를 찾는 스크립트. **스크립트는 보조이고 점검
자체가 아니다.** 놓치기도 하고 잘못 짚기도 한다. 스크립트가 깨끗해도 배치, 중복, 단일
출처, 최소 표면에 대해서는 아무것도 증명하지 않는다.

## 관례 찾기

이 스킬의 경로와 이름은 모두 예시다. 저장소에 없으면 그 역할을 검색해서 이어 간다. 근거가
서로 다르면 이 순서를 따른다.

1. 이 스킬과 references의 규칙: 반복된 피드백을 기록한 것이다.
2. 건드리는 파일에 가장 가까운 `AGENTS.md`(또는 그에 해당하는 문서).
3. 같은 패키지의 현재 형제들 대다수가 공유하는 모양. 두세 개를 열어 세어 본다. 파일
   하나를 베끼지 않는다.
4. 가까운 파일 하나는 가장 약한 근거다. 예외는 대부분 오래된 파일에 있다.

형제의 예외는 그 이유가 내 코드에도 해당할 때만 선례다. 형제가 반반으로 갈리고 우세한
모양이 없으면 세 번째 모양을 만들지 말고 사용자에게 한 줄로 묻는다.

## 작성 중

파일, 모듈 수준 이름, helper를 만들기 전에:

1. **역할에 이름을 붙인다**: model, constant, exception, service, provider, router나
   command, handler, client, 데이터 접근, fixture, helper, 또는 없음.
2. **그 역할이 이미 사는 곳을 찾고** 두세 개를 본다.
3. **거기에, 그 모양으로 둔다.** 소유자가 없을 때만 모듈을 만든다. 내 파일이 접두어가
   같은 두 번째 형제가 되면 그때 정한다: 한 모듈로 합치거나 패키지로 묶는다.
4. **아래로만 import한다.** 아래 레이어가 필요로 하는 타입은 아래로 내린다.
5. 상수, helper, schema, 타입, fixture는 **선언하기 전에 검색한다.**
6. **프레임워크와 라이브러리가 주는 것을 먼저 쓴다.** 직접 만들려는 기능에 해당하는
   옵션이 라이브러리에 없으면 먼저 요구사항을 의심한다.
7. **아무도 요청하지 않은 것을 더하지 않는다**: 테이블, 컬럼, 옵션, fallback, 호환 경로,
   guard. 필요하다고 생각되면 묻는다.

## 완료 보고 전

범위는 브랜치 변경분 + 커밋하지 않은 수정 + 추적되지 않은 파일이다. 사용자가 범위를
좁히면(디렉터리, 레이어, 기능) 그 안만 고친다. 범위 밖에서 찾은 것은 질문이다.

1. **스크립트를 실행한다.** 저장소 안 어디서든:

   ```bash
   bun <이 스킬 디렉터리>/scripts/check.ts --base
   ```

   - `--base`는 기본 브랜치(`origin/HEAD`, 없으면 `main`)와의 merge-base와 비교한다.
     `--base <리비전>`은 그 커밋과 비교한다. `--base`가 없으면 저장소 전체를 보고한다.
     `--base`가 있으면 문장이 바뀐 지적만 보인다. 정의는 본문 한 줄만 바뀌어도 바뀐
     것이고, 새 파일·추적 안 된 파일·이름이 바뀐 파일은 전체가 바뀐 것이다.
     `--whole-files`(`--base`와 함께만)는 바뀐 파일의 바뀌지 않은 줄도 보고한다.
     `--json`은 `{"docs": [...], "findings": [...]}`를 출력한다. `--config <경로>`로
     설정 파일을 지정한다. 없는 파일이면 MNT002다.
   - 경로를 주면 그 아래 파일의 지적만 보고한다. 경로는 실행한 위치 기준이다:
     `check.ts src/foo backend/app/foo`. 검사는 여전히 모든 파일을 읽는다. 복사본이나
     레이어 위반은 경로 밖 파일에 달려 있기 때문이다. `--base` 바로 뒤의 단어는 그
     리비전이므로 경로를 앞에 둔다: `check.ts src/foo --base`.
   - 종료 코드 0: 지적 없음. 1: 지적 있음. 2: 잘못된 인자, 없는 경로, 없는 리비전, 도구
     고장(stderr를 읽는다).
   - `bun`, `uv`, `rg`, `git`이 필요하다. 처음 실행할 때
     `scripts/orchestrator/versions.ts`가 고정한 free-threaded Python(uv)과
     oxlint(bunx)를 내려받는다. 저장소에는 아무것도 쓰지 않는다.
   - 첫 줄들은 읽을 프레임워크 문서다(`Framework docs to read:`). 루트
     `pyproject.toml`(`[project].dependencies`, `[dependency-groups]`)과
     `package.json`(`dependencies`, `devDependencies`)으로 고른다. 다른 의존성 목록은
     읽지 않는다. 스크립트 없이 확인하려면 그
     의존성 이름을 `references/frameworks/`의 파일 이름과 비교한다.

2. **체크리스트를 돈다.** 변경이 닿는 글자마다 `references/checklist.md`의 해당 절을
   읽고 그 절의 확인 명령을 돌린다. 스크립트 규칙이 있는 글자도 한다.
   `references/python.md`나 `references/typescript.md`, 스크립트가 알려 준 프레임워크
   문서도 읽는다.

3. **모든 지적을 처리한다.** 모두 오류다.
   - 맞음: 코드를 고친다.
   - 자명한 오탐: `references/noqa.md`대로 이유를 단 noqa(`# noqa: MNT401 -- 이유`)를
     그 문장에 단다. 한 파일에 여럿이어도 그렇다. 파일 단위 코드(MNT101–103)와,
     한 관례를 따르는 폴더 전체(생성 코드, migration)는 설정의 `[per-file-ignores]`로
     넘긴다. noqa로 지목할 수 있는 문장을 파일·폴더 항목으로 넘기지 않는다.
   - 자명하지 않음: 사용자에게 묻는다.
   - 맞는 지적을 숨기려고 설정이나 스킬을 고치지 않는다. 이유를 단
     `[per-file-ignores]` 항목은 자명한 오탐에만 쓴다.

4. 건드린 파일에서 **읽어서 찾은 것을 고친다.** 내가 만들지 않은 문제도 포함이다.
   찾은 문제는 남은 문제로 보고하지 않고 고친다. "먼저 물을 것"에 해당하면 답을
   기다린다.

5. **변경이 걸리는 저장소 자체 검사를 나열하고**(린터, 타입 검사, 테스트, 생성 타입 동기화)
   통과시킨다. 여기서 돌릴 수 없는 검사도 그 검사가 요구할 수정은 하고, 돌리지 못한 검사
   이름을 적는다.

6. 아래 형식으로 **보고한다.**

## 먼저 물을 것

묻고, 답을 기다린 뒤 계속한다. 혼자 정하고 나중에 알리지 않는다. 질문은 한 메시지로 묶고,
답과 상관없는 일은 먼저 끝낸다.

- 아직 아무도 부르지 않는, 이번 세션에 내가 쓰지 않은 코드 삭제(작업 중일 수 있다).
- 사용자나 다른 코드가 기대는 기능, 명령, 옵션, 출력 필드, 테이블, 컬럼의 제거나 이름 변경.
- 사용자가 정한 범위 밖 파일 수정.
- 아무도 요청하지 않은 추가: 모듈, provider, 의존성, 테이블, 옵션, 린트 규칙.
- 이유가 자명하지 않은 noqa.
- 큰 분리나 이동: 제안하는 트리를 먼저 보여 준다.

## 체크리스트

세부, 이유, 명령: `references/checklist.md`. 스크립트 코드: `references/codes.md`.

| 글자 | 주제 | 스크립트가 돕는 부분 |
| --- | --- | --- |
| A | 결합과 의존 방향: import는 아래로, 다른 시스템 값을 손으로 베끼지 않음, 임시 우회는 한 이음매 뒤에 | MNT201–203 |
| B | 모듈과 패키지: 접두어 형제 없음, 폴더 이름과 같은 모듈 없음, 항목 하나·소비자 하나인 helper 모듈 없음, 과도한 집중 없음 | MNT101–105 |
| C | 소유자별 위치: 모델, 상수, 예외, 설정, fixture마다 집이 하나 | MNT302, MNT303, MNT305 |
| D | 선언 방식과 이름: 형제 관례, 한 개념 한 이름, 한 번 만드는 값은 모듈 수준 | MNT402 |
| E | wrapper와 추상화: 읽기·비교·전달·생성만 하는 함수 없음, 쓰지 않는 Protocol·옵션 없음 | MNT401, MNT702 |
| F | 단일 출처: 정책 값, helper, schema, 타입은 정의 하나 | MNT301, MNT303, MNT304, MNT306–308 |
| G | 타입: cast·억제 대신 좁히기와 schema, 메시지 문자열이 아닌 타입 신호로 분기 | MNT501, MNT502 |
| H | 최소 표면: 테이블, 컬럼, 옵션, 호환 경로마다 밝힌 요구가 있음 | MNT601–603 |
| I | 제거와 교체: 없앤 기능은 아무것도 남기지 않음 | MNT701, MNT702 |

## 설정

저장소는 루트의 `.maintainability.toml`(또는 `.agents/.maintainability.toml`)에
레이어, 배치 규칙, 예외를 적는다. 없으면 범용 규칙만 돈다. 전체 키:
`references/configuration.md`. 저장소 자체 린트 설정이 이 스킬을 가리키게 하지 않는다.
스킬이 도구를 직접 실행한다.

## 보고 형식

바꾼 것을 먼저, 체크리스트 글자별로 `file:line`과 함께 쓴다. 그다음 일부러 유지한 것을
구체적인 이유 하나씩과 함께 쓴다. 질문은 따로 둔다. 닫을 수 있었던 일을 "남은 문제" 목록으로
끝내지 않는다. 마지막 칸에는 스크립트를 개선할 근거를 모은다: 오탐, 놓침, 사용자 지적을
`file:line`과 함께. 반영은 사용자가 스킬에서 한다.

```text
유지보수성 점검: 이번 브랜치 변경분 (base 10b0c1d)

고친 것
- B. src/commands/foo/bar-target.ts, bar-web-url.ts → src/commands/foo/bar/target.ts, web-url.ts
- E. backend/app/services/foo.py:41 설정 값을 비교만 하던 _is_enabled() 제거, 호출부 2곳에서 직접 비교

유지한 것 (이유)
- E. src/foo/client.ts:54 defaultFetch: fetch를 주입 기본값으로 묶음 (noqa: MNT401)
- D. backend/app/foo/bar.py:88 함수 안 select: 조건 CTE가 호출마다 달라짐 (noqa: MNT402)

확인 필요
- F. FooCreateSchema와 FooEditSchema가 같은 정책인지

검증
- bun <skill>/scripts/check.ts --base: 0 findings
- 저장소 검사: ruff, pyrefly, bun typecheck, bun lint, 관련 테스트 결과

스크립트 개선 제안
- 오탐: src/routes/index.tsx:3 MNT301 Route — 파일 라우트마다 Route를 선언하는 프레임워크 관례
```

## AGENTS.md와의 관계

이 스킬은 저장소의 `AGENTS.md`에 더하는 것이고 대신하지 않는다. 거기 있는 이름, import,
오류 처리, 테스트, 문서 규칙은 건드리는 모든 파일에 그대로 적용된다.

## 참고 파일

- `references/checklist.md`: 글자별 규칙, 이유, 명령, 스크립트 코드. 변경이 닿는 모든
  글자의 절을 읽는다.
- `references/codes.md`: MNT 코드별로 잡는 것, 고치는 법, 알려진 오탐.
- `references/noqa.md`: Python·TypeScript·스타일 시트에서 noqa를 두는 자리와 필요한 저장소 설정.
- `references/configuration.md`: 모든 설정 키와 예시.
- `references/python.md`, `references/typescript.md`: 언어별 관례와 스크립트가 각
  언어를 읽는 방식.
- `references/frameworks/<패키지>.md`: 프레임워크 하나의 규칙. 저장소가 그 패키지에
  의존할 때 읽는다.
- `scripts/check.ts`: 스크립트.
