# update-pyproject-deps

[English](README.md) | [한국어](README.kr.md)

Check which Python dependencies can move to newer stable releases, apply a scoped update, or review a security fix. A report distinguishes a candidate from a file edit, a resolved lock and a verified fix.

## File Layout

```text
update-pyproject-deps/
├─ SKILL.md
├─ SKILL.kr.md
├─ README.md
├─ README.kr.md
├─ references/
│  ├─ version-constraints.md
│  ├─ security-audit.md
│  ├─ reporting.md
│  └─ error-handling.md
└─ scripts/
   ├─ update_deps.py
   ├─ deps/
   │  ├─ __init__.py
   │  ├─ project.py
   │  ├─ releases.py
   │  ├─ direct.py
   │  ├─ audit.py
   │  └─ probe.py
   └─ tests/                 (source only)
      ├─ conftest.py
      ├─ test_update_deps.py
      ├─ test_direct.py
      ├─ test_releases.py
      ├─ test_audit.py
      ├─ test_probe.py
      ├─ evals.json
      ├─ trigger_eval_set.json
      └─ fixtures/
```

## File Roles

- [SKILL.md](SKILL.md) and [SKILL.kr.md](SKILL.kr.md): agent instructions, authorization boundaries, workflow and required response format.
- [Version constraints](references/version-constraints.md): supported declarations, range ceilings, release windows and exceptions.
- [Security audit](references/security-audit.md): read-only verification, advisory input, temporary lock probes and remediation approval.
- [Reporting](references/reporting.md) and [error handling](references/error-handling.md): map JSON to user-facing tables, possible causes and decisions.
- [scripts/update_deps.py](scripts/update_deps.py): CLI, preview/apply boundary and staged file replacement. [Project parsing](scripts/deps/project.py) owns shared constraints and report fields.
- [Direct updates](scripts/deps/direct.py) use [release lookups](scripts/deps/releases.py). [Audit planning](scripts/deps/audit.py) checks whether [isolated locks](scripts/deps/probe.py) justify removing a floor.

## Requirements

Keep `scripts/deps/` beside `scripts/update_deps.py`; the entry file alone is not the skill. The documented file-based invocation runs from any working directory without setting `PYTHONPATH` or editing `sys.path`. The repository's Pyrefly search path is only for static analysis.

Run the bundled script with uv and Python 3.15t. Its inline metadata declares the interpreter and library requirements; it does not install the target project's dependencies. First use can require an interpreter or dependency download. Public releases require permitted PyPI access. Live audits require an approved service, a compatible uv and a current project lock.

## Scope

| Request | Action | Files affected |
|---|---|---|
| Check outdated packages | Preview all authorized packages or a named subset | None by default |
| Update packages | Apply only the requested direct declarations | Target TOML if changed |
| Check security | Inspect the supplied report or audit the current lock | No project edits |
| Remediate vulnerabilities | Preview constraints; obtain approval for the full change set | Target TOML after approval |

An explicit `--output FILE` writes a report, even in preview. Lock regeneration, environment sync and security-policy edits are separate permissions. The tool does not resolve private package indexes or calculate full installation compatibility.

## Core Flow

1. Identify the target and allowed package sources. Choose preview, update, audit or remediation.
2. For direct updates, check stable releases and preserve constraint shape. For remediation, consider a direct fix before changing transitive floors.
3. Inspect results and any diff. After an update request, check security against a current lock when authorized, including no-op updates. Never turn a check into automatic remediation.
4. Report what changed, what failed, what needs a decision, and which checks actually ran.

## Development

From the source repository root:

```bash
uv run pytest in-progress/update-pyproject-deps
uv run --script --python 3.15t in-progress/update-pyproject-deps/scripts/update_deps.py --help
```

- Run the offline Python suite for script behavior. It replaces network and resolver boundaries where necessary.
- For each case in `scripts/tests/evals.json`, copy the named fixture into a fresh directory as `pyproject.toml`. Copy any audit fixture separately. Simulate the stated release, lock and service conditions. Compare both the diff and the final answer with **each** assertion. Record pass/fail and evidence outside the fixture. The Python suite alone does not grade agent replies.
- Evaluate `scripts/tests/trigger_eval_set.json` separately against the skill description. The example versions and advisories are synthetic inputs, not security guidance.

Publish from the editable source. The runtime copy includes the guides and script, not tests or caches.
