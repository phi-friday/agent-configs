"""Control and lower-bound lock evidence."""

import tomllib
lazy from pathlib import Path

import pytest
from deps import probe as lock_probe


def test_static_version_for_probe_only_touches_project_table() -> None:
    """probe 사본은 [project] 의 동적 version 만 고정값으로 바꿉니다."""
    content = """\
[project]
name = "x"
dynamic = ["version", "readme"]

[tool.other]
dynamic = ["version"]
"""

    parsed = tomllib.loads(lock_probe.static_version_for_probe(content))

    assert parsed["project"]["version"] == "0.0.0"
    assert parsed["project"]["dynamic"] == ["readme"]
    assert parsed["tool"]["other"]["dynamic"] == ["version"]
    single = tomllib.loads(
        lock_probe.static_version_for_probe('[project]\ndynamic = ["version"]\n')
    )
    assert single["project"] == {"version": "0.0.0"}


_PRESENT_LOCK: dict[str, list[dict[str, str]]] = {"package": [{"name": "tornado"}]}
_UNSAT = "error: No solution found when resolving dependencies"


@pytest.mark.parametrize(
    ("control", "probe", "expected"),
    [
        pytest.param((False, "error: boom", {}), None, "unknown", id="control-fails"),
        pytest.param(
            (True, "", {"package": [{"name": "other"}]}), None, "unused", id="unused"
        ),
        pytest.param(
            (True, "", _PRESENT_LOCK),
            (False, f"{_UNSAT}\n  Because your project depends on tornado<6.5.10", {}),
            "redundant",
            id="unsat",
        ),
        pytest.param(
            (True, "", _PRESENT_LOCK),
            (
                False,
                (
                    f"{_UNSAT}\n  Because tornado was not found in the cache\n"
                    "  hint: Packages were unavailable because the network was disabled"
                ),
                {},
            ),
            "unknown",
            id="offline-unsat",
        ),
        pytest.param(
            (True, "", _PRESENT_LOCK),
            (False, f"{_UNSAT}\n  Because other<1.0 conflicts", {}),
            "unknown",
            id="unsat-elsewhere",
        ),
        pytest.param(
            (True, "", _PRESENT_LOCK),
            (False, "error: Failed to build", {}),
            "unknown",
            id="other-failure",
        ),
        pytest.param(
            (True, "", _PRESENT_LOCK), (True, "", _PRESENT_LOCK), "needed", id="needed"
        ),
    ],
)
def test_uv_lock_probe_classification(
    monkeypatch: pytest.MonkeyPatch,
    control: tuple[bool, str, dict[str, list[dict[str, str]]]],
    probe: tuple[bool, str, dict[str, list[dict[str, str]]]] | None,
    expected: str,
) -> None:
    """대조 lock 과 probe lock 결과 조합을 제거·유지·검토 판정으로 바꿉니다."""
    results = {"CONTROL": control, "PROBE": probe}

    def fake_lock(
        uv: str, lock_dir: Path | None, content: str
    ) -> tuple[bool, str, dict[str, list[dict[str, str]]]]:
        del uv, lock_dir
        result = results[content]
        assert result is not None, "probe must not run after the control decides"
        return result

    monkeypatch.setattr(lock_probe.shutil, "which", lambda _name: "/usr/bin/uv")
    monkeypatch.setattr(lock_probe, "uv_lock_in_copy", fake_lock)

    outcome = lock_probe.uv_lock_removal_probe(
        None, "CONTROL", "PROBE", "tornado", "6.5.10"
    )

    assert outcome["status"] == expected


def test_uv_lock_probe_without_uv_is_unknown(monkeypatch: pytest.MonkeyPatch) -> None:
    """uv 실행 파일이 없으면 아무것도 판정하지 않습니다."""
    monkeypatch.setattr(lock_probe.shutil, "which", lambda _name: None)

    outcome = lock_probe.uv_lock_removal_probe(
        None, "CONTROL", "PROBE", "tornado", "6.5.10"
    )

    assert outcome["status"] == "unknown"
