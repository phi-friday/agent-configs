---
name: quality-gates
description: "완료, 수정됨, 통과, 준비됨, 리뷰됨, 병합가능, 커밋, PR, 버그 종료, 서브에이전트 결과 수락, 성공 보고 전. Use before claiming work is done, fixed, passing, ready, reviewed, mergeable, or before committing, opening a PR, closing a bug, accepting subagent work, or reporting success."
---

# Quality Gates

confidence, intent, agent report만으로 성공을 선언하지 않는다. fresh evidence가 증명하는 것만 말한다.

## Non-Negotiables

```text
FRESH VERIFICATION EVIDENCE 없이 COMPLETION CLAIM 없음.
REVIEW가 필요한 변경은 REVIEW 없이 MERGE-READY CLAIM 없음.
REVIEW FEEDBACK을 BLIND IMPLEMENTATION하지 않음.
LATEST SYNC/PARITY EVIDENCE가 모든 REQUIRED CONNECTED OUTPUT을 포함하기 전에는 DESTRUCTIVE FOLLOW-UP 없음.
```

claim보다 evidence가 먼저다. review는 ceremony가 아니라 quality gate다. feedback은 performative하게 수용하지 않고 기술적으로 평가한다.

## Supporting References

이 파일은 실행 checklist로 유지한다. 필요할 때 supporting reference를 연다.

- `references/verification-evidence.md` — claim을 proof에 매핑하고 command output을 읽는 기준.
- `references/code-review-request.md` — focused code review를 언제/어떻게 요청할지.
- `references/review-feedback-handling.md` — review feedback을 엄격하게 평가하고 적용하는 방법.

## Use When

다음 전에 사용한다.

- done, fixed, passing, ready, complete, clean, reviewed, mergeable이라고 말하기
- task 완료 표시
- 의미 있는 변경 뒤 다음 task로 이동
- commit, PR, merge request 생성
- subagent work를 complete로 받아들이기
- code review feedback에 응답하기
- bug를 닫거나 regression이 고쳐졌다고 말하기

## Phase 1 — Identify The Claim

말하기 전에 하려는 claim을 정확히 식별한다.

예시:

- “tests pass”
- “bug is fixed”
- “requirements are met”
- “review feedback is addressed”
- “ready to merge”

claim이 모호하면 검증 가능한 문장으로 바꾼다.

proof를 모으기 전에 claim의 output을 inventory한다.

- claim이 직접 요구하는 output을 나열한다.
- 각 output이 선언한 dependency, 생성·파생 output, reference를 재귀적으로 따라간다. transitive required output과 상태가 parity를 유지해야 하는 connected output을 포함한다.
- 각 output과 evidence를 required 또는 optional로 분류한다. required output 또는 required evidence가 없으면 claim을 막는다. optional 항목이 없으면 해당 check를 skip하고 이유를 보고한다.

이를 변경된 파일의 flat list가 아니라 output graph로 취급한다.

나쁨:

```text
Looks good.
```

나음:

```text
Targeted unit tests pass, and the original repro no longer fails.
```

## Phase 2 — Match Claim To Evidence

모든 claim에는 구체적 proof가 필요하다.

| Claim | Required evidence |
|---|---|
| Tests pass | fresh test command output with 0 failures |
| Build succeeds | fresh build command exit 0 |
| Lint/typecheck clean | corresponding command output with 0 errors |
| Bug fixed | original repro or regression test passes |
| Regression test works | test failed before fix and passes after fix |
| Requirements met | checklist against requirements, not just tests |
| Agent completed task | inspect diff/output; do not trust report alone |
| Review feedback addressed | each item mapped to fix, rejection, or clarification |
| Ready to merge | relevant verification and review gates passed |

claim이 명시적으로 subset에 한정된 것이 아니라면 편한 subset이 아니라 관련 full command를 실행한다.

