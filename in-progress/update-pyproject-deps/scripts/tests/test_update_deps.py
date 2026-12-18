"""CLI and report-file behavior."""

import json
import subprocess
import sys
lazy from pathlib import Path

import pytest
import update_deps
from deps import releases


def test_default_previews_without_writing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    path = tmp_path / "pyproject.toml"
    original = b'[project]\ndependencies = ["demo==1"]\n'
    path.write_bytes(original)
    monkeypatch.setattr(sys, "argv", ["update_deps.py", str(path)])
    monkeypatch.setattr(releases, "get_latest_version", lambda *_: {"version": "2"})
    update_deps.main()
    assert path.read_bytes() == original
    report = json.loads(capsys.readouterr().out)
    assert report["applied"] is False
    assert report["updated"][0]["new_constraint"] == "==2"


def test_output_cannot_overwrite_the_input(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    original = "[project]\ndependencies = []\n"
    path = tmp_path / "pyproject.toml"
    path.write_text(original, encoding="utf-8")
    alias = tmp_path / "report.json"
    alias.symlink_to(path)
    monkeypatch.setattr(
        sys, "argv", ["update_deps.py", str(path), "--output", str(alias)]
    )
    with pytest.raises(SystemExit):
        update_deps.main()
    assert path.read_text(encoding="utf-8") == original


def test_output_cannot_overwrite_audit_input(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    project = tmp_path / "pyproject.toml"
    project.write_text("[tool.uv]\n", encoding="utf-8")
    audit = tmp_path / "findings.json"
    evidence = '{"vulnerabilities":[]}'
    audit.write_text(evidence, encoding="utf-8")
    alias = tmp_path / "latest.json"
    alias.symlink_to(audit)
    monkeypatch.setattr(
        sys,
        "argv",
        ["update_deps.py", str(project), "--audit", str(audit), "--output", str(alias)],
    )
    with pytest.raises(SystemExit) as error:
        update_deps.main()
    assert error.value.code == 2
    assert audit.read_text(encoding="utf-8") == evidence


def test_apply_never_discards_changes_made_during_lookup(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "pyproject.toml"
    content = '[project]\ndependencies=["demo==1"]\n'
    path.write_text(content, encoding="utf-8")
    edited = content + "# user edit\n"

    def lookup(name: str, cutoff: None) -> dict[str, str]:
        del name, cutoff
        path.write_text(edited, encoding="utf-8")
        return {"version": "2"}

    monkeypatch.setattr(releases, "get_latest_version", lookup)
    with pytest.raises(ValueError, match="changed"):
        update_deps.run_update(path, apply=True)
    assert path.read_text(encoding="utf-8") == edited


def test_short_write_keeps_the_original_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "pyproject.toml"
    original = b'[project]\ndependencies=["demo==1"]\n'
    path.write_bytes(original)
    monkeypatch.setattr(releases, "get_latest_version", lambda *_: {"version": "2"})

    def disk_full(target: Path, data: str, *, encoding: str, newline: str) -> None:
        del newline
        target.write_bytes(data[:8].encode(encoding))
        raise OSError("disk full")

    monkeypatch.setattr(Path, "write_text", disk_full)
    with pytest.raises(OSError, match="disk full"):
        update_deps.run_update(path, apply=True)
    assert path.read_bytes() == original


def test_cli_finds_its_own_package_outside_the_repository(tmp_path: Path) -> None:
    script = Path(update_deps.__file__).resolve()
    (tmp_path / "deps.py").write_text(
        'raise RuntimeError("wrong package")', encoding="utf-8"
    )
    project = tmp_path / "pyproject.toml"
    original = '[project]\ndependencies=["demo~=1.0"]\n'
    project.write_text(original, encoding="utf-8")
    result = subprocess.run(  # noqa: S603 -- local interpreter and the bundled CLI only
        [sys.executable, "-E", "-B", str(script)],
        cwd=tmp_path,
        check=True,
        capture_output=True,
        text=True,
        timeout=15,
    )
    report = json.loads(result.stdout)
    assert not report["applied"]
    assert [entry["package"] for entry in report["skipped"]] == ["demo"]
    assert project.read_text(encoding="utf-8") == original
