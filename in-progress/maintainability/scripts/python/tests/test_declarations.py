"""Module-level facts that MNT301 and MNT104 (small modules) are judged from."""

from textwrap import dedent
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .conftest import Engine


def test_module_level_declarations_are_facts_marking_definitions_and_lambdas(
    engine: Engine,
) -> None:
    source = """\
        import logging

        MAX_SIZE = 10
        Schema = dict
        handler = lambda value: value
        logger = logging.getLogger(__name__)
        type UserId = int
        A, B = 1, 2
        LIMIT: int = 5

        @decorator
        def load() -> None:
            INNER = 1

        async def fetch() -> None: ...

        class User:
            NAME = "user"

        if True:
            HIDDEN = 1
    """

    records = engine.check({"app/models.py": dedent(source)})

    assert [
        (record["name"], record["line"], record["span"], record["definition"])
        for record in records
        if record["kind"] == "declaration"
    ] == [
        ("MAX_SIZE", 3, (3, 3), False),
        ("Schema", 4, (4, 4), False),
        ("handler", 5, (5, 5), True),
        ("logger", 6, (6, 6), False),
        ("UserId", 7, (7, 7), True),
        ("LIMIT", 9, (9, 9), False),
        ("load", 12, (11, 12), True),
        ("fetch", 15, (15, 15), True),
        ("User", 17, (17, 17), True),
    ]


def test_module_facts_list_distinct_public_names(engine: Engine) -> None:
    one = """\
        import os
        from typing import overload

        _CACHE = {}

        @overload
        def load(value: int) -> int: ...
        @overload
        def load(value: str) -> str: ...
        def load(value): return value
    """

    records = engine.check({
        "app/one.py": dedent(one),
        "app/none.py": '"""Docs."""\n\nimport os\n',
        "app/empty.py": "",
        "app/two.py": "A = 1\nB = 2\n",
    })

    assert sorted(
        (record["file"], record["line"], record["span"], record["names"])
        for record in records
        if record["kind"] == "module"
    ) == [
        ("app/empty.py", 1, (1, 1), []),
        ("app/none.py", 1, (1, 1), []),
        ("app/one.py", 7, (6, 7), ["load"]),
        ("app/two.py", 1, (1, 1), ["A", "B"]),
    ]


def test_entry_scripts_are_not_module_facts(engine: Engine) -> None:
    guarded = """\
        def main() -> None:
            print("run")


        if __name__ == "__main__":
            main()
    """

    records = engine.check({
        "tools/guarded.py": dedent(guarded),
        "tools/shebang.py": "#!/usr/bin/env python3\nprint('run')\n",
        "app/__main__.py": "print('run')\n",
        "app/plain.py": "def main() -> None:\n    print('run')\n",
    })

    assert [record["file"] for record in records if record["kind"] == "module"] == [
        "app/plain.py"
    ]