완료 claim에는 범위가 한정된 subset만으로는 충분하지 않다. 완료를 주장하기 전에 수정한 파일의 테스트만이 아니라 프로젝트 전체 테스트 스위트(저장소의 표준 테스트 명령)를 실행한다. 전체 스위트를 실행할 수 없으면(너무 느림, 필요한 서비스 부재, 권한 없음) 그 사실을 명시하고, 실행한 부분집합은 범위가 한정된 주장으로 보고한다. 내가 원인이 아닌 실패를 포함해 모든 실패를 테스트 이름으로 보고한다. 실패를 이름 없이 "무관"하다고 넘기지 않는다.

claim-to-proof 규칙은 `references/verification-evidence.md`를 사용한다.

### Output And Gate Coverage

Phase 1의 inventory를 사용한다.

1. 모든 direct output과 모든 transitive required output을 확인한 뒤, valid reference와 parity를 위해 connected output도 확인한다.
2. 다음 세 gate를 서로 구분해 평가한다.
   - **Completeness** — 모든 required output, requirement, scenario가 존재하거나 명시적으로 처리되어야 한다. required output이나 evidence를 조용히 skip하지 않는다.
   - **Correctness** — 각 output의 behavior 또는 content가 해당 requirement와 scenario를 만족해야 한다. 존재한다는 사실만으로는 proof가 아니다.
   - **Coherence** — connected output이 interface, assumption, reference, design decision에서 일치해야 한다. consumer나 derived output이 stale이면 안 된다.

세 gate는 claim의 해당 범위에서 각각 필요한 별도 gate다. 적용할 input이 정말 없는 gate는 이유와 함께 **Not applicable**로 표시한다. skip했거나 실행할 수 없었거나 evidence가 없는 required check는 **Not verified**이며 절대 pass가 아니다. Not applicable(check가 해당되지 않음)과 Not verified(check가 해당되지만 proof가 없음)는 서로 다른 상태이며 합치지 않는다. required evidence가 없으면 실패이며 pass가 아니다.

## Phase 3 — Run And Read Verification

현재 상태에서 fresh verification을 실행한다.

그 다음 읽는다.

- exit code
- failure count
- 관련 있을 때 skipped tests
- warnings 또는 errors
- command가 claim을 실제로 cover했는지
- output이 truncated 또는 filtered됐는지
- 모든 direct, transitive required, connected output을 확인했는지
- latest producer 또는 source 변경 이후 synchronization과 parity를 recheck했는지

verification이 실패하면 실제 failure를 보고한다. “almost done”으로 완화하지 않는다.

verification이 partial이면 claim scope를 정직하게 제한한다.

```text
Targeted parser tests pass. Full suite was not run.
```

### Destructive Follow-Up 전 Sync/Parity Gate

archive, move, delete 또는 되돌리기 어려운 후속 작업 전에:

1. 해당 action의 영향을 받는 모든 required output과 connected output을 식별한다.
2. 마지막 변경 이후 모든 output의 synchronization과 parity가 완료되었다는 latest evidence를 요구한다. producer/source와 consumer/target state를 비교하며 intent나 단일 command의 exit status에 의존하지 않는다.
3. synchronization이 pending, failed, partial이거나 evidence가 stale 또는 missing이면 action 전에 중단한다.
4. parity recheck가 통과한 뒤에만 destructive action을 실행한다. synchronization이 필요 없다면 영향을 받는 output이 이미 parity인 이유를 기록한다.
5. cleanup 또는 removal command(예: worktree나 branch 삭제)가 uncommitted 또는 untracked 파일 때문에 거부되면 force flag로 재시도하지 않는다. 해당 파일을 보여주고(예: `git status --porcelain -uall`) 사용자가 commit, 이동, 삭제 중에서 선택하게 한다.

## Phase 4 — Request Review When Warranted

다음에는 review를 요청한다.

- major feature
- security, data, migration, auth, payments, infra change
- complex bug fix
- broad refactor
- production code에 영향을 주는 subagent output
- merge되거나 complete로 handoff될 work

review request에는 아래를 포함한다.

