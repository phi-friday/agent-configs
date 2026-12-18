# User-facing report format

Read the script result, check the target diff, then answer in the user's language. The JSON is evidence, **not** the final answer. Never include internal identifiers, private index names, credentials, local absolute paths or raw requirement URLs. Use a neutral label such as “private dependency 1” consistently when an item must be discussed.

## Read the result

Check process status first. By default, read stdout. With `--output FILE`, read the file from this run only; do not expect a second copy on stdout. A nonzero script exit or a top-level `error` means the execution failed. Check stderr and inspect the file before claiming that nothing changed. See [error handling](error-handling.md).

Example direct-update preview:

```json
{
  "applied": false,
  "updated": [
    {
      "package": "fastapi",
      "old_constraint": ">=0.100.0,<0.101.0",
      "new_constraint": ">=0.115.6,<0.116.0",
      "latest_version": "0.115.6"
    }
  ],
  "failed": [
    {"package": "example-lib", "constraint": "==1.0", "reason": "PyPI HTTP 404"}
  ],
  "skipped": [
    {"package": "requests", "constraint": "", "reason": "Unsupported or unversioned constraint"}
  ]
}
```

- **Preview:** without `--apply`, label entries as proposed. The input must not change. A report file is not a project edit.
- **Applied:** require `applied: true` and a matching diff. With `--apply` but no change, `applied: false` means no write, not necessarily a preview.
- **Partial:** `failed` can coexist with successful writes and a zero process exit. Show successes and failures. Never call the whole run successful or current.
- **Counts:** count unique transitions, not every repeated declaration. If the same package has different constraints, identify the affected groups and label counts as changes rather than distinct packages.
- **Audit:** use `constraint_changes` for policy edits even when the direct `updated` array is empty. An empty proposal list is not an empty vulnerability report.

## Required order

Start with **mode · write state · counts**. Omit empty detail sections; keep security and verification status explicit. Show all failures, removals and unresolved reviews, grouping long lists if necessary.

1. **Updated packages / 업데이트 내역** — show a Markdown table of package, old constraint, new or proposed constraint, and `latest_version`. Use inline code for versions. Note changed upper bounds. Say “eligible under the cutoff” where applicable.
2. **Failed / 업데이트 실패** — list each failed package with its constraint and observed reason. Immediately follow it with **Possible causes / 가능한 원인**. Name plausible causes for that error; do not present an inference as fact.
3. **Skipped / 건너뜀** — explain unsupported, unpinned, excluded and cutoff-blocked items. Compress routine “already current” entries to a count. Show the effective cutoff or exemption when it explains a difference.
4. **Security / 보안 검사** — distinguish *not run*, *failed*, *supplied report only*, *findings remain* and *verified empty*. State whether the lock matched. Add the constraint decisions below when relevant.
5. **Verification and next step / 검증 및 다음 행동** — name checks performed, unverified work and one decision or command. Never imply `uv lock`, `uv sync` or tests ran because they were suggested.

## Constraint report

| JSON category | What the user needs |
|---|---|
| `added` | Package, proposed floor, fixed version and available advisory IDs |
| `updated` | Previous → new floor, retained ceiling and advisory IDs |
| `removed` | Each package and the actual control/probe evidence; distinguish proposed from applied |
| `kept` | Count and package names; summarize why the protection is still required |
| `review` | Every package, existing constraint where available, reason and decision required |

Also include skipped fixes and lookup failures outside `constraint_changes`. Use the original audit for affected versions or IDs absent from the updater's result. Do not invent missing fields. A change to a floor is not a verified security fix.

## Example A — Korean preview with partial failure

The example below renders the JSON above. Versions are illustrative.

> **미리보기 · 파일 변경 없음 · 변경 후보 1건 / 실패 1건 / 건너뜀 1건**
>
> | 패키지 | 이전 제약 | 변경 예정 제약 | 허용된 버전 |
> |---|---|---|---|
> | fastapi | `>=0.100.0,<0.101.0` | `>=0.115.6,<0.116.0` | `0.115.6` |
>
> 상한도 `<0.101.0`에서 `<0.116.0`으로 바뀝니다.
>
> **업데이트 실패**
> - `example-lib` (`==1.0`): 공개 PyPI가 HTTP 404를 반환했습니다.
>
> **가능한 원인**
> - 패키지 이름이 다르거나 공개 PyPI에 등록되지 않은 배포판일 수 있습니다.
>
> **건너뜀**
> - `requests`: 버전 제약이 없어 자동으로 하한을 추가하지 않았습니다.
>
> **보안 검사:** 미실행 — 조회만 요청했습니다.
>
> **검증:** 대상 파일에 변경이 없습니다. 잠금 파일은 검증하지 않았습니다.
>
> **다음:** `example-lib`의 배포 이름과 등록 위치를 확인하세요.

## Example B — English applied update with a stale lock

> **Applied · TOML changed · 2 changes / 0 failures / 0 skips**
>
> | Package | Previous constraint | Applied constraint | Eligible release |
> |---|---|---|---|
> | pydantic | `==2.0.0` | `==2.9.0` | `2.9.0` |
> | httpx | `>=0.24.0,<1.0.0` | `>=0.28.1,<1.0` | `0.28.1` |
>
> Both httpx declarations changed. The upper bound is equivalent.
>
> **Security:** Not run. The lock no longer matches the edited TOML.
>
> **Verification:** Checked the two requested changes in the diff. Tests and environment sync were not run.
>
> **Next:** Approve `uv lock` to refresh the resolution before auditing it.

## Example C — Korean constraint preview

> **보안 제약 미리보기 · 파일 변경 없음 · 추가 1건 / 상향 1건 / 제거 후보 1건 / 유지 1건 / 검토 1건**
>
> **보안 검사:** 제공된 감사 자료만 검토했습니다. 새 감사나 취약점 해소 검증은 하지 않았습니다.
>
> | 구분 | 패키지 | 기존 → 제안 | 근거 |
> |---|---|---|---|
> | 추가 | sample-a | 없음 → `>=2.4.1` | 예시 권고 CVE-2026-0001의 수정 버전 |
> | 상향 | sample-b | `>=1.0,<2` → `>=1.3,<2` | 예시 권고 CVE-2026-0002, 상한 유지 |
> | 제거 후보 | sample-c | `>=3.1` → 제거 | 해당 항목을 뺀 대조 잠금 결과에 패키지가 없음 |
>
> **유지 1건:** `sample-d`는 하한 미만 버전으로도 해석됩니다.
>
> **검토:** `sample-e`의 수정 버전 `4.1`은 기존 상한 `<4`를 벗어납니다. 자동 변경하지 않았습니다.
>
> **다음:** `sample-e`의 상한 변경을 검토할까요, 아니면 상위 의존성 업데이트를 먼저 확인할까요?

## Example D — No change

> **업데이트 요청 · 파일 변경 없음 · 변경 0건 / 실패 0건 / 이미 최신 1건**
>
> `pydantic`은 현재 프로젝트의 날짜 제한 안에서 최신입니다.
>
> **보안 검사:** 현재 잠금 파일의 감사 결과에서 취약점이 발견되지 않았습니다.
>
> **검증:** `uv lock --check` 성공, `uv audit --locked` 완료. 환경 동기화는 실행하지 않았습니다.

Use the last wording only if both checks actually succeeded. For a blocked minimum, missing package, skipped source or empty project, use the specific explanation in [error handling](error-handling.md) instead.
