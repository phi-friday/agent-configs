# Version constraints and release windows

Use this guide for **direct updates**. Security floors follow the [audit workflow](security-audit.md) instead. All versions below illustrate the rules; look up real release data for the selected project.

## Identify direct requirements

| TOML location | Treatment |
|---|---|
| `[project]` → `dependencies` | Runtime requirements |
| `[project.optional-dependencies]` | Each extra's array |
| `[dependency-groups]` | String entries in each group. Leave include-group objects alone. |
| `[tool.uv]` → `dev-dependencies` | Legacy development requirements |
| `[tool.uv]` → `constraint-dependencies`, `override-dependencies` | Never change in normal mode. |
| Build requirements, unrelated tables, comments | Outside the update scope. |

- Compare names case-insensitively, collapsing runs of dots, underscores and hyphens to a hyphen. A filter contains **distribution names**, not import paths, extras or version specs.
- Leave self-references alone. Skip entries with an explicit uv source. Direct URLs, VCS paths and private distributions are not public lookup candidates. Do not reproduce a raw requirement that contains a URL in an answer.
- Query each normalized public name once. The same name and constraint may occur in multiple groups or extras. Change all matching occurrences, preserving markers, extras and unrelated text. Report that transition once. Different constraints on the same package are distinct transitions.
- If a named package is missing from results, inspect its declaration. It may be absent, private, a self-reference, an unsupported form, or only transitive. Do not silently switch to a full update.

## Calculate the new constraint

Let `V` be the newest eligible stable release. Only raise a supported lower bound or pin when `V` is newer. The updater preserves the **shape**, not necessarily the original compatibility ceiling.

| Input | Example V | Proposed value | Rule |
|---|---|---|---|
| `==1.2.0` | `1.4.1` | `==1.4.1` | Exact pin |
| `>=1.2.0` | `2.3.1` | `>=2.3.1` | Minimum |
| `>=1.2.0,<2.0` | `2.3.1` | `>=2.3.1,<3.0` | Upper major exceeds lower major: next major of V |
| `>=0.100.0,<0.101.0` | `0.115.6` | `>=0.115.6,<0.116.0` | Same major: next minor of V |
| `>=1.2.3,<1.2.5` | `1.2.6` | `>=1.2.6,<1.3.0` | Patch-width ranges also use the next minor |

A new ceiling can widen **or narrow** the accepted range. Flag this in the response. If the request says “within existing bounds”, “patch only” or otherwise imposes a narrower policy, preview first. Do not use an unrestricted apply when the candidate exceeds the authorized scope.

Skip unversioned entries, wildcards, `~=`, `!=`, strict lower or lone upper bounds, multiple exclusions and unrecognized forms. Do not invent a constraint for them. Report any unsupported declaration relevant to the request.

## Select the effective cutoff

Read the file again on every invocation. Example:

```toml
[tool.uv]
exclude-newer = "7 days"

[tool.uv.exclude-newer-package]
fastapi = false
httpx = "2026-01-15T12:00:00Z"
```

| Package policy | Effective window |
|---|---|
| Explicit `false` | Exempt from the global limit; still require a stable, non-yanked release. |
| Package date, timestamp or duration | Replace the global limit for that package. |
| No package override | Inherit the global value. |
| Neither set | No date limit. |

The script accepts quoted dates and timestamps, single-unit durations such as `3 days` or `1 week`, and ISO durations such as `PT24H` or `P7D`. It interprets a date without a time at midnight UTC. Relative windows depend on the invocation time. Invalid settings are errors, not permission to retry without a cutoff.

For a normal lookup, examine PyPI release artifacts, not just the advertised latest version. Ignore invalid versions, pre-releases (including alpha, beta and release candidates), development builds, empty releases and yanked files. With a cutoff, require at least one non-yanked artifact with a known upload time **at or before** it. Compare versions using Python version ordering, not strings. This does not prove there is a compatible wheel for the user's interpreter or platform.

## Translate results into decisions

- **Already at latest eligible version**: say “current under the global/package cutoff”, not “newest on PyPI”. State any explicit exemption when comparing packages.
- **Current minimum or pin above the latest eligible version**: show both values. Flag a possible lock conflict. Ask whether to review a package-specific exception or a lower approved pin. Never do either silently.
- **No eligible stable release**: distinguish a lookup that returned no usable artifacts from a network failure. Do not infer that the dependency is current.
- **Security fix not eligible**: keep the existing floor. Explain the cutoff, confirm release availability and suggest when to recheck. Do not treat a withheld fix as resolved.

See [reporting](reporting.md) for placement and [error handling](error-handling.md) for failure cases.
