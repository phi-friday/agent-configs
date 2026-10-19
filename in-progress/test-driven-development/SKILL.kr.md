---
name: test-driven-development
description: "기능, 버그수정, 리팩터링, 동작변경, 공개 API, CLI, UI, 회귀 수정 구현 전에. Use when implementing any feature, bug fix, refactor, behavior change, public API, CLI flow, UI behavior, or regression fix before writing production code."
---

# Test-Driven Development

동작을 검증된 slice 하나씩 만든다.

## Non-Negotiables

```text
실패하는 테스트 전에 PRODUCTION CODE 없음.
올바른 이유로 RED를 보지 않으면 GREEN 없음.
RED 상태에서 REFACTOR 없음.
```

production code를 먼저 썼다면 그것을 “reference”로 계속 고쳐 쓰지 않는다. 구현 경로에서 제거하고 실패하는 테스트부터 다시 시작한다.

## Supporting References

이 파일은 실행 checklist로 유지한다. 해당 주제가 나오면 supporting reference를 연다.

- `references/test-quality.md` — behavior test, public interface, 나쁜 test smell.
- `references/mocking-guidelines.md` — 언제 mock하고, mock을 테스트하지 않는 방법.
- `references/interface-design.md` — 테스트하고 사용하기 쉬운 public interface 설계.
- `references/refactoring.md` — green 이후 behavior를 바꾸지 않는 cleanup.

## Use When

다음에 사용한다.

- 새 기능
- 버그 수정
- 동작 변경
- 안전망이 필요한 refactor
- 새 public API 또는 command/UI flow
- 구현 중 발견한 edge case

root cause를 모르는 bug라면 먼저 root-cause debugging으로 재현하고 원인을 확인한다. 그 다음 TDD로 실패하는 regression test를 만들어 fix를 고정한다.

## Phase 0 — Choose One Behavior

테스트를 쓰기 전에 외부에서 관찰 가능한 동작 하나를 정확히 이름 붙인다.

좋은 behavior statement:

- “rejects empty email”
- “returns cached result until the TTL expires”
- “shows validation errors without submitting the form”
- “retries a transient failure three times, then returns success”

피할 implementation statement:

- “calls `validateEmail`”
- “sets `isValid` to false”
- “invokes payment service with cart total”

public interface가 불명확하면 테스트가 사용할 가장 작은 interface를 설계한다. 작은 surface area와 실제 caller vocabulary를 선호한다.

interface가 쓰기 어려워 테스트도 어렵다면 `references/interface-design.md`를 사용한다.

- 동작이 실제 caller 경로에서 관측 가능한 seam이 없다면 RED로 넘어가지 말고 인터페이스를 다시 설계한다.
- RED 시작 전 correct-seam gate를 통과한다: 이 테스트가 잡아야 할 plausible production break 하나를 이름 붙이고, 같은 fixture, mock, setup에서 그 동작을 유발하는 최소 현실적 mutation을 정의한다.
- 선택한 각 seam마다 그 seam의 테스트가 무엇을 잡고 무엇을 놓치는지 한 줄로 적는다.
- expected value는 production code, 그 helper, test setup에서 독립적으로 도출한다. literal이나 손으로 확인한 fixture를 사용하고, fixture/mock output이나 production 계산 반복을 oracle로 쓰지 않는다.
- 그 mutation에도 테스트가 통과하거나, 고정된 fixture/mock/setup 출력·source text·implementation shape만 다시 검사한다면 tautology 또는 change-detector 위험이다. RED 전 caller-facing/public interface seam을 다시 설계한다.

## Phase 1 — RED: Write One Failing Test
public interface를 통해 동작 하나에 대한 최소 테스트 하나를 쓴다.

규칙:

- 테스트 하나에 동작 하나
- 테스트 이름은 caller/user가 관찰하는 것을 설명
- 가능한 한 real code path 사용
- public interface를 실행하고 caller-visible 결과, output, state change, side effect, error를 검증한다. source text나 implementation shape는 검증하지 않는다.
- system boundary만 mock하고, behavior에 필요한 local side effect는 real로 둔다. 실제 response shape를 완전하게 맞추고 mock이 아니라 실제 public result를 assertion한다.
- assertion은 implementation path가 아니라 behavior를 증명

해당 테스트만 실행하고 실패를 본다.

확인한다.

- 통과가 아니라 실패한다
- 예상한 이유로 실패한다
- typo, 잘못된 setup, import 문제가 아니라 behavior가 없어서 실패한다

즉시 통과하면 새 behavior를 증명하지 못한 것이다. 테스트를 고치거나 다음 누락 behavior를 고른다.

