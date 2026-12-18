"""Public release lookups, version windows and bounded worker scheduling."""

import asyncio
import gzip
import json
import re
import zlib
from collections import deque
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Literal
from urllib.error import HTTPError
from urllib.request import Request, urlopen
lazy from collections.abc import Callable

from packaging.utils import canonicalize_name
from packaging.version import InvalidVersion, Version

_WORKERS = 10
_PYPI_TIMEOUT_SECONDS: float = 30.0

_HUMAN_DURATION_RE = re.compile(
    r"^\s*(\d+)\s*(weeks?|days?|hours?|minutes?|seconds?)\s*$", re.IGNORECASE
)
_ISO_DURATION_RE = re.compile(
    r"^P(?:(?P<weeks>\d+)W)?(?:(?P<days>\d+)D)?"
    r"(?:T(?:(?P<hours>\d+)H)?(?:(?P<minutes>\d+)M)?(?:(?P<seconds>\d+)S)?)?$",
    re.IGNORECASE,
)

type Releases = dict[str, list[dict[str, str | bool]]]

type PackageLookupResult = dict[str, str]

CutoffSource = Literal["package", "exempt", "global", "none"]

CUTOFF_NOTES: dict[CutoffSource, str] = {
    "package": "package exclude-newer cutoff",
    "exempt": "exempt from exclude-newer",
    "global": "global exclude-newer cutoff",
}


def _parse_iso_datetime(value: str) -> datetime | None:
    """Parse an RFC3339-ish date/datetime string into a UTC datetime."""
    try:
        parsed = datetime.fromisoformat(value.strip())
    except ValueError:
        return None
    return parsed.astimezone(UTC) if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _parse_duration(value: str) -> timedelta | None:
    """Parse a human or ISO-8601 duration string."""
    match = _HUMAN_DURATION_RE.match(value)
    if match:
        unit = match[2].lower().removesuffix("s") + "s"
        return timedelta(**{unit: int(match[1])})
    if match := _ISO_DURATION_RE.fullmatch(value.strip()):
        return timedelta(**{
            key: int(raw or 0) for key, raw in match.groupdict().items()
        })
    return None


def _parse_exclude_newer(
    raw_value: str | dict[str, str | Literal[False]] | None,
    setting: str = "[tool.uv].exclude-newer",
) -> datetime | None:
    """exclude-newer 계열 설정값을 실제 UTC 컷오프로 해석합니다."""
    if raw_value is None:
        return None
    if not isinstance(raw_value, str):
        msg = f"Unsupported {setting} value type; expected a string"
        raise TypeError(msg)

    value = raw_value.strip()
    if not value:
        msg = f"{setting} must not be empty"
        raise ValueError(msg)
    if absolute_cutoff := _parse_iso_datetime(value):
        return absolute_cutoff
    if duration := _parse_duration(value):
        return datetime.now(UTC) - duration
    msg = (
        f"Unsupported {setting} format. "
        "Use an RFC3339 date/timestamp or a duration like '3 days'."
    )
    raise ValueError(msg)


@dataclass(frozen=True, slots=True)
class CutoffPolicy:
    """전역 exclude-newer 컷오프와 패키지별 예외를 함께 담는 정책입니다."""

    global_cutoff: datetime | None
    package_cutoffs: dict[str, datetime | None] = field(default_factory=dict)

    def resolve(self, package_name: str) -> tuple[datetime | None, CutoffSource]:
        """Return the effective cutoff and its origin."""
        normalized = canonicalize_name(package_name)
        if normalized in self.package_cutoffs:
            cutoff = self.package_cutoffs[normalized]
            return cutoff, "package" if cutoff is not None else "exempt"
        if self.global_cutoff is not None:
            return self.global_cutoff, "global"
        return None, "none"


def load_cutoff_policy(
    uv: dict[str, str | dict[str, str | Literal[False]]],
) -> CutoffPolicy:
    """Read global and per-package cutoffs from tool.uv."""
    packages = uv.get("exclude-newer-package", {})
    if not isinstance(packages, dict):
        raise TypeError("Expected a tool.uv.exclude-newer-package table")
    overrides: dict[str, datetime | None] = {
        canonicalize_name(k): None
        if v is False
        else _parse_exclude_newer(v, f"[tool.uv.exclude-newer-package].{k}")
        for k, v in packages.items()
    }
    return CutoffPolicy(_parse_exclude_newer(uv.get("exclude-newer")), overrides)


