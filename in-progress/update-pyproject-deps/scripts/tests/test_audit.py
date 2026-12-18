"""Security constraint changes through the same entry point as the CLI."""

import asyncio
import json
import tomllib
from threading import Barrier
lazy from collections.abc import Callable
lazy from pathlib import Path

import pytest
from deps import releases
from deps.audit import plan_audit
from deps.project import Config
from update_deps import run_update
lazy from deps.probe import ProbeOutcome, ProbeStatus

_AUDIT_PYPROJECT = """\
[project]
name = "sample"
version = "0.1.0"
dependencies = ["pillow>=12.1.1"]

[tool.uv]
constraint-dependencies = [
    # [2026-01-01] CVE-2026-0001 — fixed in 6.5.8
    # Remove when upstream requires >=6.5.8. Check: uv tree --package tornado
    "tornado>=6.5.10",
    # [2026-01-02] CVE-2026-0002 — fixed in 7.36.2
    "protobuf>=7.36.2,<8.0",
    # [2026-01-03] CVE-2026-0003 — fixed in 2.5.1
    "banks>=2.5.1",
    "pinned==1.0.0",
]
"""


def _audit_json(*vulnerabilities: tuple[str, str]) -> str:
    """(패키지, 수정 버전) 목록으로 `uv audit --output-format json` 형태를 만듭니다."""
    entries = [
        {
            "dependency": {"name": name, "version": "0"},
            "id": f"GHSA-{name}",
            "aliases": [f"CVE-2026-{index:04d}"],
            "fix_versions": [fixed_in],
        }
        for index, (name, fixed_in) in enumerate(vulnerabilities, start=1)
    ]
    return json.dumps({"vulnerabilities": entries})


class _RecordingProbe:
    """패키지별로 정해 둔 판정을 돌려주고 호출 내용을 기록하는 가짜 probe 입니다."""

    def __init__(self, outcomes: dict[str, ProbeStatus]) -> None:
        self.outcomes = outcomes
        self.calls: dict[str, str] = {}
        self.controls: dict[str, str] = {}
        self.lock_dirs: dict[str, Path | None] = {}

    def __call__(
        self,
        lock_dir: Path | None,
        control_content: str,
        probe_content: str,
        package: str,
        lower: str,
    ) -> ProbeOutcome:
        del lower
        self.calls[package] = probe_content
        self.controls[package] = control_content
        self.lock_dirs[package] = lock_dir
        status = self.outcomes.get(package, "needed")
        return {"status": status, "reason": f"fake {status}"}


def test_audit_absence_alone_never_removes_constraints(
    write_project: Callable[[str], Path],
) -> None:
    """audit 에 없는 constraint 는 probe 판정에 따라 제거·유지·검토로 나뉩니다."""
    path = write_project(_AUDIT_PYPROJECT)
    probe = _RecordingProbe({"tornado": "redundant", "protobuf": "unknown"})

    report = run_update(path, apply=True, audit_json=_audit_json(), removal_probe=probe)

    changes = report["constraint_changes"]
    assert [c["package"] for c in changes["removed"]] == ["tornado"]
    assert [c["package"] for c in changes["kept"]] == ["banks"]
    assert [c["package"] for c in changes["review"]] == ["protobuf"]
    assert set(probe.calls) == {"tornado", "protobuf", "banks"}
    assert '"tornado<6.5.10",' in probe.calls["tornado"]
    assert '"tornado>=6.5.10"' not in probe.calls["tornado"]
    assert "tornado" not in probe.controls["tornado"]
    assert '"protobuf<7.36.2",' in probe.calls["protobuf"]
    assert probe.lock_dirs["tornado"] == path.parent

    content = path.read_text(encoding="utf-8")
    assert "tornado" not in content
    assert '"banks>=2.5.1",' in content
    assert "CVE-2026-0003" in content
    assert '"protobuf>=7.36.2,<8.0",' in content
    assert '"pinned==1.0.0",' in content