mock이나 test utility를 추가하기 전에는 `references/test-quality.md`와 `references/mocking-guidelines.md`를 사용한다.

## Phase 2 — GREEN: Minimal Production Code

현재 실패하는 테스트를 통과시키는 가장 작은 production change를 쓴다.

추가하지 않는다.

- 미래 option
- 일반화된 configuration
- 관련 없는 validation
- speculative branch
- 현재 path 밖의 refactor
- 현재 테스트가 요구하지 않는 추가 behavior

같은 테스트를 실행하고 통과를 본다.

실패하면 RED failure 자체가 틀린 경우가 아닌 한 테스트가 아니라 production code를 고친다.

그 다음 local regression을 잡기 위해 직접 영향받는 테스트를 실행한다. RED/GREEN 루프 중에는 빠른 피드백을 위해 계속 이 테스트를 사용한다.

완료를 주장하기 전에 수정한 파일의 테스트만이 아니라 프로젝트 전체 테스트 스위트(저장소의 표준 테스트 명령)를 실행한다. 전체 스위트를 실행할 수 없으면(너무 느림, 필요한 서비스 부재, 권한 없음) 그 사실을 명시하고, 실행한 부분집합은 범위가 한정된 주장으로 보고한다. 내가 원인이 아닌 실패를 포함해 모든 실패를 테스트 이름으로 보고한다. 실패를 이름 없이 "무관"하다고 넘기지 않는다.

## Phase 3 — REFACTOR: Improve While Green

테스트가 green인 뒤에만 refactor한다.

허용:

- duplication 제거
- 이름 개선
- 같은 public interface 뒤로 helper 추출
- conditional 단순화
- 작은 interface 뒤로 complexity를 숨겨 module을 deep하게 만들기
- data나 responsibility가 있는 곳으로 logic 이동

금지:

- 새 failing test 없이 behavior 변경
- 테스트된 behavior와 무관한 broad cleanup
- implementation detail에 맞추기 위한 test 변경

각 refactor step 또는 작은 batch 뒤에 테스트를 실행한다. red가 되면 refactor를 멈추고 green을 복구한다.

cleanup 후보는 `references/refactoring.md`를 사용한다.

## Phase 4 — Repeat Vertically

모든 테스트를 먼저 쓰고 모든 구현을 나중에 쓰지 않는다.

vertical slice를 사용한다.

```text
RED test 1 → GREEN code 1 → REFACTOR
RED test 2 → GREEN code 2 → REFACTOR
RED test 3 → GREEN code 3 → REFACTOR
```

다음 테스트는 이전 cycle에서 배운 것을 반영해야 한다.

## Completion Checklist

완료를 말하기 전에 확인한다.

- 모든 새 behavior에 test가 있다
- 각 test는 구현 전에 예상한 이유로 실패하는 것을 봤다
- 각 test는 잡아야 할 plausible production break를 이름 붙이고, fixture, mock, setup을 고정한 채 최소 하나의 관련 mutation에서 실패한다
- 각 test의 expected value는 독립적으로 도출되며 tautology나 change detector가 아니다. source text와 implementation shape는 assertion 대상이 아니다
- 각 test는 public interface를 통한 caller-visible 실행 결과, output, state change, side effect, error를 검증한다
- mock은 system boundary에만 있고 behavior에 필요한 side effect를 보존하며 assertion 대상이 아니다
- behavior와 관련된 edge case와 error path가 커버됐다
- production code에 test-only method나 test-only branch가 없다
- 모든 임시 scaffolding이 제거됐다
- 전체 테스트 스위트가 통과한다. 실행할 수 없는 부분은 명시했고 모든 실패를 테스트 이름으로 보고했다

## Red Flags

다음이 보이면 멈추고 RED로 돌아간다.

- test 전 implementation
- test가 즉시 통과
- 왜 test가 실패했는지 설명할 수 없음
- test 이름이 behavior가 아니라 implementation을 설명
- internal collaborator mock
- behavior assertion 대신 mock 호출 assertion
- test-only production method 추가
- mock setup이 테스트하는 behavior보다 큼
- red 상태에서 refactor
- “혹시 몰라” option이나 branch 추가
- 구현 없이 test를 batch로 먼저 작성
- 현실적인 production 버그를 주입해도 test가 통과하면 안 된다
- mock이 반환한 값 그대로 assert 하는 경우
- production 계산을 테스트 안에 복제해 검증하는 경우
- fixture를 assert 해 fixture 자체를 검증하는 경우
- 실행 결과 대신 source text나 implementation shape를 assert 하는 경우

이것들은 style 문제가 아니다. 테스트가 behavior를 보호하지 못하게 되는 방식이다.
