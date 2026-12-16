"""MNT701 removed-text-assertion facts: a test asserting that a path is not found.

Whether the file is a test, and whether the change removed the path's route, is the
orchestrator's to know.
"""

import ast
from typing import TYPE_CHECKING

from .walker import Rule, statement_span

if TYPE_CHECKING:
    from collections.abc import Iterator

    from .records import NotFoundRecord
    from .walker import Function

_NOT_FOUND = 404
# `status.HTTP_404_NOT_FOUND` (Starlette, FastAPI), `HTTPStatus.NOT_FOUND`.
_NOT_FOUND_NAMES = ("HTTP_404_NOT_FOUND", "NOT_FOUND")


def _is_not_found(node: ast.expr) -> bool:
    return (isinstance(node, ast.Constant) and node.value == _NOT_FOUND) or (
        isinstance(node, ast.Attribute) and node.attr in _NOT_FOUND_NAMES
    )


def _asserts_not_found(function: Function) -> bool:
    """An `assert` in the body compares a value with 404 by `==`."""
    for node in ast.walk(function):
        if isinstance(node, ast.Assert):
            for compare in ast.walk(node.test):
                if (
                    isinstance(compare, ast.Compare)
                    and any(isinstance(op, ast.Eq) for op in compare.ops)
                    and any(
                        _is_not_found(side)
                        for side in (compare.left, *compare.comparators)
                    )
                ):
                    return True
    return False


def _path(node: ast.expr) -> str | None:
    """A string or f-string that starts with `/`; each substitution reads `{}`."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        text = node.value
    elif isinstance(node, ast.JoinedStr):
        text = "".join(
            part.value
            if isinstance(part, ast.Constant) and isinstance(part.value, str)
            else "{}"
            for part in node.values
        )
    else:
        return None
    return text if text.startswith("/") else None


def _strings(node: ast.AST, statement: ast.stmt) -> Iterator[tuple[ast.expr, ast.stmt]]:
    """Strings and f-strings under a node, each with the innermost statement around it.

    An f-string's text is read with the f-string, not as strings of its own.
    """
    for child in ast.iter_child_nodes(node):
        around = child if isinstance(child, ast.stmt) else statement
        if isinstance(child, ast.Constant | ast.JoinedStr):
            yield child, around
            if isinstance(child, ast.JoinedStr):
                for value in child.values:
                    yield from _strings(value, around)
        else:
            yield from _strings(child, around)


class NotFoundAssertions(Rule):  # noqa: MNT104, MNT105 -- one rule's visitor; run.py lists each
    """Records the paths a function writes when it asserts a 404 response.

    The paths may sit in the body or in its decorators (`pytest.mark.parametrize`).
    """

    def _function(self, node: Function) -> None:
        # A test is a module-level function or a method; a nested one is read with it.
        if self.state.function_depth != 1 or not _asserts_not_found(node):
            return
        seen: set[str] = set()
        # A decorator's strings belong to the function's header.
        parts = [(decorator, node) for decorator in node.decorator_list]
        parts += [(statement, statement) for statement in node.body]
        for part, statement in parts:
            for child, around in _strings(part, statement):
                path = _path(child)
                if path is None or path in seen:
                    continue
                seen.add(path)
                record: NotFoundRecord = {
                    "kind": "not-found",
                    "file": self.state.path,
                    "line": child.lineno,
                    "span": statement_span(around),
                    "path": path,
                }
                self.state.records.append(record)

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """A test function."""
        self._function(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """An async test function."""
        self._function(node)
