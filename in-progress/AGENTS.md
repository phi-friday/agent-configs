# Repository Guidelines

## Project Overview

This repository is a personal AI-agent configuration and first-party skill authoring repo. Canonical skill sources live in `in-progress/`; published/runtime copies live in `skills/`; external inspiration and provenance material lives in `references/` Git submodules.

## Architecture & Data Flow

- `scripts/publish-skills.ts` is the main orchestration script. It discovers publishable skills under `in-progress/*/SKILL.md`, checks `.skill-lock.json`, removes unmanaged skill outputs from `skills/`, copies publishable skill directories into `skills/` without their tests (`tests/` directories, `test_*.py`, `conftest.py`, `*.test.*`) or tool caches (`__pycache__`, `*.pyc`, `.pytest_cache`, `.ruff_cache`, `.cache`), and updates each published `README.md` with the commits this repository records for the submodules it references (the index entry `git add references/<path>` sets, not a newer commit merely checked out in the submodule).
- Publishing is intentionally file-based and deterministic: skill lists are sorted, and independent file and git work runs concurrently (`Promise.all`).
- External material flows through `references/` only. If custom skill content copies or substantially derives from a reference repo, preserve the relevant MIT notice in `NOTICE.md` and document reference paths in the skill docs.
- Runtime consumption is via `scripts/setup-agents.ts`, which links this repository to `~/.agents` and installs lock-managed skills.

## Key Directories

- `in-progress/`: first-party skill source of truth. Typical skill shape: `SKILL.md`, `SKILL.kr.md`, `README.md`, `README.kr.md`, plus optional `references/` and `scripts/`.
- `skills/`: published/runtime skill output. Prefer editing `in-progress/` and republishing instead of editing generated copies directly. Lock-managed external outputs are listed in `skills/.gitignore`.
- `references/`: external Git submodules (`mattpocock/skills`, `obra/superpowers`, `Fission-AI/OpenSpec`). Treat as vendored reference material, not first-party code.
- `.omp/`: harness integration. `.omp/lsp.yaml` starts Pyrefly and Ruff language servers through local `uv` tooling.

## Development Commands

```sh
# Populate external reference material
git submodule update --init --recursive

# Link this repo as the active agent config
bun run setup                 # bun scripts/setup-agents.ts

# Publish first-party skills from in-progress/ into skills/
bun run skills:publish        # bun scripts/publish-skills.ts

# Install missing lock-managed external skills only
bun run skills:install        # bun scripts/install-locked-skills.ts

# Poe aggregate from pyproject.toml
uv run poe lint

# Individual tool commands; avoid invoking underscored Poe internals directly
uv run ruff format in-progress
uv run ruff check in-progress
uv run pyrefly check in-progress
uv run flake8 in-progress
uv run pytest          # pytest suites under in-progress/ ([tool.pytest] in pyproject.toml); also `uv run poe test`

# TypeScript skill scripts (bun; dev tools live in the root package.json, never inside a skill)
bun install
bun run lint          # oxlint -c oxlint.config.ts (type-aware)
bun run typecheck     # tsc -p tsconfig.json
bun run format        # oxfmt, TS/JS files only
bun run format:check
bun test              # bun:test over scripts/ and in-progress/ (bunfig.toml ignores skills/, references/)
```

The repository scripts in `scripts/` are Bun TypeScript with no dependencies beyond Bun; for edits there, run `bun test ./scripts` with `bun run lint`, `bun run typecheck`, and `bun run format:check`. For Python skill scripts, use tools installed from `pyproject.toml` via `uv run` or Poe.

## Code Conventions & Common Patterns

