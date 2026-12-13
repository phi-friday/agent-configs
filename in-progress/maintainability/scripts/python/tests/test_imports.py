"""Imports: MNT202 and the import facts MNT201 is judged from."""

from textwrap import dedent
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from python.records import Record

    from .conftest import Engine


def test_another_packages_private_module_fails_and_its_own_package_may(
    engine: Engine,
) -> None:
    router = """\
        import foo.services._cache
        from foo.services._cache import lookup
        from foo._internal import helper
        from pydantic._internal import _model_construction
    """
    service = """\
        from foo.services._cache import lookup
        from . import _cache
    """

    findings = engine.findings({
        "backend/foo/routers/users.py": dedent(router),
        "backend/foo/services/api.py": dedent(service),
    })

    assert findings == [
        ("MNT202", "backend/foo/routers/users.py", 1),
        ("MNT202", "backend/foo/routers/users.py", 2),
    ]


PACKAGES = {
    "backend/foo/__init__.py": "",
    "backend/foo/routers/__init__.py": "",
    "backend/foo/routers/users.py": "ROUTER = 1\n",
    "backend/foo/services/__init__.py": "",
}


def import_facts(records: list[Record]) -> list[tuple[str, int, str]]:
    """(file, line, target) of each import fact."""
    return sorted(
        (record["file"], record["line"], record["target"])
        for record in records
        if record["kind"] == "import"
    )


def test_imports_resolve_through_the_package_root_and_relative_levels(
    engine: Engine,
) -> None:
    service = """\
        from foo.routers.users import ROUTER
        from ..routers import users
        import json
        import foo.routers
    """

    records = engine.check({
        **PACKAGES,
        "backend/foo/services/users.py": dedent(service),
    })

    assert import_facts(records) == [
        ("backend/foo/services/users.py", 1, "backend/foo/routers/users.py"),
        ("backend/foo/services/users.py", 2, "backend/foo/routers/users.py"),
        ("backend/foo/services/users.py", 4, "backend/foo/routers/__init__.py"),
    ]


def test_a_script_outside_any_package_resolves_through_ruffs_src(
    engine: Engine,
) -> None:
    files = {**PACKAGES, "scripts/seed.py": "from foo.routers.users import ROUTER\n"}

    assert import_facts(engine.check(files)) == []
    assert import_facts(engine.check(files, src=("backend",))) == [
        ("scripts/seed.py", 1, "backend/foo/routers/users.py")
    ]
