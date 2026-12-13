"""Name facts: class bases (MNT302), banned-api uses (MNT303) and calls (MNT402).

Names resolve through the file's imports (decision 30); the orchestrator matches the
config's globs against them.
"""

import ast
from typing import TYPE_CHECKING

from .walker import Rule, statement_extent

if TYPE_CHECKING:
    from collections.abc import Sequence

    from .records import ApiRecord, CallRecord, ClassRecord
    from .walker import Affix, FileState


def _passes(name: str, affixes: Sequence[Affix]) -> bool:
    """Whether a name has the literal prefix and suffix of one prefilter glob."""
    return any(
        name.startswith(prefix) and name.endswith(suffix) for prefix, suffix in affixes
    )


def _first_string(node: ast.Call) -> str | None:
    """The first positional argument, when it is a string literal."""
    if node.args:
        first = node.args[0]
        if isinstance(first, ast.Constant) and isinstance(first.value, str):
            return first.value
    return None


class ClassBases(Rule):
    """Records each public class with a base the config's `extends` could match.

    Private classes (`_Name`) are not placed (decision 30). A subscripted base such as
    `RootModel[int]` counts as the class it subscripts; bases that are not names, such
    as calls, are left out.
    """

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        """Resolves the class's bases through the file's imports."""
        if node.name.startswith("_"):
            return
        bases = [
            name
            for base in node.bases
            if (
                name := self.state.resolve(
                    base.value if isinstance(base, ast.Subscript) else base
                )
            )
            is not None
        ]
        if not bases:
            return
        record: ClassRecord = {
            "kind": "class",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "extent": statement_extent(node),
            "name": node.name,
            "bases": bases,
        }
        self.state.records.append(record)


class ApiUse(Rule):
    """Records each name whose resolved form passes a banned-api prefilter.

    `os.environ.get` yields both `os.environ` and `os.environ.get`; the
    orchestrator's glob match keeps the ones the config names.
    """

    def visit_Name(self, node: ast.Name) -> None:
        """Checks a bare name, resolved through the file's imports."""
        self._check(node)

    def visit_Attribute(self, node: ast.Attribute) -> None:
        """Checks an attribute chain such as `os.environ`."""
        self._check(node)

    def _check(self, node: ast.Name | ast.Attribute) -> None:
        name = self.state.resolve(node)
        if name is None or not _passes(name, self.state.apis):
            return
        record: ApiRecord = {
            "kind": "api",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "name": name,
        }
        self.state.records.append(record)


class ModuleLevelCalls(Rule):
    """Records each call inside a function or lambda whose callee passes a prefilter.

    The orchestrator matches the name and `allow-args` globs. Class bodies at module
    level run once, so their calls are not inside a function.
    """

    def __init__(self, state: FileState) -> None:
        """Counts lambdas on top of the functions `Scope` counts."""
        super().__init__(state)
        self._lambdas = 0

    def visit_Lambda(self, node: ast.Lambda) -> None:  # noqa: ARG002
        """Enters a lambda body."""
        self._lambdas += 1

    def leave_Lambda(self, node: ast.Lambda) -> None:  # noqa: ARG002
        """Leaves a lambda body."""
        self._lambdas -= 1

    def visit_Call(self, node: ast.Call) -> None:
        """Checks a call made inside a function."""
        if not (self.state.function_depth or self._lambdas):
            return
        name = self.state.resolve(node.func)
        if name is None or not _passes(name, self.state.calls):
            return
        record: CallRecord = {
            "kind": "call",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "name": name,
            "argument": _first_string(node),
        }
        self.state.records.append(record)
