# Error handling and decisions

Separate a command failure from a per-package failure, an expected skip and an unverified security check. Report observations first, then possible explanations. Do not expose raw stderr, a URL containing credentials, private registry names or absolute paths.

## 1. Check the execution boundary

| Observation | Required response |
|---|---|
| Missing file or ambiguous workspace | Identify the missing target without revealing private paths. Ask for the intended TOML or lock owner. |
| Script, interpreter or dependency unavailable | Report which prerequisite failed. Do not install into the target environment as a workaround. |
| Invalid TOML or unsupported cutoff value | Give the safe line/key and expected format. Stop before retrying; never remove a policy setting to make the run pass. |
| Nonzero updater exit, top-level `error`, malformed or missing result | Read stderr and confirm the actual diff. Ignore stale output. Do not infer success from an old report. |
| Report write failed | The target may already have changed. Check it before retrying. Use a separate writable destination, never the target, lock, audit input or an existing user file. |
| Project changed while the lookup was running | Preserve the intervening edits. Review a new preview before retrying. |
| Report and diff disagree, or a declaration cannot be located safely | Stop. Explain the mismatched package or count. Do not rerun blindly, revert user edits or substitute global text replacement. |

## 2. Interpret package-level failures

Whenever `failed` is nonempty, show the failure list and then a **Possible causes / 가능한 원인** block. Preserve any successful changes. Even when every lookup fails, do not infer a single cause without evidence.

| Observation | Possible causes and next check |
|---|---|
| HTTP 404 or package not found | Check distribution spelling and public availability. A private package may not be published there. Do not probe alternative registries without permission. |
| HTTP 401/403 | Access policy, proxy or registry restriction. Check approved access; never request credentials in the report. |
| HTTP 429 or 5xx | Rate limiting or an upstream incident. Respect server guidance and avoid repeated bulk queries. |
| Network, TLS or timeout error | Connectivity, proxy, certificate trust or service availability. Do not disable certificate verification. |
| Ambiguous “not found or network error” | Mention all three: non-public distribution, name mismatch, or transient network/PyPI failure. |
| Invalid response or missing releases | Invalid data, transport corruption or a proxy response. Do not use an unchecked version from the response. |
| No eligible stable release | Check release files, yanked status, pre-releases and the effective cutoff. Not equivalent to “already current”. |

## 3. Explain skips and empty results

- **Unsupported or unversioned**: show the specific operator or absence of a version. Ask for a deliberate policy before adding or converting bounds.
- **Explicit or non-public source**: say that a private or alternate source was excluded. Report a count or neutral label instead of its identifier. Never echo the raw `package` field for unparsed direct URLs.
- **Requested name absent from all result arrays**: inspect the target and filters. Explain whether the distribution is absent, self-referential, only transitive or outside the supported declaration formats.
- **No direct requirements**: say that no supported direct dependencies were found in scope. Do not present an empty result as an update or a clean audit.
- **Already current**: use only for confirmed comparisons in the requested scope. If a release window applies, qualify “latest” with that window.

### When the cutoff blocks a fix

For a pin of `0.55.0` when the latest eligible release is `0.54.0`, a useful response is:

> **건너뜀:** 현재 고정 버전 `0.55.0`이 날짜 제한 안의 최신 버전 `0.54.0`보다 높아 잠금 파일을 생성하지 못할 수 있습니다. 버전과 정책은 변경하지 않았습니다.
>
> 이 패키지만 날짜 제한 예외로 검토할까요, 아니면 허용된 버전으로 낮출 수 있는지 먼저 검토할까요?

Do not recommend a downgrade that reintroduces a known vulnerability. For a withheld security fix, show the required version and relevant cutoff. If release timing is confirmed, state when it becomes eligible; otherwise suggest rechecking. Do not describe a missing or yanked artifact as a confirmed future upload.

## 4. Handle security and verification failures

| Observation | Action |
|---|---|
| No current lock, unauthorized service or unsupported audit command | Mark the check **not run** with its reason. Ask for the missing permission or propose the correct lock step. |
| Command failed, JSON incomplete or supplied report stale | Mark **not verified**. Never use this input to clean up constraints. |
| Advisory has no compatible fix or conflicts with a cap/pin | Report the advisory, affected version and decision needed. Keep existing policy. |
| Control/probe fails because of cache, network, workspace layout or resolver errors | Preserve the entry. Explain the uncertainty under `review`; lack of resolution is not itself removal evidence. |
| Tests or re-audit fail after an edit | Distinguish the written change from the failed verification. Name the failing check and remaining issue. Do not claim resolution or silently undo the edit. |

Return to the [report format](reporting.md) and give one actionable next step.
