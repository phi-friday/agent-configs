---
name: parallel-execution
description: "독립적인 작업, 파일, 실패, 서브시스템, 리뷰, 조사, 구현 slice가 둘 이상일 때. Use when work has two or more independent tasks, files, failures, subsystems, reviews, investigations, or implementation slices that can proceed without shared state or sequential dependency."
---

# Parallel Execution

parallel agent를 사용해 wall-clock time을 줄이되, scope, quality, integration 통제는 잃지 않는다.

## Non-Negotiables

```text
독립적인 작업만 PARALLELIZE한다.
모든 SUBAGENT는 SELF-CONTAINED CONTRACT를 받는다.
CONTROLLER가 통합과 최종 검증을 소유한다.
모든 독립 SUBAGENT를 같은 WAVE에서 DISPATCH한다.
일반 non-agent tool을 동시에 호출하는 것으로 subagent fan-out을 대신할 수 없다.
active runtime의 live schema가 노출하는 field와 channel만 사용한다.
```

불명확한 같은 문제에 여러 agent를 던져놓고 수렴하길 기대하지 않는다. 먼저 분해한다.

## 보조 reference

이 파일은 실행 checklist로 유지한다. 필요할 때 supporting reference를 연다.

- `references/task-decomposition.md` — 무엇을 병렬로 실행하고 무엇을 순차화해야 하는지 결정.
- `references/subagent-prompts.md` — scope, constraints, output contract가 있는 self-contained assignment 작성.
- `references/review-integration.md` — agent output 검토, conflict 해결, 통합 결과 검증.

## 사용 시점

다음에 사용한다.

- 여러 독립 implementation task
- 서로 다른 file 또는 subsystem으로 묶이는 failure
- 독립적인 codebase investigation
- 별도 artifact에 대한 parallel review
- 겹치지 않는 파일의 mechanical edit
- task들이 서로의 output을 기다리지 않는 plan execution

다음에는 사용하지 않는다.

- 한 task가 다른 task가 소비할 API, schema, contract를 정의할 때
- runtime이 isolation, merge, conflict handling을 명시적으로 보장하지 않는데 agent들이 같은 file 또는 shared state를 동시에 수정해야 할 때
- 여러 failure의 root cause가 공통일 수 있을 때
- 문제가 아직 안전하게 나눌 만큼 명확하지 않을 때
- 구현 전에 하나의 coherent design decision이 필요할 때

## Phase 1 — 독립성 매핑

dispatch 전에 작업을 domain과 dependency로 묶고, **pre-flight conflict gate**를 한 번 수행한다.

각 candidate task에 대해 확인한다.

- 정확한 file 또는 subsystem
- goal과 non-goal
- 다른 task와 API/schema/output overlap
- 다른 task에 대한 dependency
- expected output
- 다른 agent 결과를 보지 않고도 성공할 수 있는지
- 다른 task와 conflict 가능성이 있는지

앞에서 제공한 context만으로 올바르게 완료할 수 있는 task만 병렬화한다.

read-only overlap은 안전하다. concurrent write는 active runtime이 isolation, merge, conflict handling을 명시적으로 보장하지 않는 한 disjoint ownership이 필요하다. 논리적 dependency는 항상 순차화한다. runtime이 isolated worktree/checkout을 제공한다면 의존하기 전에 `references/task-decomposition.md`의 "Overlapping writes via isolated checkouts"를 확인한다.

작고 형태가 같은 작업(예: 많은 파일에 같은 mechanical edit)은 파일마다 worker를 두지 말고 하나의 slice로 묶어 worker 하나에 맡긴다. controller나 reviewer는 slice 안의 파일을 여전히 하나씩 확인한다.

게이트 결과는 task 쌍 표로 적는다: task A | task B | 공유 file/contract | verdict(parallel / sequence / 하나의 slice로 병합). template은 `references/task-decomposition.md`에 있다.

게이트에서 overlap이 보이면:

- 도메인별로 나눈다
- 의존형 task를 먼저 완료 후 다음 wave로 순차 dispatch
- 독립 task만 묶어 한 wave로 보낸다

결정 규칙은 `references/task-decomposition.md`를 사용한다.

## Phase 2 — Focused Contracts 작성

각 subagent assignment는 self-contained여야 한다.

모든 delegated task에 하나의 contract shape를 사용한다.

- shared context: `# Goal`, `# Constraints`, `# Contract`
- 각 task assignment: `# Target`, `# Change`, `# Acceptance`

shared context에는 batch intent, 공통 규칙, 안정된 interface, ownership boundary, output expectation을 적는다. 각 assignment에는 정확한 자기 slice만 넣는다. controller의 대화 history가 상속된다고 가정하지 않는다.

포함한다.

- target file, symbol 또는 artifact
- 구체적 change 또는 investigation goal
- constraints와 non-goals
- 재탐색을 줄이는 context
- acceptance criteria
- expected response format
- project-wide gate, formatter, final verification을 건너뛰라는 지시