def test_audit_raises_floors_without_downgrade_or_duplicates(
    write_project: Callable[[str], Path],
) -> None:
    """하한은 올리기만 하고 범위 상한은 보존하며, 고정 핀은 검토로 넘깁니다."""
    path = write_project(_AUDIT_PYPROJECT)
    probe = _RecordingProbe({})

    report = run_update(
        path,
        apply=True,
        audit_json=_audit_json(
            ("protobuf", "7.40.0"),
            ("tornado", "6.5.8"),
            ("banks", "3.0"),
            ("pinned", "1.2.0"),
        ),
        removal_probe=probe,
    )

    changes = report["constraint_changes"]
    updated = {c["package"]: c["new_constraint"] for c in changes["updated"]}
    assert updated == {"protobuf": ">=7.40.0,<8.0", "banks": ">=3.0"}
    assert [c["package"] for c in changes["review"]] == ["pinned"]
    assert changes["added"] == []
    assert probe.calls == {}

    content = path.read_text(encoding="utf-8")
    assert content.count("protobuf>=") == 1
    assert '"tornado>=6.5.10",' in content
    assert '"pinned==1.0.0",' in content


def test_audit_fix_beyond_upper_bound_needs_review(
    write_project: Callable[[str], Path],
) -> None:
    """수정 버전이 기존 상한 이상이면 바꾸지 않고 검토 대상으로 보고합니다."""
    path = write_project(_AUDIT_PYPROJECT)

    report = run_update(
        path,
        apply=True,
        audit_json=_audit_json(("protobuf", "8.1.0")),
        removal_probe=_RecordingProbe({}),
    )

    review = report["constraint_changes"]["review"]
    assert [c["package"] for c in review] == ["protobuf"]
    assert '"protobuf>=7.36.2,<8.0",' in path.read_text(encoding="utf-8")


