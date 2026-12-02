---
name: slop-review
description: "Use to audit existing code in a file, module, or repository, or to review a change, for low-value complexity, brittle contracts, and tests tied to incidental details. 기존 코드나 변경 사항에서 불필요한 복잡성, 취약한 계약, 구현 세부사항에 묶인 테스트를 찾아 수정 여부를 판단할 때."
---

# Slop Review

Find code that costs more to maintain than it gives its callers. Judge observable behavior and maintenance cost, not whether a human or a model wrote the code.

## Non-Negotiables

- Never turn a resemblance into a finding. Name the real cost and the purpose the code does or does not serve.
- Never report full coverage until all ten cases have been assessed against the stated scope.
- Do not edit during a review. Improve only when the user requests changes.

## Use When

Use this skill to audit existing code, review a change, or simplify code and tests without losing useful behavior. It is not an authorship detector or a substitute for diagnosing a failing system.

## Phase 1 — Establish Scope and Contracts

Choose the scope from the request, not from Git status.

- **Existing-code audit:** Honor any named file, directory, module, or repository. Inspect the current code, including unchanged files. An existing diff can provide context but does not limit the audit; an empty diff is not a blocker.
- **Change review:** Use the named comparison or the active diff when it represents the requested change. Inspect callers, tests, and contracts beyond the touched lines for evidence, but report only issues introduced or exposed by the change. If you cannot identify the requested change, ask for the comparison rather than reviewing an unrelated diff.
- **Audit without a named scope:** Map the project briefly. Start with the whole project if it is small enough to assess, or a clearly relevant component, and state that scope. If there is no clear starting point, ask which area to prioritize; do not substitute the active diff for the audit.

Break broad audits into components. Report the areas actually assessed and those still outstanding. Assess each of the ten cases across the scope you claim; do not count a sampled component as repository-wide coverage.

Identify what must survive a cleanup: caller-visible behavior and errors, public and persisted formats, intentional lifecycle effects, and operational signals someone relies on. A search limited to the repository cannot exclude external consumers of a public API.

## Phase 2 — Assess All Ten Cases

Work through the **Case Coverage Checklist** below. For each case, read its guide and assess the scoped code using the evidence it calls for. Use the quoted source examples to recognize the pattern. Some are incomplete sketches; assess your code against its own contracts rather than treating the excerpts as runnable fixes. Search can locate candidates, but read the relevant code and contracts before deciding; the absence of a keyword is not a negative result.

Mark each assessed case **checked**, including a justified **Not applicable**. A checked box records coverage, not a finding or a verified fix. Add a short outcome: **No finding** with the evidence considered, **Not applicable** with the reason the case’s subject is absent, or a reference to the relevant candidate decisions.

Leave the box **unchecked** if you could not assess the case, and name the blocker. For example, absent parsing code in a fully inspected set of test files can justify a checked **Not applicable**; a test file in scope that you cannot read does not. If you assessed the case but lack a decisive fact about one candidate, record that candidate as **Needs evidence**, not a confirmed finding.

## Phase 3 — Decide What to Change

For each candidate, cite `file:line`; explain its actual impact, who would notice, and what purpose a proposed change must preserve. Use the case guide to choose a disposition:

- **Fix** when the cost or defect and a safe change are supported. Recommend the smallest change that addresses the cause.
- **Keep** when the code enforces a real guarantee, simplifies a caller, or protects a useful contract. Explain the evidence rather than prescribing cleanup.
- **Needs evidence** when a concrete unknown could change the decision. Name the missing fact and how to resolve it; do not edit that candidate.

For example, an exact log assertion is brittle if it only follows the current wording. If an alert matches that exact message, the assertion protects an operational contract. Keep it until the alert contract changes.

Prioritize correctness, compatibility, and lost test coverage over readability. If two cases explain the same issue, report one finding and cross-reference it in both coverage entries.

## Phase 4 — Make and Verify the Change

For a review, describe the proposed correction and the verification that would prove it. Do not change code or tests.

When the user asked for improvements, establish a behavioral baseline and make confirmed fixes only. Protect unique test coverage before deleting brittle assertions. Preserve public contracts unless a migration is explicitly authorized. If missing evidence prevents a safe change, stop that fix and report what is needed.

Use the case guide’s verification advice and the applicable project checks. Compare behavior before and after; a smaller diff is not evidence of preserved behavior. Report the command and result, or say what could not be verified and why.

## Report

Put actionable findings first in the form `file:line — case — impact — smallest safe change — verification`. Summarize significant **Keep** and **Needs evidence** decisions separately. Include the filled **Case Coverage Checklist** for all ten cases, the scope it applies to, and any unchecked items with their blockers. Distinguish checks actually run from proposed checks. If no change is justified, state that without claiming coverage of unassessed cases.

## Case Coverage Checklist

- [ ] [MacGyver Class](references/macgyver-class.md) — A custom low-level primitive does not own a coherent operation or invariant.
- [ ] [Validate, Don’t Parse](references/validate-dont-parse.md) — Consumers recheck an invariant the producer could establish and preserve.
- [ ] [Load-bearing Façade](references/load-bearing-facade.md) — A façade keeps setup or a dependency after its original purpose is gone.
- [ ] [Paranoia-Driven Tests](references/paranoia-driven-tests.md) — An assertion does not protect a plausible regression.
- [ ] [Insanity-Driven Tests](references/insanity-driven-tests.md) — A real scenario is tested through incidental implementation details.
- [ ] [Sneaky Dict Side Dish](references/sneaky-dict-side-dish.md) — An auxiliary map carries fields that belong in the contract.
- [ ] [Thesaurus-Oriented Naming](references/thesaurus-oriented-naming.md) — Synonyms or qualifiers hide a shared domain concept.
- [ ] [Pinching Keystrokes](references/pinching-keystrokes.md) — Short names make readers decode the code.
- [ ] [Parsing XML with Regexes](references/parsing-xml-with-regexes.md) — Regex or string replacements assume one layout of a structured format.
- [ ] [Disposable Reusable {Closure,Struct,Interface}](references/disposable-reusable-abstractions.md) — A one-use abstraction adds indirection without a useful boundary.