def already_latest_reason(latest: str, cutoff_source: CutoffSource) -> str:
    """이미 최신 후보 버전일 때 적용된 컷오프를 함께 적은 사유를 만듭니다."""
    limited = cutoff_source in {"package", "global"}
    label = "latest eligible version" if limited else "latest version"
    note = CUTOFF_NOTES.get(cutoff_source)
    detail = f"{latest}, {note}" if note else latest
    return f"Already at {label} ({detail})"


def cutoff_blocked_reason(latest: str, cutoff_source: CutoffSource) -> str:
    """컷오프 때문에 constraint 를 만족하는 안정판이 없을 때의 사유를 만듭니다."""
    return (
        f"No stable release at or before the {CUTOFF_NOTES[cutoff_source]} "
        f"satisfies the constraint (latest eligible: {latest}); exempt the package "
        "in [tool.uv.exclude-newer-package] or lower the constraint"
    )


def _artifact_upload_time(file_data: dict[str, str | bool]) -> datetime | None:
    """Return the artifact upload time as a UTC datetime."""
    for key in ("upload_time_iso_8601", "upload_time", "upload-time"):
        raw_value = file_data.get(key)
        if isinstance(raw_value, str) and (parsed := _parse_iso_datetime(raw_value)):
            return parsed
    return None


def eligible(
    files: list[dict[str, str | bool]] | None, cutoff: datetime | None
) -> bool:
    """Require a non-yanked artifact within the effective release window."""
    if not isinstance(files, list):
        return False
    for file in files:
        if not isinstance(file, dict) or file.get("yanked"):
            continue
        if cutoff is None or ((at := _artifact_upload_time(file)) and at <= cutoff):
            return True
    return False


def fetch_release_data(package_name: str) -> tuple[str, Releases, str | None]:
    """Read public release metadata without loading the project's environment."""
    name = canonicalize_name(package_name, validate=True)
    request = Request(
        f"https://pypi.org/pypi/{name}/json",
        headers={"User-Agent": "update-pyproject-deps/1.0", "Accept-Encoding": "gzip"},
    )
    try:
        with urlopen(request, timeout=_PYPI_TIMEOUT_SECONDS) as response:  # noqa: S310 -- fixed HTTPS PyPI endpoint
            body = response.read()
            if response.headers.get("Content-Encoding", "").lower() == "gzip":
                body = gzip.decompress(body)
            data = json.loads(body)
    except HTTPError as exc:
        return name, {}, f"PyPI HTTP {exc.code}"
    except ValueError, EOFError, gzip.BadGzipFile, zlib.error:
        return name, {}, "Invalid response from PyPI"
    except OSError:
        return name, {}, "Could not fetch from PyPI (network error)"
    if not isinstance(data, dict) or not isinstance(data.get("releases"), dict):
        return name, {}, "Missing releases in PyPI response"
    return name, data["releases"], None


def get_latest_version(
    package_name: str, cutoff: datetime | None
) -> PackageLookupResult:
    """Select the newest stable version with an eligible artifact."""
    _, releases, error = fetch_release_data(package_name)
    if error:
        return {"reason": error}
    versions = []
    for raw, files in releases.items():
        try:
            version = Version(raw)
        except InvalidVersion:
            continue
        if not version.is_prerelease and eligible(files, cutoff):
            versions.append(version)
    if not versions:
        return {"reason": "No eligible stable release on PyPI"}
    return {"version": str(max(versions))}


async def lookups[T](names: list[str], lookup: Callable[[str], T]) -> dict[str, T]:
    """Use a fixed number of workers, not a task and a future per package."""
    pending = deque(names)

    def worker() -> dict[str, T]:
        results: dict[str, T] = {}
        while True:
            try:
                name = pending.popleft()
            except IndexError:
                return results
            results[name] = lookup(name)

    workers = min(_WORKERS, len(names))
    batches = await asyncio.gather(*(asyncio.to_thread(worker) for _ in range(workers)))
    return {k: v for batch in batches for k, v in batch.items()}
