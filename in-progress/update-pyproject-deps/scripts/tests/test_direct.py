"""Direct update scope, release windows and deterministic concurrency."""

import json
import tomllib
from datetime import UTC, datetime
from threading import Event
lazy from collections.abc import Callable
lazy from pathlib import Path

import pytest
from deps import releases
from update_deps import run_update


def test_update_uses_per_package_cutoff(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """버전 업데이트 모드가 패키지마다 유효 컷오프로 PyPI 를 조회합니다."""
    path = write_project("""\
[project]
name = "sample"
version = "0.1.0"
dependencies = ["pydantic-ai-slim==2.55.0", "ruff==0.17.0", "fastapi>=0.1"]

[tool.uv]
exclude-newer = "2026-10-19T00:00:00Z"

[tool.uv.exclude-newer-package]
pydantic-ai-slim = false
ruff = "2026-10-21T00:00:00Z"
""")
    seen: dict[str, datetime | None] = {}
    latest = {"pydantic-ai-slim": "2.59.0", "ruff": "0.17.0", "fastapi": "0.1"}

    def fake_latest(package_name: str, cutoff: datetime | None) -> dict[str, str]:
        seen[package_name] = cutoff
        return {"version": latest[package_name]}

    monkeypatch.setattr(releases, "get_latest_version", fake_latest)

    report = run_update(path, apply=True)

    assert seen == {
        "pydantic-ai-slim": None,
        "ruff": datetime(2026, 10, 21, tzinfo=UTC),
        "fastapi": datetime(2026, 10, 19, tzinfo=UTC),
    }
    assert [u["new_constraint"] for u in report["updated"]] == ["==2.59.0"]
    reasons = {s["package"]: s["reason"] for s in report["skipped"]}
    assert reasons["ruff"] == (
        "Already at latest eligible version (0.17.0, package exclude-newer cutoff)"
    )
    assert reasons["fastapi"] == (
        "Already at latest eligible version (0.1, global exclude-newer cutoff)"
    )


def test_update_reports_constraints_beyond_the_cutoff(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """컷오프 뒤 버전을 요구하는 constraint 는 최신이 아니라 lock 불가로 알립니다."""
    content = """\
[project]
name = "sample"
version = "0.1.0"
dependencies = [
    "pyrefly==1.5.3",
    "ruff>=0.17.7,<0.18.0",
    "fastapi==0.1",
    "beta==2.0.0b1",
]

[tool.uv]
exclude-newer = "2026-10-19T00:00:00Z"
"""
    path = write_project(content)
    latest = {"pyrefly": "1.5.2", "ruff": "0.17.6", "fastapi": "0.1", "beta": "1.9"}

    def fake_latest(package_name: str, cutoff: datetime | None) -> dict[str, str]:
        del cutoff
        return {"version": latest[package_name]}

    monkeypatch.setattr(releases, "get_latest_version", fake_latest)

    report = run_update(path, apply=True)

    assert report["updated"] == []
    assert path.read_text(encoding="utf-8") == content
    reasons = {s["package"]: s["reason"] for s in report["skipped"]}
    assert reasons["pyrefly"] == (
        "No stable release at or before the global exclude-newer cutoff satisfies "
        "the constraint (latest eligible: 1.5.2); exempt the package in "
        "[tool.uv.exclude-newer-package] or lower the constraint"
    )
    assert reasons["ruff"].startswith(
        "No stable release at or before the global exclude-newer cutoff"
    )
    assert reasons["fastapi"] == (
        "Already at latest eligible version (0.1, global exclude-newer cutoff)"
    )
    assert reasons["beta"] == (
        "Already at latest eligible version (1.9, global exclude-newer cutoff)"
    )


def test_update_rewrites_every_extras_variant_of_one_pin(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    """같은 버전 고정에 extras만 다른 항목은 모두 새 버전으로 바뀝니다."""
    path = write_project("""\
[project]
name = "sample"
version = "0.1.0"
dependencies = [
    "granian[uvloop]==2.8.4; sys_platform != 'win32'",
    "granian[winloop]==2.8.4; sys_platform == 'win32'",
]
""")

    def fake_latest(package_name: str, cutoff: datetime | None) -> dict[str, str]:
        del package_name, cutoff
        return {"version": "2.8.5"}

    monkeypatch.setattr(releases, "get_latest_version", fake_latest)

    report = run_update(path, apply=True)

    config = tomllib.loads(path.read_text(encoding="utf-8"))
    assert config["project"]["dependencies"] == [
        "granian[uvloop]==2.8.5; sys_platform != 'win32'",
        "granian[winloop]==2.8.5; sys_platform == 'win32'",
    ]
    assert [(u["package"], u["new_constraint"]) for u in report["updated"]] == [
        ("granian", "==2.8.5")
    ]


def test_apply_scopes_changes_to_requested_direct_dependencies(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    original = """\
[project]
name = "self"
dependencies = ['demo>=1,<2', 'not-demo>=1,<2', 'self==1'] # demo>=1,<2
[project.optional-dependencies]
dev = ["Demo[ext] >=1,<2; python_version > '3.10'"]
[dependency-groups]
test = [{include-group = "dev"}, "demo==1"]
[tool.uv]
constraint-dependencies = ["demo>=1,<2", "secret==1"]
override-dependencies = ["demo==1"]
[tool.notes]
description = "demo>=1,<2"
"""
    path = write_project(original)

    def lookup(name: str, cutoff: datetime | None) -> dict[str, str]:
        assert name == "demo"
        assert cutoff is None
        return {"version": "2.3.1"}

    monkeypatch.setattr(releases, "get_latest_version", lookup)
    report = run_update(path, packages=["DEMO"], apply=True)
    assert report["applied"]
    assert path.read_text(encoding="utf-8") == original.replace(
        "'demo>=1,<2'", "'demo>=2.3.1,<3.0'"
    ).replace("Demo[ext] >=1,<2", "Demo[ext] >=2.3.1,<3.0").replace(
        '}, "demo==1"', '}, "demo==2.3.1"'
    )


def test_explicit_source_not_sent_to_pypi(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    path = write_project(
        '[project]\ndependencies=["internal.foo==1", "public>=1"]\n'
        '[tool.uv.sources]\ninternal-foo={index="corp"}\n'
    )

    def lookup(name: str, cutoff: datetime | None) -> dict[str, str]:
        assert name == "public"
        assert cutoff is None
        return {"version": "2"}

    monkeypatch.setattr(releases, "get_latest_version", lookup)
    result = run_update(path, apply=True)
    assert result["skipped"][0]["package"] == "internal.foo"
    assert tomllib.loads(path.read_text(encoding="utf-8"))["project"][
        "dependencies"
    ] == ["internal.foo==1", "public>=2"]


def test_unlocatable_duplicate_prevents_partial_application(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    original = '[project]\ndependencies=["demo==1", "demo[x]==\\u0031"]\n'
    path = write_project(original)
    monkeypatch.setattr(releases, "get_latest_version", lambda *_: {"version": "2"})
    with pytest.raises(ValueError, match="locate"):
        run_update(path, apply=True)
    assert path.read_text(encoding="utf-8") == original


def test_slow_first_package_does_not_block_the_queue_or_reorder_results(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    names = [f"demo-{i:02}" for i in range(24)]
    deps = [f"{name}==1" for name in reversed(names)] + ["Demo_00[extra]==1"]
    path = write_project("[project]\ndependencies = " + json.dumps(deps))
    finished = Event()
    seen: list[str] = []

    def lookup(name: str, cutoff: datetime | None) -> dict[str, str]:
        assert cutoff is None
        seen.append(name)
        if name == names[0]:
            assert finished.wait(timeout=3)
        if name == names[-1]:
            finished.set()
        return {"version": "2"}

    monkeypatch.setattr(releases, "get_latest_version", lookup)
    result = run_update(path, apply=True)
    assert sorted(seen) == names
    assert [row["package"] for row in result["updated"]] == names[::-1]
    updated = tomllib.loads(path.read_text(encoding="utf-8"))
    assert updated["project"]["dependencies"] == [dep[:-1] + "2" for dep in deps]


@pytest.mark.parametrize(
    "original",
    [
        '[project]\ndependencies="demo==1"\n',
        '[project]\noptional-dependencies=["demo==1"]\n',
        '[dependency-groups]\ntest="demo==1"\n',
        '[tool.uv]\nconstraint-dependencies="demo==1"\n',
        '[tool.uv]\nsources=["demo"]\n',
    ],
)
def test_invalid_dependency_tables_are_rejected_before_lookups(
    write_project: Callable[[str], Path], original: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = write_project(original)

    def reject(name: str, cutoff: datetime | None) -> None:
        del cutoff
        pytest.fail(f"Unexpected lookup: {name}")

    monkeypatch.setattr(releases, "get_latest_version", reject)
    with pytest.raises(TypeError, match=r"array|table"):
        run_update(path, apply=True)
    assert path.read_text(encoding="utf-8") == original


def test_spaced_ranges_keep_markers_and_unrelated_literals(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    content = """\
[project]
dependencies = ["Demo[opt] >= 1.0, < 2 ; sys_platform == 'linux'", "other~=1.0"]
[tool.uv]
constraint-dependencies = ["Demo[opt] >= 1.0, < 2"]
"""
    path = write_project(content)
    monkeypatch.setattr(releases, "get_latest_version", lambda *_: {"version": "2.1.0"})
    report = run_update(path, apply=True)
    assert path.read_text(encoding="utf-8") == content.replace(
        ">= 1.0, < 2", ">=2.1.0,<3.0", 1
    )
    assert [row["package"] for row in report["skipped"]] == ["other"]


def test_unparsed_requirements_do_not_copy_credentials_to_reports(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    path = write_project(
        '[project]\ndependencies=["demo @ git+ssh://user:token@example.invalid/pkg"]\n'
    )

    def reject(*_: str) -> None:
        pytest.fail("Direct references must not be fetched from PyPI")

    monkeypatch.setattr(releases, "get_latest_version", reject)
    report = run_update(path, apply=True)
    assert len(report["skipped"]) == 1
    assert "user:token" not in json.dumps(report)
    assert not report["applied"]


def test_text_that_looks_like_a_locator_is_not_an_edit_target(
    write_project: Callable[[str], Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    original = """\
[project]
description="demo==1"
dependencies=["__dep_index_99__", "demo==1"]
"""
    path = write_project(original)
    monkeypatch.setattr(releases, "get_latest_version", lambda *_: {"version": "2"})
    result = run_update(path, apply=True)
    assert result["applied"]
    assert path.read_text(encoding="utf-8") == original.replace(
        '"demo==1"]', '"demo==2"]'
    )