def test_audit_keeps_constraint_when_fix_is_beyond_cutoff(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """컷오프로 건너뛴 audit 항목의 constraint 는 지우지도 probe 하지도 않습니다."""
    path = write_project(
        _AUDIT_PYPROJECT.replace(
            "[tool.uv]\n", '[tool.uv]\nexclude-newer = "2026-01-01T00:00:00Z"\n'
        )
    )

    def fake_fetch(
        name: str,
    ) -> tuple[str, dict[str, list[dict[str, str]]] | None, str | None]:
        return (
            name,
            {"6.6.0": [{"upload_time_iso_8601": "2026-02-01T00:00:00Z"}]},
            None,
        )

    monkeypatch.setattr(releases, "fetch_release_data", fake_fetch)
    probe = _RecordingProbe({})

    report = run_update(
        path,
        apply=True,
        audit_json=_audit_json(("tornado", "6.6.0")),
        removal_probe=probe,
    )

    assert [s["package"] for s in report["skipped"]] == ["tornado"]
    assert report["skipped"][0]["reason"] == (
        "Fixed version is newer than the global exclude-newer cutoff"
    )
    assert "tornado" not in probe.calls
    assert report["constraint_changes"]["removed"] == []
    assert '"tornado>=6.5.10",' in path.read_text(encoding="utf-8")


def test_audit_exempt_package_ignores_global_cutoff(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """exclude-newer 예외 패키지는 컷오프 검사 없이 보안 수정 버전을 반영합니다."""
    path = write_project(
        _AUDIT_PYPROJECT.replace(
            "[tool.uv]\n", '[tool.uv]\nexclude-newer = "2026-01-01T00:00:00Z"\n'
        )
        + "\n[tool.uv.exclude-newer-package]\ntornado = false\n"
    )
    fetched: list[str] = []

    def fake_fetch(
        name: str,
    ) -> tuple[str, dict[str, list[dict[str, str]]] | None, str | None]:
        fetched.append(name)
        return name, {}, None

    monkeypatch.setattr(releases, "fetch_release_data", fake_fetch)

    report = run_update(
        path,
        apply=True,
        audit_json=_audit_json(("tornado", "6.6.0")),
        removal_probe=_RecordingProbe({}),
    )

    assert fetched == []
    assert report["skipped"] == []
    updated = report["constraint_changes"]["updated"]
    assert [(c["package"], c["new_constraint"]) for c in updated] == [
        ("tornado", ">=6.6.0")
    ]


@pytest.mark.parametrize(
    ("existing", "fixed_in", "expected"),
    [("4.8.1.70", "4.8.1.78", ">=4.8.1.78"), ("1.2.3", "1.2.3.post1", ">=1.2.3.post1")],
)
def test_audit_raises_floor_beyond_three_segments(
    write_project: Callable[[str], Path], existing: str, fixed_in: str, expected: str
) -> None:
    """네 번째 자리나 post 릴리스로만 다른 수정 버전도 하한으로 반영합니다."""
    path = write_project(
        f'[project]\nname = "x"\nversion = "0"\n\n'
        f'[tool.uv]\nconstraint-dependencies = [\n    "lib>={existing}",\n]\n'
    )

    report = run_update(
        path,
        apply=True,
        audit_json=_audit_json(("lib", fixed_in)),
        removal_probe=_RecordingProbe({}),
    )

    updated = report["constraint_changes"]["updated"]
    assert [c["new_constraint"] for c in updated] == [expected]


def test_redundant_range_floor_keeps_cap_for_review(
    write_project: Callable[[str], Path],
) -> None:
    """범위 항목은 하한이 중복이어도 상한 cap 이 남으므로 검토로 넘깁니다."""
    path = write_project(_AUDIT_PYPROJECT)

    report = run_update(
        path,
        apply=True,
        audit_json=_audit_json(),
        removal_probe=_RecordingProbe({"protobuf": "redundant"}),
    )

    review = report["constraint_changes"]["review"]
    assert [c["package"] for c in review] == ["protobuf"]
    assert "<8.0" in review[0]["reason"]
    assert '"protobuf>=7.36.2,<8.0",' in path.read_text(encoding="utf-8")


def test_unused_range_entry_is_removed(write_project: Callable[[str], Path]) -> None:
    """의존성 트리에서 빠진 패키지의 범위 항목은 통째로 제거합니다."""
    path = write_project(_AUDIT_PYPROJECT)

    report = run_update(
        path,
        apply=True,
        audit_json=_audit_json(),
        removal_probe=_RecordingProbe({"protobuf": "unused"}),
    )

    removed = report["constraint_changes"]["removed"]
    assert [c["package"] for c in removed] == ["protobuf"]
    content = path.read_text(encoding="utf-8")
    assert "protobuf" not in content
    assert "CVE-2026-0002" not in content


def test_later_probes_see_earlier_removals(
    write_project: Callable[[str], Path],
) -> None:
    """앞에서 제거하기로 한 항목은 뒤 probe 의 대조·probe 내용에서도 빠져 있습니다."""
    path = write_project(_AUDIT_PYPROJECT)
    probe = _RecordingProbe({"tornado": "redundant"})

    run_update(path, apply=True, audit_json=_audit_json(), removal_probe=probe)

    for package in ("protobuf", "banks"):
        assert "tornado" not in probe.calls[package]
        assert "tornado" not in probe.controls[package]
        assert '"pinned==1.0.0",' in probe.controls[package]


def test_audit_keeps_constraint_when_pypi_lookup_fails(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """수정 버전 조회에 실패한 audit 항목의 constraint 는 그대로 둡니다."""
    path = write_project(
        _AUDIT_PYPROJECT.replace(
            "[tool.uv]\n", '[tool.uv]\nexclude-newer = "2026-01-01T00:00:00Z"\n'
        )
    )

    def fake_fetch(
        name: str,
    ) -> tuple[str, dict[str, list[dict[str, str]]] | None, str | None]:
        return name, None, "Could not fetch from PyPI while validating audit fixes"

    monkeypatch.setattr(releases, "fetch_release_data", fake_fetch)
    probe = _RecordingProbe({})

    report = run_update(
        path,
        apply=True,
        audit_json=_audit_json(("tornado", "6.6.0")),
        removal_probe=probe,
    )

    assert [f["package"] for f in report["failed"]] == ["tornado"]
    assert "tornado" not in probe.calls
    assert '"tornado>=6.5.10",' in path.read_text(encoding="utf-8")


def test_probe_ignores_neighbor_lock_for_non_pyproject_file(
    write_project: Callable[[str], Path],
) -> None:
    """대상 파일이 pyproject.toml 이 아니면 옆 디렉터리의 lock/설정을 쓰지 않습니다."""
    original = write_project(_AUDIT_PYPROJECT)
    path = original.rename(original.with_name("eval4_sample.toml"))
    probe = _RecordingProbe({})

    run_update(path, apply=True, audit_json=_audit_json(), removal_probe=probe)

    assert set(probe.lock_dirs.values()) == {None}


def test_audit_preview_and_apply_only_touch_uv(
    write_project: Callable[[str], Path],
) -> None:
    original = '[tool.unrelated]\nconstraint-dependencies = [\n    "demo>=1",\n]\n'
    path = write_project(original)
    audit = _audit_json(("demo", "2"))
    preview = run_update(path, audit_json=audit)
    assert not preview["applied"]
    assert path.read_text(encoding="utf-8") == original
    assert preview["constraint_changes"]["added"][0]["package"] == "demo"
    result = run_update(path, audit_json=audit, apply=True)
    assert result["applied"]
    config = tomllib.loads(path.read_text(encoding="utf-8"))
    assert config["tool"]["unrelated"]["constraint-dependencies"] == ["demo>=1"]
    assert config["tool"]["uv"]["constraint-dependencies"] == ["demo>=2"]


@pytest.mark.parametrize(
    "payload",
    [
        "{}",
        '{"vulnerabilities":[{}]}',
        '{"vulnerabilities":[{"dependency":{"name":"demo"},"fix_versions":["bad"]}]}',
    ],
)
def test_invalid_audit_never_triggers_cleanup(
    write_project: Callable[[str], Path], payload: str
) -> None:
    path = write_project(_AUDIT_PYPROJECT)
    probe = _RecordingProbe({"banks": "unused"})
    with pytest.raises((TypeError, ValueError), match=r"audit|version"):
        run_update(path, audit_json=payload, apply=True, removal_probe=probe)
    assert path.read_text(encoding="utf-8") == _AUDIT_PYPROJECT
    assert not probe.calls


def test_audit_excludes_explicit_sources(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    path = write_project(
        '[tool.uv]\nexclude-newer="3 days"\n[tool.uv.sources]\ncorp={index="private"}\n'
    )

    def reject(name: str) -> None:
        pytest.fail(f"unexpected public lookup: {name}")

    monkeypatch.setattr(releases, "fetch_release_data", reject)
    result = run_update(path, apply=True, audit_json=_audit_json(("corp", "2")))
    assert result["skipped"][0]["package"] == "corp"
    assert not result["applied"]


def test_audit_leaves_manual_and_conditional_policy_alone(
    write_project: Callable[[str], Path],
) -> None:
    original = """\
[tool.uv]
constraint-dependencies = [
    "policy>=1",
    "demo>=1; python_version < '3.14'",
]
"""
    path = write_project(original)
    probe = _RecordingProbe({"policy": "unused"})
    report = run_update(
        path, apply=True, audit_json=_audit_json(("demo", "2")), removal_probe=probe
    )
    assert path.read_text(encoding="utf-8") == original
    assert report["constraint_changes"]["review"][0]["package"] == "demo"
    assert not probe.calls


def test_advisory_alias_cannot_add_toml_entries(
    write_project: Callable[[str], Path],
) -> None:
    path = write_project("[tool.uv]\n")
    audit = json.loads(_audit_json(("demo", "2")))
    audit["vulnerabilities"][0]["aliases"] = ['CVE-123\n    "extra>=1", #']
    run_update(path, audit_json=json.dumps(audit), apply=True)
    uv = tomllib.loads(path.read_text(encoding="utf-8"))["tool"]["uv"]
    assert uv["constraint-dependencies"] == ["demo>=2"]


def test_audit_overlaps_independent_fetch_and_lock(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Fetch and lock must each start before the other returns."""
    path = write_project(
        _AUDIT_PYPROJECT.replace(
            "[tool.uv]\n", '[tool.uv]\nexclude-newer = "2026-01-01"\n'
        )
    )
    started = Barrier(2, timeout=3)

    def fetch(name: str) -> tuple[str, dict[str, list[dict[str, str]]], None]:
        started.wait()
        return name, {"6.6.0": [{"upload_time": "2025-01-01"}]}, None

    def probe(
        lock_dir: Path | None, control: str, trial: str, name: str, lower: str
    ) -> ProbeOutcome:
        del lock_dir, control, trial, lower
        if name == "protobuf":
            started.wait()
        return {"status": "needed", "reason": "still resolves"}

    monkeypatch.setattr(releases, "fetch_release_data", fetch)
    report = run_update(
        path, audit_json=_audit_json(("tornado", "6.6.0")), removal_probe=probe
    )
    changes = report["constraint_changes"]
    assert [row["package"] for row in changes["kept"]] == ["protobuf", "banks"]
    assert [row["new_constraint"] for row in changes["updated"]] == [">=6.6.0"]
    assert not report["applied"]


@pytest.mark.parametrize("header", ["", "[tool.uv] # settings\n"])
def test_policy_added_outside_multiline_description(
    write_project: Callable[[str], Path], header: str
) -> None:
    path = write_project(
        '[project]\nname="sample"\ndescription="""example:\n[tool.uv]\ntext"""\n'
        + header
    )
    run_update(path, audit_json=_audit_json(("demo", "2")), apply=True)
    config = tomllib.loads(path.read_text())
    assert config["project"]["description"] == "example:\n[tool.uv]\ntext"
    assert config["tool"]["uv"]["constraint-dependencies"] == ["demo>=2"]


@pytest.mark.parametrize(
    "array",
    [
        '["keep>=1"]',
        '["first==1", "keep>=1"]',
        '[\n    "keep>=1" # existing\n]',
        "[\n    'keep>=1' # existing\n]",
    ],
)
def test_preview_produces_valid_array_without_trailing_comma(
    tmp_path: Path, array: str
) -> None:
    original = f"[tool.uv]\nconstraint-dependencies = {array}\n"
    path = tmp_path / "pyproject.toml"
    path.write_text(original, encoding="utf-8")
    proposed, report = asyncio.run(
        plan_audit(
            path,
            original,
            Config.parse(original),
            _audit_json(("demo", "2")),
            _RecordingProbe({}),
        )
    )
    before = tomllib.loads(original)["tool"]["uv"]["constraint-dependencies"]
    assert tomllib.loads(proposed)["tool"]["uv"]["constraint-dependencies"] == [
        *before,
        "demo>=2",
    ]
    assert report["constraint_changes"]["added"][0]["package"] == "demo"
    if "# existing" in original:
        assert "# existing" in proposed
    assert path.read_text(encoding="utf-8") == original


@pytest.mark.parametrize(
    "malformed",
    [
        {"fix_versions": False},
        {"fix_versions": [None]},
        {"fix_versions": ["2", ""]},
        {"fix_versions": ["2"], "aliases": [123]},
        {"fix_versions": ["2"], "aliases": {}},
    ],
)
def test_malformed_advisory_stops_before_probe_or_write(
    write_project: Callable[[str], Path],
    malformed: dict[str, bool | list[str | int | None] | dict[str, str]],
) -> None:
    path = write_project(_AUDIT_PYPROJECT)
    probe = _RecordingProbe({"banks": "unused"})
    payload = json.dumps({
        "vulnerabilities": [{"dependency": {"name": "demo"}, **malformed}]
    })
    with pytest.raises((TypeError, ValueError), match=r"fix|alias"):
        run_update(path, audit_json=payload, apply=True, removal_probe=probe)
    assert not probe.calls
    assert path.read_text(encoding="utf-8") == _AUDIT_PYPROJECT
