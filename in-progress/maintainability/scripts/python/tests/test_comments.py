"""noqa comments: which ones are ours, and where decision 17 accepts them."""

from textwrap import dedent
from typing import TYPE_CHECKING

import pytest

from .conftest import CAST

if TYPE_CHECKING:
    from .conftest import Engine


def noqa_of(engine: Engine, source: str) -> list[tuple[int, list[str], bool]]:
    """(line, codes, misplaced) of each noqa record for one module."""
    return [
        (record["line"], record["codes"], record["misplaced"])
        for record in engine.check({"app/value.py": source})
        if record["kind"] == "noqa"
    ]


@pytest.mark.parametrize(
    "comment",
    [
        "  # noqa: MNT501 -- the literal is an int",
        "  # noqa: F401, MNT501 -- shared with another tool's codes",
        "  # fmt: skip  # noqa: MNT501 -- after another tool's segment",
        "  # type: ignore[misc]  # noqa: MNT501 -- after a type: ignore",
    ],
)
def test_a_trailing_noqa_as_the_last_segment_is_accepted(
    engine: Engine, comment: str
) -> None:
    assert noqa_of(engine, f"{CAST}{comment}\n") == [(3, ["MNT501"], False)]


@pytest.mark.parametrize(
    "source",
    [
        "from typing import cast\n\n# noqa: MNT501 -- own line\nVALUE = cast(int, 1)\n",
        f"{CAST}  # noqa: MNT501 -- reason  # noqa: F401\n",
        f"{CAST}  # fmt: skip; noqa: MNT501 -- no own #\n",
    ],
    ids=["own line", "followed by a directive", "joined to a directive"],
)
def test_other_placements_are_misplaced(engine: Engine, source: str) -> None:
    assert [misplaced for _, _, misplaced in noqa_of(engine, source)] == [True]


def test_the_comment_line_right_after_an_opening_bracket_is_accepted(
    engine: Engine,
) -> None:
    source = """\
        from typing import cast

        VALUE = cast(
            # noqa: MNT501 -- oxfmt moves `{ // noqa` here
            int,
            1,
        )
    """

    assert noqa_of(engine, dedent(source)) == [(4, ["MNT501"], False)]


@pytest.mark.parametrize(
    "source",
    [
        f'{CAST}; TEXT = "# noqa: MNT501"\n',
        f"{CAST}  # noqa\n",
        f"{CAST}  # noqa: F401\n",
    ],
    ids=["inside a string", "without codes", "other tools' codes only"],
)
def test_only_comments_naming_mnt_codes_are_ours(engine: Engine, source: str) -> None:
    assert noqa_of(engine, source) == []


def test_unknown_mnt_codes_are_kept_for_mnt001(engine: Engine) -> None:
    assert noqa_of(engine, f"{CAST}  # noqa: MNT501, MNT999 -- reason\n") == [
        (3, ["MNT501", "MNT999"], False)
    ]


def test_a_compound_statement_spans_only_its_header(engine: Engine) -> None:
    source = """\
        from typing import cast


        @staticmethod
        def read(
            raw: object = cast(int, 0),
        ) -> int:
            value = cast(int, raw)
            return value + 1
    """

    records = engine.check({"app/value.py": dedent(source)})

    assert [
        (record["line"], record["span"])
        for record in records
        if record["kind"] == "finding"
    ] == [(6, (4, 7)), (8, (8, 8))]
