"""SQLAlchemy and Alembic facts: tables, columns and reads, revisions (MNT6xx)."""

import ast
from typing import TYPE_CHECKING, override

from .walker import Rule, assigned_names, statement_span

if TYPE_CHECKING:
    from .records import ColumnRecord, ReadsRecord, RevisionRecord, TableRecord
    from .walker import FileState

_OWN = frozenset({"self", "cls"})


def _tablename(node: ast.ClassDef) -> ast.Assign | None:
    """The class body's `__tablename__ = ...` statement."""
    for statement in node.body:
        if isinstance(statement, ast.Assign) and any(
            isinstance(target, ast.Name) and target.id == "__tablename__"
            for target in statement.targets
        ):
            return statement
    return None


class Tables(Rule):
    """Records each class that declares `__tablename__`.

    Whether the table is new is the orchestrator's to know (`--base`): it compares
    the `__tablename__` line and the class header with the changed lines.
    """

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        """Checks a class body for `__tablename__`."""
        tablename = _tablename(node)
        if tablename is None:
            return
        record: TableRecord = {
            "kind": "table",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "name": node.name,
            "table": ast.unparse(tablename.value),
            "at": tablename.lineno,
        }
        self.state.records.append(record)


class Revisions(Rule):
    """Records a module that assigns both `revision` and `down_revision` (Alembic).

    The record is the `revision = ...` statement, where the noqa goes (decision 36).
    """

    def visit_Module(self, node: ast.Module) -> None:
        """Reads the module body's assignments."""
        assigned: dict[str, ast.stmt] = {}
        for statement in node.body:
            for name in assigned_names(statement):
                assigned.setdefault(name, statement)
        revision = assigned.get("revision")
        if revision is None or "down_revision" not in assigned:
            return
        record: RevisionRecord = {
            "kind": "revision",
            "file": self.state.path,
            "line": revision.lineno,
            "span": statement_span(revision),
        }
        self.state.records.append(record)


class Columns(Rule):
    """Records each `Mapped[...]` attribute of a table class."""

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        """Reads a table class body's annotated attributes."""
        if _tablename(node) is None:
            return
        for statement in node.body:
            if not (
                isinstance(statement, ast.AnnAssign)
                and isinstance(statement.target, ast.Name)
                and isinstance(statement.annotation, ast.Subscript)
            ):
                continue
            mapped = self.state.resolve(statement.annotation.value) or ""
            if mapped.rsplit(".", 1)[-1] != "Mapped":
                continue
            name = statement.target.id
            record: ColumnRecord = {
                "kind": "column",
                "file": self.state.path,
                "line": statement.lineno,
                "span": statement_span(statement),
                "name": name,
                "label": f"{node.name}.{name}",
            }
            self.state.records.append(record)


def _attributes(target: ast.expr) -> list[ast.Attribute]:
    """Attributes an assignment target writes, through tuples and starred names."""
    if isinstance(target, ast.Attribute):
        return [target]
    if isinstance(target, ast.Tuple | ast.List):
        return [item for element in target.elts for item in _attributes(element)]
    if isinstance(target, ast.Starred):
        return _attributes(target.value)
    return []


class Reads(Rule):
    """Collects the attribute names a file reads.

    Writes are found from the statement that writes, not from `ctx` (decision 9).
    `x=a.x` and `{"x": a.x}` only copy a value under its own name and do not count.
    `own` holds the reads through `self` or `cls`, the only ones that count inside a
    model module, where `dto.x` reads input rather than the column.
    """

    def __init__(self, state: FileState) -> None:
        """Starts with no reads."""
        super().__init__(state)
        self._skip: set[int] = set()
        self._copied: dict[int, str] = {}
        """Value node of `x=...` or `{"x": ...}` -> the name it is copied under."""
        self._copying: list[str] = []
        """Names of the copies the walk is inside."""
        self._names: set[str] = set()
        self._own: set[str] = set()

    def _write(self, targets: list[ast.expr]) -> None:
        self._skip.update(
            id(item) for target in targets for item in _attributes(target)
        )

    def visit_Assign(self, node: ast.Assign) -> None:
        """Skips the attributes it writes."""
        self._write(node.targets)

    def visit_AnnAssign(self, node: ast.AnnAssign) -> None:
        """Skips the attribute it writes."""
        self._write([node.target])

    def visit_AugAssign(self, node: ast.AugAssign) -> None:
        """Skips the attribute it updates."""
        self._write([node.target])

    def visit_Delete(self, node: ast.Delete) -> None:
        """Skips the attributes it deletes."""
        self._write(node.targets)

    def visit_For(self, node: ast.For) -> None:
        """Skips the attributes its loop variable writes."""
        self._write([node.target])

    def visit_AsyncFor(self, node: ast.AsyncFor) -> None:
        """Skips the attributes its loop variable writes."""
        self._write([node.target])

    def visit_withitem(self, node: ast.withitem) -> None:
        """Skips the attributes `as` writes."""
        if node.optional_vars is not None:
            self._write([node.optional_vars])

    def visit_comprehension(self, node: ast.comprehension) -> None:
        """Skips the attributes its loop variable writes."""
        self._write([node.target])

    def visit_keyword(self, node: ast.keyword) -> None:
        """Marks the value of `x=...` as a copy under `x`."""
        if node.arg is not None:
            self._copied[id(node.value)] = node.arg

    def visit_Dict(self, node: ast.Dict) -> None:
        """Marks the values of `{"x": ...}` as copies under their keys."""
        for key, value in zip(node.keys, node.values, strict=True):
            if isinstance(key, ast.Constant) and isinstance(key.value, str):
                self._copied[id(value)] = key.value

    def visit_expr(self, node: ast.expr) -> None:
        """Enters a copied value, then counts an attribute read outside its copies.

        One handler for both, so a value that is itself `a.x` is entered before its
        read is judged; `visit_Attribute` would run before `visit_expr`.
        """
        name = self._copied.get(id(node))
        if name is not None:
            self._copying.append(name)
        if (
            isinstance(node, ast.Attribute)
            and id(node) not in self._skip
            and node.attr not in self._copying
        ):
            self._names.add(node.attr)
            if isinstance(node.value, ast.Name) and node.value.id in _OWN:
                self._own.add(node.attr)

    def leave_expr(self, node: ast.expr) -> None:
        """Leaves a copied value."""
        if id(node) in self._copied:
            self._copying.pop()

    @override
    def finish(self) -> None:
        """Records the file's reads."""
        if self._names:
            record: ReadsRecord = {
                "kind": "reads",
                "file": self.state.path,
                "names": sorted(self._names),
                "own": sorted(self._own),
            }
            self.state.records.append(record)