- 정확한 review target (아래 중 하나):
  - `[BASE]..[HEAD]` commit 범위
  - GitHub PR (`https://github.com/<owner>/<repo>/pull/<n>` 또는 `owner/repo#n`)
  - 명시적 파일 집합(경로, glob, 혹은 hunk)
  - artifact URI
- 무엇이 바뀌었는지
- requirements 또는 plan
- review focus
- known risks 또는 uncertainty
- reviewer 계약:
  - 기본은 read-only
  - 위임 금지: reviewer는 subagent에게 위임하거나 추가 agent를 띄우지 않고 리뷰를 직접 모두 수행
  - hidden conversation에서 context 추론 금지
  - requirements, focus, risks를 요청 본문 안에 self-contained하게 전달
- finding 결과 형식 요구:
  - 각 finding에 severity, `file:line` 또는 artifact 증거, risk, required action을 모두 포함

review request template과 finding/증거 형식은 `references/code-review-request.md`를 사용한다.

## Phase 5 — Handle Review Feedback

어떤 item도 구현하기 전에 전체 feedback을 읽는다.

각 item마다:

1. technical request를 이해한다
2. codebase에 비춰 검증한다
3. fix, reject with reason, ask clarification 중 결정한다
4. 한 item 또는 coherent group을 구현한다
5. 영향받은 behavior를 테스트한다
6. evidence와 함께 item을 resolved로 표시한다

review comment를 blind implementation하지 않는다. performative agreement도 하지 않는다. social comfort보다 technical correctness가 우선이다.

multi-item feedback과 pushback 규칙은 `references/review-feedback-handling.md`를 사용한다.

## Phase 6 — Final Report

verification과 필요한 review gate가 끝난 뒤에만 보고한다.

```md
## Status

## Evidence

## Review

## Changes

## Remaining Risk
```

output을 포함한 claim이면 다음도 보고한다.

- 어떤 direct, transitive required, connected output을 확인했는지
- 해당 claim의 completeness, correctness, coherence 결과
- skip한 모든 check와 Not applicable 또는 Not verified인 모든 check, 각각의 이유. skip했거나 verify하지 않은 check는 절대 pass로 세지 않는다
- 내가 원인이 아닌 실패를 포함해 모든 실패를 테스트 이름으로
- destructive follow-up이면 최신 sync/parity evidence와 영향을 받은 output

보고의 모든 문장은 observed evidence로 뒷받침되어야 한다.

required check가 하나라도 Not verified인 동안에는 "ready"나 "done"이라고 주장하지 않는다. 대신 Not verified check와 그 이유를 나열한다.

실행하지 않은 것은 실행하지 않았다고 말한다. change가 작아서 review를 요청하지 않았다면 이유를 적는다.

## False Success 없는 Graceful Degradation

- optional output 또는 optional evidence가 없으면 해당 check만 skip하고 이유를 적는다.
- required output, dependency 또는 evidence가 없거나 resolve되지 않으면 claim을 막고 누락된 것을 밝힌다.
- output graph의 일부 또는 일부 gate만 검증할 수 있으면 claim scope를 좁히고 검증하지 못한 부분을 적는다. partial evidence로 all-clear 결과를 보고하지 않는다.

## Red Flags

다음 말을 하려 하면 멈추고 verify한다.

- “done”
- “fixed”
- “passes”
- “looks good”
- “should work”
- “probably”
- “ready”
- “review addressed”
- “agent completed it”

다음이면 멈추고 재평가한다.

- 이전 run을 믿고 있다
- subagent가 success라고 했지만 evidence를 직접 확인하지 않았다
- tests는 pass하지만 requirements를 확인하지 않았다
- review feedback이 불명확하다
- review suggestion이 compatibility를 깨뜨릴 수 있다
- 여러 feedback item을 테스트 없이 batch 처리하고 싶다
- 기술적으로 평가하지 않고 감사/동의 표현을 하고 싶다

quality gate는 false completion을 막기 위해 존재한다.
