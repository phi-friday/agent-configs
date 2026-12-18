#!/usr/bin/env -S uv run --script --python 3.15t
# /// script
# requires-python = ">=3.15.2,<3.16"
# dependencies = ["packaging==26.4"]
# ///
"""Preview or apply dependency updates independently of the target environment."""

import argparse
import asyncio
import json
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path
from tempfile import TemporaryDirectory

from deps.audit import plan_audit
from deps.direct import plan_updates
from deps.probe import RemovalProbe, uv_lock_removal_probe
from deps.project import Config, ReportDict


def _save_project(target: Path, original: str, proposed: str) -> None:
    """Stage next to the resolved file, keeping a caller's symlink in place."""
    destination = target.resolve(strict=True)
    with TemporaryDirectory(dir=destination.parent) as folder:
        staged = Path(folder) / destination.name
        staged.write_text(proposed, encoding="utf-8", newline="")
        shutil.copymode(destination, staged)
        if destination.read_text(encoding="utf-8", newline="") != original:
            raise ValueError("Project changed during lookup; review a fresh preview")
        staged.replace(destination)


def run_update(
    pyproject_path: Path,
    *,
    packages: list[str] | None = None,
    audit_json: str | None = None,
    apply: bool = False,
    removal_probe: RemovalProbe = uv_lock_removal_probe,
) -> ReportDict:
    """Plan first and write only when the caller opts in."""
    content = pyproject_path.read_text(encoding="utf-8", newline="")
    config = Config.parse(content)
    if audit_json is not None:
        new, report = asyncio.run(
            plan_audit(pyproject_path, content, config, audit_json, removal_probe)
        )
    else:
        new, report = plan_updates(config, content, packages)
    if new != content:
        tomllib.loads(new)
    report["applied"] = apply and new != content
    if report["applied"]:
        _save_project(pyproject_path, content, new)
    return report


def main() -> None:
    """Run a read-only preview unless --apply is specified."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pyproject", nargs="?", type=Path, default="pyproject.toml")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--packages", "-p", nargs="+", metavar="NAME")
    group.add_argument("--audit", metavar="FILE", help="uv audit JSON or - for stdin")
    parser.add_argument("--apply", action="store_true", help="Write changes")
    parser.add_argument("--output", "-o", type=Path, help="JSON report destination")
    args = parser.parse_args()
    try:
        output = args.output
        inputs = [args.pyproject]
        if args.audit not in (None, "-"):
            inputs.append(Path(args.audit))
        if (
            output
            and output.exists()
            and any(output.samefile(source) for source in inputs)
        ):
            parser.error("Report path must differ from all input files")
        audit = None
        if args.audit is not None:
            audit = (
                sys.stdin.read()
                if args.audit == "-"
                else Path(args.audit).read_text(encoding="utf-8")
            )
        report = run_update(
            args.pyproject, packages=args.packages, audit_json=audit, apply=args.apply
        )
        data = json.dumps(report, ensure_ascii=False, indent=2)
        if output:
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(data, encoding="utf-8")
        else:
            sys.stdout.write(data + "\n")
    except (OSError, ValueError, TypeError, subprocess.SubprocessError) as error:
        sys.exit(json.dumps({"error": str(error)}))


if __name__ == "__main__":
    main()
