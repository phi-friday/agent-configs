"""Name facts that MNT302 (classes), MNT303 (APIs) and MNT402 (calls) use."""

from textwrap import dedent
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .conftest import Engine


def test_public_classes_are_facts_with_their_direct_bases_resolved(
    engine: Engine,
) -> None:
    source = """\
        import pydantic
        from pydantic import BaseModel as Model, RootModel
        from .errors import AppError

        class User(Model): ...
        class Items(RootModel[list[int]]): ...
        class Failed(AppError, Exception): ...
        class Plain: ...
        class _Hidden(Model): ...
        class Outer(pydantic.BaseModel):
            class Inner(Model): ...
        class Dynamic(make_base()): ...
    """

    records = engine.check({"app/__init__.py": "", "app/models.py": dedent(source)})

    assert [
        (record["name"], record["line"], record["bases"])
        for record in records
        if record["kind"] == "class"
    ] == [
        ("User", 5, ["pydantic.BaseModel"]),
        ("Items", 6, ["pydantic.RootModel"]),
        ("Failed", 7, ["app.errors.AppError", "Exception"]),
        ("Outer", 10, ["pydantic.BaseModel"]),
        ("Inner", 11, ["pydantic.BaseModel"]),
    ]


def test_names_resolving_to_a_prefiltered_api_are_facts(engine: Engine) -> None:
    source = """\
        import os
        from os import environ, getenv as read_env
        import subprocess

        HOME = os.environ["HOME"]
        PATH = environ.get("PATH")
        USER = read_env("USER")
        SHELL = os.getenv("SHELL")
        subprocess.run(["ls"])
        getenv = None
    """

    records = engine.check(
        {"app/config.py": dedent(source)}, apis=(("os.environ", ""), ("os.get", "env"))
    )

    assert sorted(
        (record["line"], record["name"], record["span"])
        for record in records
        if record["kind"] == "api"
    ) == [
        (5, "os.environ", (5, 5)),
        (6, "os.environ", (6, 6)),
        (6, "os.environ.get", (6, 6)),
        (7, "os.getenv", (7, 7)),
        (8, "os.getenv", (8, 8)),
    ]


def test_prefiltered_calls_inside_functions_are_facts_with_their_first_string(
    engine: Engine,
) -> None:
    source = """\
        import sqlalchemy as sa
        from sqlalchemy import text

        QUERY = sa.text("SELECT 1")


        def load(session) -> None:
            session.execute(text("BEGIN IMMEDIATE"))
            session.execute(sa.text(f"SELECT {1}"))
            session.execute(sa.select())


        class Repo:
            STATEMENT = text("SELECT 2")

            def run(self) -> None:
                helper = lambda: text("x")


        HANDLER = lambda: text("y")
    """

    records = engine.check(
        {"app/repo.py": dedent(source)}, calls=(("sqlalchemy.text", ""),)
    )

    assert [
        (record["line"], record["name"], record["argument"], record["span"])
        for record in records
        if record["kind"] == "call"
    ] == [
        (8, "sqlalchemy.text", "BEGIN IMMEDIATE", (8, 8)),
        (9, "sqlalchemy.text", None, (9, 9)),
        (17, "sqlalchemy.text", "x", (17, 17)),
        (20, "sqlalchemy.text", "y", (20, 20)),
    ]
