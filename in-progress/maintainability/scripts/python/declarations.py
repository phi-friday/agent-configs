"""Module-level names: MNT301 declarations, MNT104/MNT105 modules, MNT702 exports.

The orchestrator judges each from these facts: which names need one owner, whether a
module is new (`--base`), and which exported names no module imports any more.
"""

import ast
from typing import TYPE_CHECKING

from .walker import (
    DEFINITIONS,
    Rule,
    defined_names,
    first_statements,
    statement_extent,
    statement_span,
)

if TYPE_CHECKING:
    from .records import DeclarationRecord, ExportRecord, ModuleRecord


# An entry script's entry function: every script may name its own.
_ENTRY_FUNCTION = "main"


class Declarations(Rule):
    """Records classes, functions, type aliases and assigned names of the module body.

    `definition` marks a def, class, type alias or lambda value; the orchestrator
    also gives UPPER_SNAKE_CASE and PascalCase names one owner. Other assigned names
    are recorded only so a checked name elsewhere can see them. Unpacking targets are
    not declarations of one name.
    """

    def visit_Module(self, node: ast.Module) -> None:
        """Reads the module body's statements; nested ones are not module level.

        An entry script's `main` is left out: every script may name its own.
        """
        entry = self.state.entry
        for statement in node.body:
            definition = isinstance(statement, DEFINITIONS) or (
                isinstance(statement, ast.Assign | ast.AnnAssign)
                and isinstance(statement.value, ast.Lambda)
            )
            for name in defined_names(statement):
                if entry and name == _ENTRY_FUNCTION:
                    continue
                record: DeclarationRecord = {
                    "kind": "declaration",
                    "file": self.state.path,
                    "line": statement.lineno,
                    "span": statement_span(statement),
                    "extent": statement_extent(statement),
                    "name": name,
                    "definition": definition,
                }
                self.state.records.append(record)


def _is_main_guard(statement: ast.stmt) -> bool:
    """`if __name__ == "__main__":`."""
    if not isinstance(statement, ast.If) or not isinstance(statement.test, ast.Compare):
        return False
    test = statement.test
    return (
        isinstance(test.left, ast.Name)
        and test.left.id == "__name__"
        and len(test.ops) == 1
        and isinstance(test.ops[0], ast.Eq)
        and len(test.comparators) == 1
        and isinstance(test.comparators[0], ast.Constant)
        and test.comparators[0].value == "__main__"
    )


def is_entry_script(path: str, source: bytes, module: ast.Module) -> bool:
    """A module run as a program: `__main__.py`, a `#!` line, or a main guard."""
    return (
        source.startswith(b"#!")
        or path.rpartition("/")[2] == "__main__.py"
        or any(_is_main_guard(statement) for statement in module.body)
    )


class PublicNames(Rule):
    """Records the distinct public names a module body defines (MNT104, MNT105).

    The record points at the first statement defining one, where its noqa goes, or at
    the first statement when there is none. Entry scripts are not modules other code
    imports, so they are left out: `__main__.py`, a `#!` line, or a module-level
    `if __name__ == "__main__":`.
    """

    def visit_Module(self, node: ast.Module) -> None:
        """Reads the module body's definitions."""
        if not {"MNT104", "MNT105"} & self.state.enabled or self.state.entry:
            return
        first = {
            name: statement
            for name, statement in first_statements(node.body).items()
            if not name.startswith("_")
        }
        anchor = next(iter(first.values()), node.body[0] if node.body else None)
        record: ModuleRecord = {
            "kind": "module",
            "file": self.state.path,
            "line": 1 if anchor is None else anchor.lineno,
            "span": (1, 1) if anchor is None else statement_span(anchor),
            "names": list(first),
        }
        self.state.records.append(record)


def _all_names(module: ast.Module) -> tuple[ast.stmt, list[str]] | None:
    """The module's literal `__all__` and the names it lists, if it has one."""
    for statement in module.body:
        match statement:
            case (
                ast.Assign(
                    targets=[ast.Name(id="__all__")],
                    value=ast.List() | ast.Tuple() as value,
                )
                | ast.AnnAssign(
                    target=ast.Name(id="__all__"),
                    value=ast.List() | ast.Tuple() as value,
                )
            ):
                return statement, [
                    item.value
                    for item in value.elts
                    if isinstance(item, ast.Constant) and isinstance(item.value, str)
                ]
            case _:
                pass
    return None


class Exports(Rule):
    """Records each name a module offers (MNT702): its `__all__`, else its public names.

    A name sits on the statement that defines it, or on `__all__` when it is imported
    there (a package's re-export). Entry scripts are left out: tests import them to
    run them.
    """

    def visit_Module(self, node: ast.Module) -> None:
        """Reads the module body's names."""
        if self.state.entry:
            return
        defined = first_statements(node.body)
        listed = _all_names(node)
        names = (
            [
                (name, statement)
                for name, statement in defined.items()
                if not name.startswith("_")
            ]
            if listed is None
            else [(name, defined.get(name, listed[0])) for name in listed[1]]
        )
        for name, statement in names:
            record: ExportRecord = {
                "kind": "export",
                "file": self.state.path,
                "line": statement.lineno,
                "span": statement_span(statement),
                "name": name,
            }
            self.state.records.append(record)
