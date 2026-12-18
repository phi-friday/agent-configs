"""Validate audit input and plan scoped changes to uv constraint-dependencies."""

import asyncio
import json
import re
import tomllib
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TypedDict
lazy from pathlib import Path

from packaging.utils import canonicalize_name
from packaging.version import Version

from . import releases
from .direct import direct_requirement_floors
from .project import Bounds, Config, ConstraintChanges, Entry, ReportDict, parse_bounds
lazy from .probe import RemovalProbe

_MAX_COMMENT_CVE_IDS = 3

# constraint-dependencies 의 `"name<spec>",` 한 줄(뒤 주석 허용)을 인식합니다.
_CONSTRAINT_ENTRY_RE = re.compile(
    r'^"(?P<name>[A-Za-z0-9._-]+)(?P<spec>[^"]+)"\s*,?(?:\s*#.*)?$'
)


class AuditTarget(TypedDict):
    fixed_in: str
    cve_ids: list[str]


def _audit_targets(audit_json: str) -> dict[str, AuditTarget]:
    data = json.loads(audit_json)
    if not isinstance(data, dict) or not isinstance(data.get("vulnerabilities"), list):
        raise TypeError("Expected uv audit JSON with a vulnerabilities array")
    targets: dict[str, AuditTarget] = {}
    for item in data["vulnerabilities"]:
        if not isinstance(item, dict):
            raise TypeError("Invalid advisory")
        package = item.get("dependency") or item.get("package")
        vuln = item.get("vulnerability", item)
        if (
            not isinstance(package, dict)
            or not isinstance(vuln, dict)
            or not isinstance(package.get("name"), str)
        ):
            raise TypeError("Missing audited package")
        name = canonicalize_name(package["name"], validate=True)
        fixes = vuln.get("fix_versions", vuln.get("fixed_in", []))
        aliases = vuln.get("aliases", [])
        if not isinstance(fixes, list) or not isinstance(aliases, list):
            raise TypeError("Malformed advisory fixes or aliases")
        if not all(isinstance(v, str) and v.strip() for v in (*fixes, *aliases)):
            raise TypeError("Expected non-empty strings in advisory fixes and aliases")
        target = targets.setdefault(name, {"fixed_in": "", "cve_ids": []})
        if fixes:
            versions = [Version(v) for v in fixes]
            if previous := target["fixed_in"]:
                versions.append(Version(previous))
            target["fixed_in"] = str(max(versions))
        target["cve_ids"] = sorted(set(target["cve_ids"]).union(aliases))
    return targets


async def _filter_audit_targets_by_cutoff(
    targets: dict[str, AuditTarget], config: Config, report: ReportDict
) -> dict[str, AuditTarget]:
    """패키지별 컷오프 안에서 설치할 수 있는 수정 버전만 남깁니다."""
    policy = config.policy
    eligible = targets.copy()
    check = []
    for name, target in targets.items():
        if name in config.sources or not target["fixed_in"]:
            report["skipped"].append({
                "package": name,
                "reason": "Explicit uv source"
                if name in config.sources
                else "No fix available",
            })
            del eligible[name]
        elif policy.resolve(name)[0]:
            check.append(name)

    def verify(name: str) -> tuple[bool, str | None]:
        _, metadata, error = releases.fetch_release_data(name)
        return not error and releases.eligible(
            metadata.get(targets[name]["fixed_in"]), policy.resolve(name)[0]
        ), error

    results = await releases.lookups(check, verify)
    for name in check:
        ok, error = results[name]
        if not ok:
            fix = targets[name]["fixed_in"]
            del eligible[name]
            section = report["failed"] if error else report["skipped"]
            source = policy.resolve(name)[1]
            reason = (
                error
                or f"Fixed version is newer than the {releases.CUTOFF_NOTES[source]}"
            )
            section.append({
                "package": name,
                "constraint": f">={fix}",
                "reason": reason,
            })
    return eligible


@dataclass(frozen=True, slots=True)
class _ExistingConstraint:
    """constraint-dependencies 에서 관리 대상으로 인식한 항목 하나입니다."""

    index: int
    name: str
    spec: str
    bounds: Bounds
    comment_indexes: tuple[int, ...]

    @property
    def quoted(self) -> str:
        """원문에 나타난 따옴표 포함 `이름+스펙` 문자열입니다."""
        return f'"{self.name}{self.spec}"'


