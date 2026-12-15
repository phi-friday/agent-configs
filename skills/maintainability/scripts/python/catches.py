"""MNT502 error-message-comparison: an `except` block branching on the exception's text.

The wording is written for people and can change; a branch on it then stops matching.
"""

import ast

from .records import finding
from .walker import FileState, Rule

# Calls that normalize the text before it is matched: `str(exc).lower()`.
_NORMALIZERS = frozenset({"lower", "upper", "casefold", "strip"})
# Methods of the text that match it: `str(exc).startswith("x")`.
_TEXT_MATCHES = frozenset({"startswith", "endswith"})
# Calls that match a pattern against the text: `re.search(p, str(exc))`.
_PATTERN_MATCHES = frozenset({"search", "match", "fullmatch"})
_COMPARISONS = (ast.Eq, ast.NotEq, ast.In, ast.NotIn)


class ErrorMessageComparison(Rule):  # noqa: MNT104 -- one rule's visitor; run.py lists each
    """Reports the caught exception's text compared, matched or matched on.

    The text is `str(exc)`, `exc.args[...]` or `exc.message`, also after `.lower()` and
    the like. Logging or re-raising it is not a branch.
    """

    def __init__(self, state: FileState) -> None:
        """Starts outside every `except` block."""
        super().__init__(state)
        self._caught: list[str | None] = []

    def visit_ExceptHandler(self, node: ast.ExceptHandler) -> None:
        """Enters a block; `except E as name` binds the name."""
        self._caught.append(node.name)

    def leave_ExceptHandler(self, node: ast.ExceptHandler) -> None:  # noqa: ARG002
        """Leaves the block."""
        self._caught.pop()

    def visit_Compare(self, node: ast.Compare) -> None:
        """`str(exc) == "x"`, `"x" in str(exc)`, `str(exc) in KNOWN`."""
        if not any(isinstance(op, _COMPARISONS) for op in node.ops):
            return
        for operand in (node.left, *node.comparators):
            self._report(self._text(operand))

    def visit_Call(self, node: ast.Call) -> None:
        """`str(exc).startswith("x")` and `re.search(pattern, str(exc))`."""
        if not isinstance(node.func, ast.Attribute):
            return
        if node.func.attr in _TEXT_MATCHES:
            self._report(self._text(node.func.value))
        elif node.func.attr in _PATTERN_MATCHES:
            for argument in node.args:
                self._report(self._text(argument))

    def visit_Match(self, node: ast.Match) -> None:
        """`match str(exc):`."""
        self._report(self._text(node.subject))

    def _text(self, node: ast.expr) -> ast.expr | None:
        """The caught exception's text that `node` holds, normalized or not."""
        if not any(self._caught):
            return None
        while (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in _NORMALIZERS
            and not node.args
        ):
            node = node.func.value
        if isinstance(node, ast.Call):
            held = (
                node.args[0]
                if self.state.resolve(node.func) == "str" and len(node.args) == 1
                else None
            )
        elif isinstance(node, ast.Subscript):
            value = node.value
            held = (
                value.value
                if isinstance(value, ast.Attribute) and value.attr == "args"
                else None
            )
        elif isinstance(node, ast.Attribute):
            held = node.value if node.attr == "message" else None
        else:
            held = None
        return node if isinstance(held, ast.Name) and held.id in self._caught else None

    def _report(self, text: ast.expr | None) -> None:
        if text is None:
            return
        self.state.records.append(
            finding(
                self.state.path,
                text.lineno,
                self.state.span(),
                "MNT502",
                f"{ast.unparse(text)} branches on the caught error's wording; "
                "check its class or a code field instead",
            )
        )
