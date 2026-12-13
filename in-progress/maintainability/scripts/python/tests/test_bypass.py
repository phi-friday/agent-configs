"""MNT501 type-bypass."""

from textwrap import dedent
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .conftest import Engine


def test_typing_cast_fails_however_it_is_imported(engine: Engine) -> None:
    source = """\
        import typing
        from typing import cast as as_type

        FIRST = typing.cast(int, 1)
        SECOND = as_type(str, 'a')
    """

    findings = engine.findings({"app/values.py": dedent(source)})

    assert findings == [("MNT501", "app/values.py", 4), ("MNT501", "app/values.py", 5)]


def test_a_cast_from_another_library_such_as_sql_cast_is_not_a_bypass(
    engine: Engine,
) -> None:
    source = """\
        from sqlalchemy import Integer, cast

        QUERY = cast('1', Integer)
    """

    assert engine.findings({"app/query.py": dedent(source)}) == []


def test_suppression_comments_fail_at_the_comment_line(engine: Engine) -> None:
    source = """\
        COUNT: int = 'one'  # type: ignore[assignment]
        # pyrefly: ignore[bad-assignment]
        NAME: str = 2
    """

    findings = engine.findings({"app/values.py": dedent(source)})

    assert findings == [("MNT501", "app/values.py", 1), ("MNT501", "app/values.py", 2)]


def test_a_suppression_comment_on_its_own_line_spans_the_next_statement(
    engine: Engine,
) -> None:
    source = """\
        # pyrefly: ignore[bad-assignment]
        NAME: str = (
            2
        )
    """

    records = engine.check({"app/values.py": dedent(source)})

    assert [
        (record["line"], record["span"])
        for record in records
        if record["kind"] == "finding"
    ] == [(1, (2, 4))]