def _parse_existing_constraints(entries: list[str]) -> dict[str, _ExistingConstraint]:
    """constraint 블록에서 `>=X`, `>=X,<Y`, `==X` 항목과 바로 앞 주석 줄을 찾습니다."""
    existing: dict[str, _ExistingConstraint] = {}
    pending_comments: list[int] = []
    for idx, entry in enumerate(entries):
        stripped = entry.strip()
        if stripped.startswith("#"):
            if re.match(r"# \[\d{4}-\d{2}-\d{2}\].*fixed in ", stripped):
                pending_comments = [idx]
            elif pending_comments and stripped.startswith("# Remove when upstream"):
                pending_comments.append(idx)
            else:
                pending_comments = []
            continue
        match = _CONSTRAINT_ENTRY_RE.match(stripped)
        if match and (bounds := parse_bounds(match["spec"])):
            existing[canonicalize_name(match.group("name"))] = _ExistingConstraint(
                index=idx,
                name=match.group("name"),
                spec=match.group("spec"),
                bounds=bounds,
                comment_indexes=tuple(pending_comments),
            )
        pending_comments = []
    return existing


def _raise_constraint(
    current: _ExistingConstraint, fixed_in: str
) -> tuple[str | None, str | None]:
    """기존 항목을 수정 버전 이상으로 올린 스펙 또는 사람이 검토할 사유를 계산합니다."""
    if Version(fixed_in) <= Version(current.bounds.lower):
        return None, None
    if current.bounds.operator == "==":
        reason = f"Pinned at =={current.bounds.lower}, below fixed version {fixed_in}"
    elif current.bounds.upper is not None and Version(current.bounds.upper) <= Version(
        fixed_in
    ):
        reason = (
            f"Fixed version {fixed_in} is outside the existing upper bound "
            f"<{current.bounds.upper}"
        )
    else:
        return f">={fixed_in}" + (
            f",<{current.bounds.upper}" if current.bounds.upper else ""
        ), None
    return None, reason + " — manual review required"


def _content_with_entries(
    content: str, block_span: tuple[int, int], entries: list[str]
) -> str:
    """constraint 블록을 주어진 줄(빈 문자열은 삭제된 줄)로 바꾼 내용을 만듭니다."""
    start, end = block_span
    block = _render_constraint_block([entry for entry in entries if entry])
    return content[:start] + block + content[end:]


def _extract_constraint_entries(
    content: str,
) -> tuple[list[str], tuple[int, int] | None]:
    key = "constraint-dependencies"
    config = tomllib.loads(content)
    if key not in config.get("tool", {}).get("uv", {}):
        return [], None
    pattern = r"(?ms)^[ \t]*constraint-dependencies\s*=\s*\[(.*?)\](?=[ \t\r]*(?:#|$))"
    for match in re.finditer(pattern, content):
        tagged = content[: match.start(1)] + "1" + content[match.end(1) :]
        if tomllib.loads(tagged)["tool"]["uv"][key] == [1]:
            entries = [line.rstrip() for line in match[1].splitlines() if line.strip()]
            return entries, match.span()
    raise ValueError("Unsupported tool.uv.constraint-dependencies layout")


def _insert_constraint_block(content: str, new_block: str) -> str:
    """Place a fresh ``constraint-dependencies`` block inside ``[tool.uv]``."""
    expected = tomllib.loads(content)
    expected.setdefault("tool", {}).setdefault("uv", {}).update(
        tomllib.loads(new_block)
    )
    for header in re.finditer(r"(?m)^[ \t]*\[tool\.uv\][ \t]*(?:#.*)?\r?$", content):
        pos = header.end()
        candidate = content[:pos] + "\n" + new_block + content[pos:]
        if tomllib.loads(candidate) == expected:
            return candidate
    return content.rstrip() + "\n\n[tool.uv]\n" + new_block + "\n"


def _render_constraint_block(entries: list[str]) -> str:
    if not entries:
        return "constraint-dependencies = []"
    return "constraint-dependencies = [\n" + "\n".join(entries) + "\n]"


_ARRAY_LINE = re.compile(r"""(?P<values>(?:[^#"']|"(?:[^"\\]|\\.)*"|'[^']*')*)""")


def _separate_last_entry(entries: list[str]) -> None:
    """Insert the missing comma before any comment on the last existing value."""
    for index in reversed(range(len(entries))):
        line = entries[index]
        match = _ARRAY_LINE.match(line)
        if match and (values := match["values"].rstrip()):
            if not values.endswith(","):
                entries[index] = values + "," + line[len(values) :]
            return


def _comment_for_constraint(
    package: str, cve_ids: list[str], fixed_in: str
) -> list[str]:
    preferred = [i for i in cve_ids if i.startswith("CVE-")] or cve_ids
    shown = preferred[:_MAX_COMMENT_CVE_IDS]
    ids = " / ".join(" ".join(alias.split()) for alias in shown) or package
    hidden = len(cve_ids) - len(shown)
    if hidden > 0:
        ids = f"{ids} (+{hidden} more advisories)"
    return [
        f"    # [{datetime.now(UTC).date().isoformat()}] {ids} — fixed in {fixed_in}",
        (
            f"    # Remove when upstream requires >={fixed_in}. "
            f"Check: uv tree --package {package}"
        ),
    ]


