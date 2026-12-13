"""A throwaway repository the engine checks in-process."""

from typing import TYPE_CHECKING

import pytest

from python.run import Request, run

if TYPE_CHECKING:
    from collections.abc import Iterable
    from pathlib import Path

    from python.records import Record

ALL_CODES = frozenset({
    "MNT003",
    "MNT104",
    "MNT201",
    "MNT202",
    "MNT301",
    "MNT302",
    "MNT303",
    "MNT304",
    "MNT305",
    "MNT401",
    "MNT402",
    "MNT501",
    "MNT502",
    "MNT601",
    "MNT602",
    "MNT603",
})
"""Every code the engine reports a finding or a fact for."""

CAST = "from typing import cast\n\nVALUE = cast(int, 1)"
"""A module whose last line is an MNT501 cast; a comment may be appended to it."""


class Engine:
    """Writes files into a temporary repository and runs the engine on them."""

    def __init__(self, root: Path) -> None:
        """Uses `root` as the repository root."""
        self.root = root

    def check(
        self,
        files: dict[str, str],
        *,
        codes: Iterable[str] = ALL_CODES,
        src: tuple[str, ...] = (".", "src"),
        apis: tuple[tuple[str, str], ...] = (),
        calls: tuple[tuple[str, str], ...] = (),
    ) -> list[Record]:
        """Writes `files` and returns the records for their Python files.

        `src` is the repository's ruff `src`; `apis` and `calls` are the banned-api
        and module-level-only prefilters, as the orchestrator passes them.
        """
        for path, text in files.items():
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8")
        python = tuple(sorted(path for path in files if path.endswith(".py")))
        return run(
            Request(
                root=self.root,
                files=python,
                codes=frozenset(codes),
                modules=python,
                src=src,
                apis=apis,
                calls=calls,
                # The orchestrator passes its MIN_SHAPE_SIZE (orchestrator/engines.ts).
                min_shape_size=12,
            )
        )

    def findings(
        self, files: dict[str, str], *, codes: Iterable[str] = ALL_CODES
    ) -> list[tuple[str, str, int]]:
        """(code, file, line) of every finding, sorted."""
        return sorted(
            (record["code"], record["file"], record["line"])
            for record in self.check(files, codes=codes)
            if record["kind"] == "finding"
        )


@pytest.fixture
def engine(tmp_path: Path) -> Engine:
    """An engine over an empty temporary repository."""
    return Engine(tmp_path)