지원되는 경우 shared context를 별도로 전달한다. 그렇지 않으면 각 assignment에 반복하거나, 모든 worker가 읽을 수 있는 handoff reference를 전달하거나, supported context fork를 의도적으로 사용한다. subagent에게 큰 plan을 읽고 자기 slice를 추론하게 하지 않는다.

큰 내용을 prompt에 붙여 넣지 말고 worker가 읽을 수 있는 path와 reference를 전달한다. 읽을 수 있는 handoff reference가 이미 shared context를 담고 있으면 각 assignment에 중복해서 넣지 않는다.

assignment template은 `references/subagent-prompts.md`를 사용한다.

큰 brief, report, review package는 receiving runtime이 실제로 읽을 수 있는 handoff reference로 전달한다. repository/worktree와 path visibility를 명시한다. named task에 cleanup ownership을 배정하고 dispatch 전에 수락받지 않았다면 controller가 cleanup을 소유한다.

### 장기 scratch identity

현재 dispatch나 turn을 넘어 유지되는 scratch state(예: durable handoff, report, review package, progress record)를 사용한다면 artifact 자체에 다음을 기록한다.

- 안정적인 plan identity
- 고유한 task identity
- repository/worktree와 artifact가 설명하는 input artifact 또는 revision을 포함한 source context

Consumer는 state를 읽거나 merge하기 전에 이 field들이 현재 실행과 일치하는지 확인해야 한다. 다른 plan이나 task에서 만든 같은 이름의 scratch artifact를 재사용하지 않는다. 한 dispatch 안에서만 사용하는 ephemeral state에는 이 durable identity 기록이 필요하지 않다.

### 재개 가능한 계획 실행

여러 session이나 context reset에 걸친 plan은 허가된 persistent 위치에 최소 실행 기록을 유지한다. 이미 durable한 repository/harness 기록이 있으면 별도 ledger를 중복 생성하지 않고 재사용한다. 짧은 일회성 작업에는 ledger를 강제하지 않는다.

재dispatch하거나 저장된 완료 상태를 소비하기 전에 기록의 plan/task identity, repository/worktree, source revision, 실제 output, runtime outcome을 대조한다. 저장된 status나 job ID만으로 완료 또는 worker의 생존이 증명되지는 않는다.

