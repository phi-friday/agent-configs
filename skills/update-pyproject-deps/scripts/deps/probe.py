"""Resolve isolated control and lower-bound probes for managed constraints."""

import json
import re
import shutil
import subprocess
import tomllib
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Literal, TypedDict

from packaging.utils import canonicalize_name

# uv 가 해석 불가(unsat)를 보고할 때 출력하는 문구입니다.
_UV_UNSAT_MARKER = "No solution found when resolving dependencies"
# 버전이 없어서가 아니라 패키지를 구하지 못해서 해석이 실패했음을 뜻하는 문구입니다.
# offline 이거나 cache·registry 에 없을 때도 uv 는 해석 불가로 보고합니다.
_UV_UNAVAILABLE_MARKERS: tuple[str, ...] = (
    "not found in the cache",
    "not found in the package registry",
    "network was disabled",
    "failed to fetch",
    "failed to download",
)
# probe 사본에서 동적 version 을 대신할 고정값입니다. 해석 결과에는 영향이 없습니다.
_PROBE_STATIC_VERSION = "0.0.0"

type ProbeStatus = Literal["redundant", "unused", "needed", "unknown"]


class ProbeOutcome(TypedDict):
    """constraint 제거 가능 여부를 확인한 probe 의 판정입니다."""

    status: ProbeStatus
    reason: str


type RemovalProbe = Callable[[Path | None, str, str, str, str], ProbeOutcome]

_PROJECT_HEADER_RE = re.compile(r"(?m)^\[project\]\s*$")
_TABLE_HEADER_RE = re.compile(r"(?m)^\[")
_DYNAMIC_RE = re.compile(r"(?m)^dynamic\s*=\s*\[(?P<items>[^\]]*)\][^\n]*$")


def static_version_for_probe(content: str) -> str:
    """probe 사본에서 `[project]` 의 동적 version 을 고정값으로 바꿉니다."""
    header = _PROJECT_HEADER_RE.search(content)
    if header is None:
        return content
    next_table = _TABLE_HEADER_RE.search(content, header.end())
    end = next_table.start() if next_table else len(content)
    dynamic = _DYNAMIC_RE.search(content, header.end(), end)
    if dynamic is None:
        return content
    items = tomllib.loads(f"items = [{dynamic.group('items')}]")["items"]
    if "version" not in items:
        return content
    replacement = f'version = "{_PROBE_STATIC_VERSION}"'
    if remaining := [item for item in items if item != "version"]:
        replacement += f"\ndynamic = {json.dumps(remaining)}"
    return content[: dynamic.start()] + replacement + content[dynamic.end() :]


def _first_error_line(output: str) -> str:
    """uv 출력에서 원인을 가장 잘 요약하는 한 줄을 고릅니다."""
    lines = [line.strip() for line in output.splitlines() if line.strip()]
    for line in lines:
        if line.startswith("error:"):
            return line
    return lines[-1] if lines else "uv lock failed without output"


def uv_lock_in_copy(
    uv: str, lock_dir: Path | None, content: str
) -> tuple[bool, str, dict[str, list[dict[str, str]]]]:
    """pyproject 내용을 임시 디렉터리에 복사해 uv lock 을 실행합니다."""
    with TemporaryDirectory(prefix="update-deps-probe-") as tmp:
        tmp_dir = Path(tmp)
        (tmp_dir / "pyproject.toml").write_text(
            static_version_for_probe(content), encoding="utf-8"
        )
        if lock_dir is not None:
            for name in ("uv.lock", "uv.toml"):
                source = lock_dir / name
                if source.exists():
                    (tmp_dir / name).write_bytes(source.read_bytes())
        result = subprocess.run(  # noqa: S603 -- resolved uv executable, fixed arguments
            [uv, "lock", "--directory", str(tmp_dir)],
            check=False,
            capture_output=True,
            timeout=120,
        )
        output = (result.stdout + result.stderr).decode(errors="replace")
        if result.returncode != 0:
            return False, output, {}
        lock = tomllib.loads((tmp_dir / "uv.lock").read_text(encoding="utf-8"))
    return True, output, lock


def uv_lock_removal_probe(
    lock_dir: Path | None,
    control_content: str,
    probe_content: str,
    package: str,
    lower: str,
) -> ProbeOutcome:
    """대조 lock 과 probe lock 을 비교해 constraint 제거 가능 여부를 판정합니다."""
    uv = shutil.which("uv")
    if uv is None:
        return {"status": "unknown", "reason": "uv executable not found"}
    ok, output, lock = uv_lock_in_copy(uv, lock_dir, control_content)
    if not ok:
        return {"status": "unknown", "reason": f"Control: {_first_error_line(output)}"}
    normalized = canonicalize_name(package)
    locked_names = {
        canonicalize_name(locked.get("name", "")) for locked in lock.get("package", [])
    }
    if normalized not in locked_names:
        return {"status": "unused", "reason": f"{package} absent from control lock"}
    ok, output, _ = uv_lock_in_copy(uv, lock_dir, probe_content)
    if ok:
        return {"status": "needed", "reason": f"{package}<{lower} still resolves"}
    lowered = output.lower()
    if (
        _UV_UNSAT_MARKER in output
        and normalized in lowered
        and not any(marker in lowered for marker in _UV_UNAVAILABLE_MARKERS)
    ):
        return {"status": "redundant", "reason": f"{package}<{lower} cannot resolve"}
    return {"status": "unknown", "reason": _first_error_line(output)}
