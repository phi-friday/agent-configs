"""MNT307 duplicate-api-call facts: HTTP requests sent to a path written as a literal.

Which requests repeat across modules is the orchestrator's to know.
"""

import ast
from typing import TYPE_CHECKING

from .walker import FileState, Rule

if TYPE_CHECKING:
    from .records import RequestRecord

_METHODS = frozenset({"get", "post", "put", "patch", "delete"})


class ApiRequests(Rule):  # noqa: MNT104, MNT105 -- one rule's visitor; run.py lists each
    """Records `client.get("/path")` and the like; a route decorator is no request."""

    def __init__(self, state: FileState) -> None:
        """Starts with no decorator seen."""
        super().__init__(state)
        self._decorators: set[int] = set()

    def _skip_decorators(
        self, node: ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef
    ) -> None:
        """Decorators are visited after their definition: remember them first."""
        self._decorators.update(id(decorator) for decorator in node.decorator_list)

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """`@router.get("/path")` declares a route."""
        self._skip_decorators(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """`@router.get("/path")` declares a route."""
        self._skip_decorators(node)

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        """A class decorator is no request either."""
        self._skip_decorators(node)

    def visit_Call(self, node: ast.Call) -> None:
        """Records a request method called with a literal path."""
        if (
            id(node) in self._decorators
            or not isinstance(node.func, ast.Attribute)
            or node.func.attr not in _METHODS
            or not node.args
        ):
            return
        path = node.args[0]
        if not (
            isinstance(path, ast.Constant)
            and isinstance(path.value, str)
            and path.value.startswith("/")
        ):
            return
        record: RequestRecord = {
            "kind": "request",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "method": node.func.attr,
            "path": path.value,
        }
        self.state.records.append(record)