기록 field, 증거 gate, 복구 규칙은 [Resuming Multi-Session Plans](references/review-integration.md#resuming-multi-session-plans)를 따른다. 결정을 기록했다고 destructive/security-sensitive/external action이 허가되지는 않는다.

## Phase 3 — 병렬 Dispatch

독립 fan-out 전체를 같은 wave에서 dispatch한다. "전체 fan-out"은 독립 slice 전부를 뜻하며 작은 edit마다 worker 하나를 뜻하지 않는다. 작고 형태가 같은 작업은 먼저 하나의 slice로 묶는다(Phase 1). 임의의 limit을 맞추려고 독립 작업을 순차화하지 않으며 concurrency count를 hardcode하지 않는다. 논리적 dependency, shared-contract 결정, concurrent-write risk, 또는 active runtime boundary가 있을 때만 wave를 나눈다.

### Fan-Out Requirements

사용 가능한 subagent delegation mechanism을 확인하고, 그 mechanism이 노출하는 field와 result channel만 사용한다.

- 독립 작업 전체를 같은 controller turn과 wave에서 schedule한다.
- 한 delegation invocation이 여러 task item을 받으면 wave 전체를 하나의 fan-out으로 보낸다. 그렇지 않으면 해당 mechanism이 지원하는 concurrent scheduling으로 worker마다 delegation 하나를 보낸다.
- 지원되는 경우 shared Goal/Constraints/Contract를 별도로 전달한다. 그렇지 않으면 각 assignment에 반복하거나, 모든 worker가 읽을 수 있는 handoff reference를 전달하거나, supported context fork를 의도적으로 사용한다. Conversation history가 상속된다고 가정하지 않는다.
- 사용 가능한 mechanism이 선택한 fan-out을 동시에 실행할 수 없으면 parallel execution을 주장하지 말고 그 limitation을 보고한다.

일반 read, shell command 또는 다른 non-agent operation을 동시에 실행하는 것은 명시적 subagent 병렬화 요청을 충족하지 않는다.

controller가 책임진다.

- runtime-native controller/subagent channel로 질문에 답하기
- scope drift 방지
- 발견된 overlap 조정
- follow-up work를 순차화할지 결정
- runtime outcome 추적

runtime-native communication channel이 없으면 subagent는 controller input을 가정하거나 polling하지 말고 정확히 누락된 정보를 적어 **NEEDS_CONTEXT**를 반환한다.

**DONE**, **DONE_WITH_CONCERNS**, **NEEDS_CONTEXT**, **BLOCKED** 같은 status label은 best-effort text self-report일 뿐 신뢰할 수 있는 schema나 완료 증명이 아니다. controller는 runtime outcome, report evidence, artifact identity, integration result, final check를 검증한다. blocked agent에게 같은 조건으로 재시도만 강요하지 않는다.

## Dependency Barrier

dispatch는 completion이 아니다. dependent review, aggregation, fix 또는 integration이 output을 소비하기 전에 controller는 해당 dependency set 전체에 대해 하나의 barrier를 세운다.

1. 필요한 모든 producer와 각각의 runtime result channel을 식별한다.
2. active runtime이 지원하는 channel을 통해 각 producer의 foreground result, completion notification 또는 final runtime result를 받는다. polling이나 sleep loop를 쓰지 말고 runtime의 completion signal을 기다린다. scheduling, running state, partial text 또는 self-reported status label을 completion으로 취급하지 않는다.
3. 각 최종 result 또는 report가 사용 가능하고 읽을 수 있으며 evidence를 포함하고, persistent scratch를 쓰는 경우 identity가 일치하며, agreed output contract를 만족하는지 확인한다.
4. 진행하기 전에 dispatch한 worker 목록과 받은 result를 대조해 누락되거나 중복 집계된 worker가 없는지 확인한다. 모든 required result를 소비할 수 있거나 명시적인 degraded-path policy가 계속할 방법을 정한 경우에만 진행한다. 그렇지 않으면 dependent 작업을 막고 failed, missing 또는 incompatible result를 소비하기 전에 처리한다.

무관한 work는 계속 실행할 수 있지만, 자신의 dependency barrier를 통과하기 전에는 그 output을 input으로 사용하지 않는다. 논리적 dependency는 runtime isolation과 관계없이 항상 순차화한다.

## Phase 4 — Review 및 통합

Dependency barrier를 통과한 뒤에만 required result를 모두 읽고 dependent 작업을 편집하거나 dispatch한다. dispatch가 시작됐다는 사실을 agent가 돌아왔거나 완료됐다는 뜻으로 간주하지 않는다.

확인한다.

- 각 task가 acceptance criteria를 만족했는가?
- agent가 scope를 넘었는가?
- 두 agent가 같은 file 또는 contract를 수정했는가?
- 한 결과가 다른 결과를 무효화했는가?
- 중복 abstraction 또는 inconsistent naming이 생겼는가?
- 이제 순차화해야 하는 follow-up task가 있는가?

큰, production 영향이 큰 slice는 필요 시 read-only reviewer를 한 번 dispatch할 수 있다.

모든 receiving agent가 자신의 execution context와 workspace에서 resolve할 수 있는 handoff reference를 사용한다. External script 또는 prompt dependency를 피한다.

- brief에는 정확한 target/scope, implementation report에는 구체적 evidence, review package에는 정확한 target/evidence와 관련 diff package를 넣는다.
- repository/worktree, path visibility, persistent artifact identity를 기록한다.
- temporary handoff cleanup 담당자를 기록한다. 기본적으로 모든 consumer와 dependency barrier가 끝난 뒤 controller가 cleanup한다.

모든 작은 task에 reviewer를 강제하지 않는다.

review가 fix를 요구할 때 original implementer resume은 optional이며 runtime-dependent하다. runtime이 이를 지원하고 context가 같은 plan, task, source context, requested scope와 여전히 일치할 때만 resume한다. 그렇지 않으면 current findings와 source context를 포함한 새 focused task를 dispatch한다. fix 결과를 re-review 또는 integration에서 소비하기 전에도 dependency barrier를 다시 적용한다.

spec compliance가 code quality보다 먼저다. 먼저 assignment와 일치하는지 확인하고, 그 다음 maintainability를 검토한다.

통합 gate는 `references/review-integration.md`를 사용한다.

## Phase 5 — 중앙 검증

subagent는 final verification을 소유하지 않는다. controller가 combined work를 통합한 뒤 final check를 실행한다.

사용자가 더 넓은 검증을 요청하지 않았다면 changed scope에 관련된 test/check만 실행한다.

최종 output에는 다음을 적는다.

- 무엇을 병렬화했는가
- 무엇이 변경됐는가
- 무엇을 검증했는가
- 남은 risk 또는 follow-up decision이 있는가

## Red Flags

다음이 보이면 멈추고 다시 묶는다.

- agent들이 서로의 미완성 output을 필요로 한다
- runtime의 isolation, merge, conflict handling 보장이 없는데 여러 agent가 같은 file 또는 shared state를 동시에 수정해야 한다
- assignment가 file boundary 없이 “update all” 또는 broad glob을 사용한다
- subagent prompt가 숨은 conversation history에 의존한다
- agent가 scope 밖 work를 반환한다
- agent 질문이 누락 requirement를 드러낸다
- 두 agent가 같은 concept를 다르게 해결한다
- review가 spec gap을 찾았는데도 integration을 진행한다
- agent가 “통과했다”고 해서 final verification을 건너뛴다

parallel execution은 coordination technique이지 ownership 대체물이 아니다.