- Python targets 3.15 behavior in tooling (`ruff.toml`, `pyrefly.toml`, `.python-version` is `3.15t`); `pyproject.toml` requires `>=3.15.2`. A standalone skill script (e.g. `github-pr-review/scripts/detect_mode.py`) uses the same PEP 723 header, and its skill docs run it with `uv run --script --python 3.15t`.
- Formatting: Ruff, 88 columns, spaces, double quotes, preview formatting enabled. Ruff/Pyrefly exclude `skills/**` and `references/**`.
- Type style: keep annotations explicit. Pyrefly checks unannotated definitions and promotes many type issues to errors.
- Python script style: stdlib-first, `pathlib.Path`, deterministic sorted filesystem lists, bounded `ThreadPoolExecutor` for slow independent I/O, small helpers for validation and subprocess calls.
- Repository script style (`scripts/*.ts`): Bun and `node:` built-ins only, deterministic sorted filesystem lists, `Promise.all` for independent I/O; each entry point exports its functions and runs only under `import.meta.main`, so tests import them.
- Error handling: fail fast with clear prefixed stderr messages and exit 1 (Python: `SystemExit(1)`; `scripts/`: throw `ScriptError`, which `runMain` prints); keep required vs optional subprocess behavior explicit.
- Markdown skill style: frontmatter, imperative headings, explicit Always/Never rules, concise examples, and adjacent reference docs instead of hidden assumptions. English and Korean files should stay aligned when both exist.

## Important Files

- `scripts/publish-skills.ts`: Publish pipeline and reference-commit marker updater.
- `.skill-lock.json`: Lock file for protected skill roots.
- `scripts/lock.ts`: Reads `.skill-lock.json` for both the installer and the publisher.
- `README.md`: Repository purpose, submodule setup, and reference/license policy.
- `NOTICE.md`: Third-party MIT notice tracking for copied or derived material.
- `.gitmodules`: External reference repository declarations.
- `ruff.toml`: Lint and format policy.
- `pyrefly.toml`: Static typechecking policy.
- `.omp/lsp.yaml`: Pyrefly LSP launch configuration.
- `scripts/setup-agents.ts`: Cross-platform setup entrypoint that links `~/.agents` to this repo and installs lock-managed skills.
- `skills/.gitignore`: Lists ignored published skill output directories.

## Runtime/Tooling Preferences

- Bun runs the repository scripts in `scripts/`; prefer `uv` for Python script/tool execution and lockfile-backed environments.
- Prefer `uv run poe lint` for the configured aggregate check. Use direct `uv run ruff ...`, `uv run pyrefly ...`, or `uv run flake8 ...` for narrow file- or tool-specific checks.
- Node/npm is required only for lock-managed skill installation through `npx skills add`.
- Keep `references/` initialized when updating skills that cite upstream material. Publishing stamps the submodule commit the repository records, so pulling a submodule changes nothing published; run `git add references/<path>` once the skills reflect the newer upstream, then publish.
- Do not run checks over `references/**` or generated `skills/**` unless intentionally working inside external/generated trees.

## Testing & QA

- The repository scripts and TypeScript skill scripts have `bun test` suites (`scripts/tests/`, `in-progress/<skill>/scripts/tests/`); run `bun run lint`, `bun run typecheck`, and `bun run format:check` with them. Python skill scripts have pytest suites (`in-progress/<skill>/scripts/**/tests/test_*.py`); run `uv run pytest` with the Ruff/Pyrefly/Flake8 checks.
- For Python/script changes, run the narrowest relevant Ruff/Pyrefly/Flake8 checks and exercise changed behavior directly.
- For `scripts/publish-skills.ts`, prefer temporary directories via `REPO_ROOT`, `IN_PROGRESS_DIR`, `SKILLS_DIR`, and `LOCK_FILE` instead of mutating real skill outputs.
- For `scripts/install-locked-skills.ts`, verify lock parsing/missing-skill behavior with temporary `REPO_ROOT`/`LOCK_FILE`; avoid real global installs unless that is the behavior under test.
- Follow the repository's own skill guidance: behavior-first checks, public interfaces, fresh evidence before claiming done, and exact command/output scope in final reports.
