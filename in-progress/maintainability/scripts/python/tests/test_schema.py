"""Table, revision and column facts that MNT601, MNT603 and MNT602 are judged from."""

from textwrap import dedent
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .conftest import Engine

MODELS = """\
    import sqlalchemy as sa
    from sqlalchemy.orm import Mapped, mapped_column

    class Base: ...

    class User(Base):
        __tablename__ = "users"
        id: Mapped[int] = mapped_column(primary_key=True)
        name: Mapped[str]
        nickname: sa.orm.Mapped[str | None]
        note = sa.Column(sa.String)
        _cache: dict[str, str]

    class Mixin:
        created: Mapped[int]
"""


def test_classes_with_a_tablename_are_table_facts(engine: Engine) -> None:
    records = engine.check({"app/models.py": dedent(MODELS)})

    assert [
        (record["name"], record["line"], record["span"], record["table"], record["at"])
        for record in records
        if record["kind"] == "table"
    ] == [("User", 6, (6, 6), "'users'", 7)]


def test_modules_assigning_revision_and_down_revision_are_revision_facts(
    engine: Engine,
) -> None:
    revision = """\
        \"\"\"Add users.\"\"\"
        from alembic import op

        revision: str = "a1"
        down_revision: str | None = None

        def upgrade() -> None:
            op.create_table("users")
    """

    records = engine.check({
        "migrations/versions/a1_users.py": dedent(revision),
        "app/version.py": 'revision = "x"\n',
    })

    assert [
        (record["file"], record["line"], record["span"])
        for record in records
        if record["kind"] == "revision"
    ] == [("migrations/versions/a1_users.py", 4, (4, 4))]


def test_mapped_attributes_of_table_classes_are_column_facts(engine: Engine) -> None:
    records = engine.check({"app/models.py": dedent(MODELS)})

    assert [
        (record["label"], record["name"], record["line"], record["span"])
        for record in records
        if record["kind"] == "column"
    ] == [
        ("User.id", "id", 8, (8, 8)),
        ("User.name", "name", 9, (9, 9)),
        ("User.nickname", "nickname", 10, (10, 10)),
    ]


def test_attribute_reads_leave_out_writes_and_same_name_copies(engine: Engine) -> None:
    source = """\
        def show(user, payload):
            user.name = payload.name
            print(user.nickname)
            return {"id": user.id, "title": payload.title}

        def build(row):
            return Item(id=row.id, label=str(row.label), size=row.width)

        class Model:
            def total(self):
                self.count += 1
                del self.cache
                for self.step in range(3):
                    pass
                return self.price + other.tax
    """

    records = engine.check({"app/views.py": dedent(source)})

    assert [
        (record["file"], sorted(record["names"]), sorted(record["own"]))
        for record in records
        if record["kind"] == "reads"
    ] == [("app/views.py", ["name", "nickname", "price", "tax", "width"], ["price"])]
