"""Project declarations, version constraints and the shared JSON contract."""

import re
import tomllib
from dataclasses import dataclass
from functools import lru_cache
from typing import NamedTuple, NotRequired, Self, TypedDict

from packaging.utils import canonicalize_name
from packaging.version import InvalidVersion, Version

from .releases import CutoffPolicy, load_cutoff_policy


class Entry(TypedDict):
    """Common fields of a dependency or policy decision in the JSON report."""

    package: str
    constraint: NotRequired[str]
    old_constraint: NotRequired[str]
    new_constraint: NotRequired[str]
    latest_version: NotRequired[str]
    reason: NotRequired[str]
    fixed_in: NotRequired[str]
    cve_ids: NotRequired[list[str]]


type ConstraintChanges = dict[str, list[Entry]]


class ReportDict(TypedDict):
    updated: list[Entry]
    failed: list[Entry]
    skipped: list[Entry]
    applied: NotRequired[bool]
    constraint_changes: NotRequired[ConstraintChanges]


@dataclass(frozen=True, slots=True)
class Config:
    name: str
    requirements: list[str]
    sources: set[str]
    constraints: list[str]
    policy: CutoffPolicy

    @classmethod
    def parse(cls, content: str) -> Self:
        """Collect only the tables owned by this updater."""
        data = tomllib.loads(content)
        project = data.get("project", {})
        tool = data.get("tool", {})
        if not isinstance(project, dict) or not isinstance(tool, dict):
            raise TypeError("Expected project and tool tables")
        uv = tool.get("uv", {})
        optional = project.get("optional-dependencies", {})
        grouped = data.get("dependency-groups", {})
        if not all(isinstance(t, dict) for t in (uv, optional, grouped)):
            raise TypeError(
                "Expected optional-dependencies, dependency-groups and uv tables"
            )
        name = project.get("name", "")
        sources = uv.get("sources", {})
        if not isinstance(sources, dict) or not isinstance(name, str):
            raise TypeError("Expected a project name string and tool.uv.sources table")
        groups = [
            project.get("dependencies", []),
            *optional.values(),
            *grouped.values(),
            uv.get("dev-dependencies", []),
        ]
        constraints = uv.get("constraint-dependencies", [])
        if not all(isinstance(g, list) for g in [*groups, constraints]):
            raise TypeError("Expected dependency and constraint arrays")
        if not all(isinstance(value, str) for value in constraints):
            raise TypeError("Expected strings in the constraint-dependencies array")
        return cls(
            name,
            [dep for group in groups for dep in group if isinstance(dep, str)],
            {canonicalize_name(k) for k in sources},
            constraints,
            load_cutoff_policy(uv),
        )


_VERSION_BOUNDS_RE = re.compile(r"(>=|==)\s*([^\s,]+)(?:\s*,\s*<\s*([^\s,]+))?")


class Bounds(NamedTuple):
    operator: str
    lower: str
    upper: str | None


@lru_cache
def parse_bounds(spec: str) -> Bounds | None:
    """Return supported bounds only when all versions parse."""
    match = _VERSION_BOUNDS_RE.fullmatch(spec)
    if not match or (match[1] == "==" and match[3]):
        return None
    try:
        Version(match[2])
        if match[3]:
            Version(match[3])
    except InvalidVersion:
        return None
    return Bounds(match[1], match[2], match[3])


_DEP_RE = re.compile(
    r"^"
    r"(?P<name>[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?)"
    r"(?P<extras>\[[^\]]*\])?"
    r"\s*"
    r"(?P<constraint>[><=!~][^;@]*)?"
    r"(?:\s*;.*)?"  # environment markers
    r"$"
)


def parse_dep(dep: str) -> tuple[str, str] | None:
    """Extract the name and raw specifier; keep extras and markers in place."""
    m = _DEP_RE.match(dep.strip())
    if not m:
        return None
    return m["name"], (m["constraint"] or "").strip()
