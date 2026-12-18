---
name: update-pyproject-deps
description: "Check outdated Python dependencies in pyproject.toml, bump all or selected packages, or review uv audit findings and constraint-dependencies fixes. Use for Python 의존성 확인·업데이트, 특정 패키지 버전 올리기, uv 보안 감사·전이 의존성 패치. Not for new installs, Python interpreter upgrades, unrelated manifests or general CVE questions."
---

# Update pyproject.toml Dependencies

## Non-Negotiables

- **Check means preview.** Never pass `--apply` for inspection, an ambiguous request or an audit alone. Never broaden a named request to all packages.
- **Protect private data.** Inspect sources before any external lookup. Never send private identifiers to public services or echo private names, paths, credentials or raw source URLs in the reply.
- **Keep policy separate.** Normal updates must not change uv constraints, overrides, indexes or release cutoffs. An audit finding is not authorization to change policy.
- **Verify each claim.** An eligible release, a TOML edit, a resolved lock and a verified security fix are four different results.
- **Report partial results.** Never hide successful changes after a failure, describe a skipped check as clean, or infer “up to date” from an empty change list.

## Supporting References

- [Version constraints](references/version-constraints.md) — read before selecting versions or interpreting a cutoff.
- [Security audit](references/security-audit.md) — read before a post-update check, an audit request or a constraint change.
- [Error handling](references/error-handling.md) — consult on any failure, blocked release or ambiguous empty result.
- [Reporting](references/reporting.md) — use the output contract and examples before replying.

## Use When

| User intent | Route |
|---|---|
| “What's outdated?”, “show candidates”, unclear write intent | Preview → report. No automatic audit. |
| “Update all”, “bump only X and Y” | Apply only that scope → check the lock and security → report. |
| “Audit this project”, “explain this audit JSON” | Inspect the current lock or supplied findings → report. No remediation. |
| “Fix these vulnerabilities”, “review transitive constraints” | Inspect findings → check direct fixes → preview policy changes → request approval. |

Do not use this workflow to add new packages, change Python itself or edit non-Python manifests.

## Phase 1 — Establish the Target and Scope

1. Locate the requested file, defaulting to `pyproject.toml` in the target directory. If multiple projects match, ask which one. Identify the lock-owning project, especially in a workspace.
2. Resolve `SKILL_DIR` from this skill's directory and `TARGET` from the selected TOML file. Use absolute paths. Use the bundled script together with its sibling `deps/` package. Do not copy just the entry file into the target repository.
3. Inspect local instructions, registry rules, `[tool.uv.sources]`, cutoff settings and any separate `uv.toml`. The script reads release policy only from the target TOML. Stop if an external policy would change the result.
4. For mixed sources, allowlist confirmed public names with `--packages`. If none are eligible, do not run an unrestricted lookup. Check audit-service authorization separately; package filters do not restrict a whole-lock audit.

## Phase 2 — Preview or Apply Direct Updates

Choose **one** invocation. The first previews all eligible packages. The second applies a named subset; replace the names with the requested ones.

```bash
uv run --script --python 3.15t "$SKILL_DIR/scripts/update_deps.py" "$TARGET"
uv run --script --python 3.15t "$SKILL_DIR/scripts/update_deps.py" "$TARGET" --packages fastapi pydantic --apply
```

- The default target is the current directory's `pyproject.toml`. Place an explicit path before `--packages` (`-p`). Omit the package flag only for an authorized full scope.
- Keep `==X`, `>=X` and `>=X,<Y` shapes. Compare old and new ceilings, extras, markers and repeated declarations. Never lower a pin or relax a cutoff to force an update.
- Read stdout JSON, or use `--output FILE` (`-o`) for a fresh, separate report. Never reuse an existing report after failure. Check the exit status and stderr first.
- Compare `updated`, `failed`, `skipped` and `applied` with the actual diff. Check that every intended occurrence changed and unrelated text stayed intact. Stop on discrepancies.
- On preview, go directly to the report. After an update request, continue even when there were no changes. A fatal script error instead follows the error guide.

## Phase 3 — Verify Without Implicit Remediation

After a direct update, perform a read-only security check when the lock, project policy and service authorization permit it. For audit-only requests with supplied JSON, inspect that input instead of running a new scan.

Run from the lock owner's directory. Run the second command only if the first succeeds and sending the lock's package metadata is allowed.

```bash
uv lock --check
uv audit --locked --output-format json
```

- Missing or stale lock, blocked network, unsupported uv or user opt-out: report **not run** or **not verified**, with the reason. Do not silently regenerate a lock or sync an environment.
- If verification finds vulnerabilities, report the affected versions and known fixes. Stop unless remediation is in scope.
- A lock update, environment sync and regression tests follow project policy and user authorization. Suggest the next relevant command; never claim it ran without evidence.

## Phase 4 — Review Security Constraints

1. Prefer a compatible direct dependency update. Use a temporary `[tool.uv].constraint-dependencies` floor only for a necessary transitive fix. Never add a transitive package to published dependencies just to silence an advisory.
2. Set `AUDIT_JSON` to a complete, validated audit report. Use a trusted project: preview can run `uv lock` in temporary copies and check release dates on PyPI. Never mix `--audit` with `--packages`.

```bash
uv run --script --python 3.15t "$SKILL_DIR/scripts/update_deps.py" "$TARGET" --audit "$AUDIT_JSON"
```

3. Explain additions, raises, removals and unresolved decisions. A clean audit alone never proves that a constraint can be removed.
4. Get approval for the **entire** proposed set, including removals. Recheck the inputs and run the same invocation with `--apply` only within that approval. Stop if the proposed scope changes. Verify the diff, updated lock, repeat audit and relevant tests separately.

## Report Format

Use the user's language. Start with the mode, actual write state and counts. Keep this order; omit empty optional sections.

| Package | Previous constraint | Proposed or applied constraint | Eligible version |
|---|---|---|---|
| fastapi | `>=0.100.0,<0.101.0` | `>=0.115.6,<0.116.0` | `0.115.6` |

1. **Changes** — use the table above. Mark moved ceilings and distinguish eligible from absolute latest.
2. **Failures** — package, constraint and observed reason. Immediately follow with a separate **Possible causes** block whenever any lookup fails.
3. **Skipped** — explain unsupported specs, excluded sources and cutoff conflicts. Summarize routine current packages.
4. **Security and constraints** — state the audit status. Give removal reasons, retained count and names, and every review item with its reason and decision.
5. **Verification and next step** — distinguish performed checks from recommendations. Ask for the first unresolved decision or suggest one next command.

Use the [full examples](references/reporting.md) for mixed results, no changes and security reviews. Do not paste the raw JSON as the report.