async def _probe_absent_constraints(
    lock_dir: Path | None,
    content: str,
    entries: list[str],
    block_span: tuple[int, int] | None,
    absent: dict[str, _ExistingConstraint],
    removal_probe: RemovalProbe,
) -> tuple[set[int], list[tuple[str, Entry]]]:
    """audit 에 없는 constraint 를 하나씩 probe 해 제거·유지·검토로 나눕니다."""
    decisions: list[tuple[str, Entry]] = []
    drop: set[int] = set()
    if block_span is None:
        return drop, decisions
    working = entries[:]
    for pkg, current in absent.items():
        removal = (current.index, *current.comment_indexes)
        control = ["" if idx in removal else entry for idx, entry in enumerate(working)]
        probe = working[:]
        probe[current.index] = entries[current.index].replace(
            current.quoted, f'"{current.name}<{current.bounds.lower}"', 1
        )
        outcome = await asyncio.to_thread(
            removal_probe,
            lock_dir,
            _content_with_entries(content, block_span, control),
            _content_with_entries(content, block_span, probe),
            current.name,
            current.bounds.lower,
        )
        entry: Entry = {
            "package": pkg,
            "constraint": current.spec,
            "reason": outcome["reason"],
        }
        status = outcome["status"]
        if status == "redundant" and current.bounds.upper is not None:
            entry["reason"] = (
                f"{outcome['reason']}; the entry also caps <{current.bounds.upper}, "
                "so decide whether that cap is still needed"
            )
            status_key = "review"
        elif status in {"redundant", "unused"}:
            status_key = "removed"
            drop.update(removal)
            working = control
        else:
            status_key = "kept" if status == "needed" else "review"
        decisions.append((status_key, entry))
    return drop, decisions


async def plan_audit(
    pyproject_path: Path,
    content: str,
    config: Config,
    audit_json: str,
    removal_probe: RemovalProbe,
) -> tuple[str, ReportDict]:
    """uv audit 결과를 constraint-dependencies 에 반영합니다."""
    report: ReportDict = {"updated": [], "failed": [], "skipped": []}
    targets = _audit_targets(audit_json)
    direct_floors = direct_requirement_floors(config)
    entries, block_span = _extract_constraint_entries(content)
    existing = _parse_existing_constraints(entries)
    changes: ConstraintChanges = {
        k: [] for k in ("added", "updated", "removed", "kept", "review")
    }
    counts: Counter[str] = Counter(
        canonicalize_name(m[0])
        for dep in config.constraints
        if (m := re.match(r"[\w.-]+", dep.strip()))
    )
    absent = {
        pkg: current
        for pkg, current in existing.items()
        if current.comment_indexes
        and counts[pkg] == 1
        and pkg not in targets
        and pkg not in config.sources
        and current.bounds.operator != "=="
    }
    lock_dir = (
        pyproject_path.parent if pyproject_path.name == "pyproject.toml" else None
    )
    eligible, (drop, decisions) = await asyncio.gather(
        _filter_audit_targets_by_cutoff(targets, config, report),
        _probe_absent_constraints(
            lock_dir, content, entries, block_span, absent, removal_probe
        ),
    )
    new_entries = entries[:]
    for pkg, info in eligible.items():
        fixed_in = info["fixed_in"]
        if pkg in direct_floors and (Version(fixed_in) <= direct_floors[pkg]):
            continue
        ids = info["cve_ids"]
        record: Entry = {"package": pkg, "fixed_in": fixed_in, "cve_ids": ids}
        current = existing.get(pkg)
        if counts[pkg] and (not current or counts[pkg] > 1):
            changes["review"].append({
                "package": pkg,
                "reason": "Complex or duplicate constraint",
            })
            continue
        if current is None:
            _separate_last_entry(new_entries)
            changes["added"].append({**record, "constraint": f">={fixed_in}"})
            new_entries.extend(_comment_for_constraint(pkg, ids, fixed_in))
            new_entries.append(f'    "{pkg}>={fixed_in}",')
            continue
        new_spec, review_reason = _raise_constraint(current, fixed_in)
        if review_reason is not None:
            changes["review"].append({
                **record,
                "constraint": current.spec,
                "reason": review_reason,
            })
            continue
        if new_spec is None:
            continue
        new_entries[current.index] = entries[current.index].replace(
            current.quoted, f'"{current.name}{new_spec}"', 1
        )
        changes["updated"].append({
            **record,
            "old_constraint": current.spec,
            "new_constraint": new_spec,
        })

    for category, entry in decisions:
        changes[category].append(entry)
    new_entries = [e for i, e in enumerate(new_entries) if i not in drop]
    report["constraint_changes"] = changes
    if new_entries != entries:
        if block_span is None:
            content = _insert_constraint_block(
                content, _render_constraint_block(new_entries)
            )
        else:
            content = _content_with_entries(content, block_span, new_entries)
    return content, report
