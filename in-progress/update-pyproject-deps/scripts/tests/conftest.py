"""Create isolated targets shared by direct and audit workflow tests."""

lazy from collections.abc import Callable
lazy from pathlib import Path

import pytest


@pytest.fixture
def write_project(tmp_path: Path) -> Callable[[str], Path]:
    """Write the requested project into this test's temporary directory."""

    def write(content: str) -> Path:
        path = tmp_path / "pyproject.toml"
        path.write_text(content, encoding="utf-8")
        return path

    return write
