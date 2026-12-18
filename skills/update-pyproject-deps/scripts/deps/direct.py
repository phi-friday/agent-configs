"""Plan direct dependency updates and patch only the selected declarations."""

import asyncio
import re
from collections import Counter

from packaging.utils import canonicalize_name
from packaging.version import Version

from . import releases
from .project import Config, ReportDict, parse_bounds, parse_dep
lazy from .releases import CutoffSource, PackageLookupResult


def direct_requirement_floors(config: Config) -> dict[str, Version]:
    """Collect the highest declared lower bound for each normalized name."""
    floors: dict[str, Version] = {}
    for raw in config.requirements:
        if not (parsed := parse_dep(raw)):
            continue
        name, spec = parsed
        if bounds := parse_bounds(spec):
            key = canonicalize_name(name)
            minimum = Version(bounds.lower)
            floors[key] = max(floors.get(key, minimum), minimum)
    return floors


def _candidate(spec: str, latest: str, source: CutoffSource) -> tuple[str | None, str]:
    bounds = parse_bounds(spec)
    if not bounds:
        return None, "Unsupported constraint"
    op, lower, upper = bounds
    version, minimum = Version(latest), Version(lower)
    if version <= minimum:
        if (
            source in {"package", "global"}
            and not minimum.is_prerelease
            and version < minimum
        ):
            return None, releases.cutoff_blocked_reason(latest, source)
        return None, releases.already_latest_reason(latest, source)
    if upper:
        ceiling = (
            f"{version.major + 1}.0"
            if Version(upper).major > minimum.major
            else f"{version.major}.{version.minor + 1}.0"
        )
        return f">={latest},<{ceiling}", ""
    return f"{op}{latest}", ""


def _rewrite_direct(
    config: Config,
    content: str,
    changes: dict[tuple[str, str], str],
    pending: Counter[tuple[str, str]],
) -> str:
    """Let TOML distinguish direct entries from identical literals elsewhere."""
    if not changes:
        return content
    matches: list[re.Match[str]] = []

    def mark(match: re.Match[str]) -> str:
        matches.append(match)
        return f"__dep_index_{len(matches) - 1}__"

    tagged = re.sub(
        r"""(?<=["'])\s*[a-zA-Z0-9._-]+(?:\[[^\]\n]*\])?\s*(?:==|>=)[^;'"\n]+""",
        mark,
        content,
    )
    replacements = []
    tagged_requirements = Config.parse(tagged).requirements
    for before, raw in zip(config.requirements, tagged_requirements, strict=True):
        if before == raw or not (tag := re.match(r"__dep_index_(\d+)__", raw)):
            continue
        match = matches[int(tag[1])]
        if parsed := parse_dep(match[0]):
            name, spec = parsed
            if new := changes.get((canonicalize_name(name), spec)):
                start = match.start() + match[0].rindex(spec)
                replacements.append((start, start + len(spec), new))
    if len(replacements) != sum(pending[k] for k in changes):
        raise ValueError("Could not locate every dependency safely in the TOML file")
    parts = []
    offset = 0
    for start, end, new in sorted(replacements):
        parts.extend((content[offset:start], new))
        offset = end
    parts.append(content[offset:])
    return "".join(parts)


def _pending(
    config: Config, packages: list[str] | None, report: ReportDict
) -> Counter[tuple[str, str]]:
    wanted = {canonicalize_name(p) for p in packages or []}
    own = canonicalize_name(config.name)
    pending: Counter[tuple[str, str]] = Counter()
    for raw in config.requirements:
        parsed = parse_dep(raw)
        if not parsed:
            if not wanted:
                report["skipped"].append({
                    "package": "(unparsed)",
                    "reason": "Unsupported requirement",
                })
            continue
        name, spec = parsed
        key = canonicalize_name(name)
        if key == own or (wanted and key not in wanted):
            continue
        if key in config.sources:
            report["skipped"].append({"package": name, "reason": "Explicit uv source"})
            continue
        if not parse_bounds(spec):
            report["skipped"].append({
                "package": name,
                "constraint": spec,
                "reason": "Unsupported or unversioned constraint",
            })
            continue
        pending[key, spec] += 1
    return pending


def plan_updates(
    config: Config, content: str, packages: list[str] | None
) -> tuple[str, ReportDict]:
    """Compute the proposed file and report without writing the input."""
    report: ReportDict = {"updated": [], "failed": [], "skipped": []}
    policy = config.policy
    pending = _pending(config, packages, report)
    names = sorted({key for key, _ in pending})

    def latest_for(name: str) -> PackageLookupResult:
        return releases.get_latest_version(name, policy.resolve(name)[0])

    results = asyncio.run(releases.lookups(names, latest_for)) if names else {}
    changes = {}
    for name, spec in pending:
        result = results[name]
        if not (latest := result.get("version")):
            report["failed"].append({
                "package": name,
                "constraint": spec,
                "reason": result["reason"],
            })
            continue
        new, reason = _candidate(spec, latest, policy.resolve(name)[1])
        if not new:
            report["skipped"].append({
                "package": name,
                "constraint": spec,
                "reason": reason,
            })
            continue
        changes[name, spec] = new
        report["updated"].append({
            "package": name,
            "old_constraint": spec,
            "new_constraint": new,
            "latest_version": latest,
        })
    return _rewrite_direct(config, content, changes, pending), report
