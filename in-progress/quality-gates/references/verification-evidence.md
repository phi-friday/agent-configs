# Verification Evidence

Every completion claim must map to fresh evidence.

## Gate Function

```text
1. IDENTIFY the exact claim and its directly required outputs.
2. TRACE dependencies and references recursively to collect transitive required and connected outputs.
3. CHOOSE the command or inspection that proves each output and each applicable gate.
4. RUN the verification in the current state.
5. READ the exit code and full output.
6. CHECK completeness, correctness, and coherence separately.
7. CLAIM only what the output proves.
```

If any step is missing, do not make the claim.

## Claim-To-Proof Map

| Claim | Proof |
|---|---|
| Tests pass | test command output, exit 0, 0 failures |
| Build succeeds | build command output, exit 0 |
| Typecheck clean | typecheck command output, 0 errors |
| Lint clean | lint command output, 0 errors |
| Bug fixed | original repro no longer fails |
| Regression protected | test failed before fix and passes after fix |
| Requirements met | requirement checklist verified item by item |
| Review addressed | every review item mapped to fix, rejection, or clarification |
| Agent completed work | inspect changed files and verify relevant behavior |
| Required output coverage | inventory and evidence for every direct, transitive required, and connected output |
| Completeness, correctness, and coherence | separate evidence for each applicable gate; one passing dimension cannot substitute for another |
| Destructive follow-up safe | latest post-change sync/parity comparison across every affected required and connected output, followed by a passing recheck |

## Reading Output

Check:

- command actually ran
- exit code
- failure/error count
- every direct, transitive required, and connected output was covered
- the three gates were evaluated separately
- synchronization and parity were rechecked after the latest producer or source change
- skipped tests or filtered suites
- warnings that affect the claim
- whether output was truncated by tooling
- whether the command covered the changed area

If the output is truncated, inspect the full artifact/log before making broad claims.

## Scoped Claims

Partial verification is acceptable only with a scoped claim.

Good:

```text
Targeted auth tests pass: `npm test auth.test.ts` reported 12/12 pass.
```

Bad:

```text
Tests pass.
```

## Regression Test Proof

For regression tests, prove the test can fail.

Preferred sequence:

```text
write test
run → fail for expected reason
apply fix
run → pass
```

If the fix already exists and cannot be reverted safely, state that limitation. Do not claim a full red-green proof.

## Sync/Parity Before Destructive Follow-Up

Before archive, move, delete, or another hard-to-reverse action:

1. enumerate every affected required and connected output
2. verify synchronization and parity after the latest change, comparing producer/source with consumer/target state
3. stop if synchronization is pending, failed, partial, stale, or lacks evidence
4. run the action only after a parity recheck passes; if no synchronization is needed, record why parity already holds

## Requirement Checklist

Tests passing do not prove every requirement is met.

For plans/specs, create a checklist:

```md
- [x] Requirement A — evidence
- [x] Requirement B — evidence
- [ ] Requirement C — missing, explain
```

Report gaps instead of hiding them.

## Optional And Required Evidence

- Missing optional output or evidence means only that check is skipped; record the reason.
- Missing or unresolved required output, dependency, or evidence blocks the claim.
- If only part of the output graph or only some gates can be verified, narrow the claim and list the unverified portion. Partial evidence is not an all-clear result.
