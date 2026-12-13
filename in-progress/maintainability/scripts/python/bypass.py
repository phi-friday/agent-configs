"""MNT501 type-bypass: casts and suppression comments that skip the type checker."""

from typing import TYPE_CHECKING, override

from .records import Span, finding
from .walker import FileState, Rule, statement_span

if TYPE_CHECKING:
    import ast

# `sqlalchemy.cast` and other same-named calls build values; only typing's cast lies.
_CASTS = frozenset({"typing.cast", "typing_extensions.cast"})


class TypeBypass(Rule):  # noqa: MNT104 -- one rule's visitor; run.py lists each
    """Reports `typing.cast` calls and `# type: ignore` / `# pyrefly: ignore` comments.

    A suppression comment belongs to the statement it covers: the one it ends, or for a
    comment on its own line, the next one. Its noqa goes there (decision 35).
    """

    def __init__(self, state: FileState) -> None:
        """Waits for the statements the file's suppression comments cover."""
        super().__init__(state)
        self._covered: dict[int, Span] = {}
        self._targets = {target for _, target in state.suppressions}

    def visit_stmt(self, node: ast.stmt) -> None:
        """Remembers the innermost statement around each covered line."""
        if not self._targets:
            return
        span = statement_span(node)
        for target in self._targets:
            if span[0] <= target <= span[1]:
                self._covered[target] = span

    def visit_Call(self, node: ast.Call) -> None:
        """A call that resolves to typing's cast."""
        if self.state.resolve(node.func) in _CASTS:
            self.state.records.append(
                finding(
                    self.state.path,
                    node.lineno,
                    self.state.span(),
                    "MNT501",
                    "typing.cast tells the type checker to trust the value; "
                    "narrow it with a check, or fix the declared type",
                )
            )

    @override
    def finish(self) -> None:
        """One finding per suppression comment, on the statement it covers."""
        for line, target in self.state.suppressions:
            self.state.records.append(
                finding(
                    self.state.path,
                    line,
                    self._covered.get(target, (line, line)),
                    "MNT501",
                    "a type-suppression comment hides a type error; "
                    "fix the type, or narrow the value with a check",
                )
            )
