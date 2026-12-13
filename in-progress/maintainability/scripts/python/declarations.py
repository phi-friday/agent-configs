"""Module-level names: MNT301 declarations and MNT104 small modules.

The orchestrator judges both from these facts: which names need one owner, and
whether a module is new (`--base`).
"""

import ast
from typing import TYPE_CHECKING

from .walker import DEFINITIONS, Rule, defined_names, statement_extent, statement_span

if TYPE_CHECKING:
    from .records import DeclarationRecord, ModuleRecord


class Declarations(Rule):
    """Records classes, functions, type aliases and assigned names of the module body.

    `definition` marks a def, class, type alias or lambda value; the orchestrator
    also gives UPPER_SNAKE_CASE and PascalCase names one owner. Other assigned names
    are recorded only so a checked name elsewhere can see them. Unpacking targets are
    not declarations of one name.
    """

    def visit_Module(self, node: ast.Module) -> None:
        """Reads the module body's statements; nested ones are not module level."""
        for statement in node.body:
            definition = isinstance(statement, DEFINITIONS) or (
                isinstance(statement, ast.Assign | ast.AnnAssign)
                and isinstance(statement.value, ast.Lambda)
            )
            for name in defined_names(statement):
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


class SmallModule(Rule):
    """Records a module whose body defines at most one distinct public name.

    The record points at the first statement defining that name, where its noqa goes
    (decision 36), or at the first statement when there is none. Entry scripts are
    not modules other code imports, so they are left out: `__main__.py`, a `#!` line,
    or a module-level `if __name__ == "__main__":`.
    """

    def visit_Module(self, node: ast.Module) -> None:
        """Reads the module body's definitions."""
        if (
            self.state.shebang
            or self.state.path.rpartition("/")[2] == "__main__.py"
            or any(_is_main_guard(statement) for statement in node.body)
        ):
            return
        first: dict[str, ast.stmt] = {}
        for statement in node.body:
            for name in defined_names(statement):
                if not name.startswith("_"):
                    first.setdefault(name, statement)
                    if len(first) > 1:
                        return
        anchor = next(iter(first.values()), node.body[0] if node.body else None)
        record: ModuleRecord = {
            "kind": "module",
            "file": self.state.path,
            "line": 1 if anchor is None else anchor.lineno,
            "span": (1, 1) if anchor is None else statement_span(anchor),
            "names": list(first),
        }
        self.state.records.append(record)
