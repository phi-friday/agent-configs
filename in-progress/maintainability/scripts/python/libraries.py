"""MNT203 copied-library-value: a string that is the value of a library's constant.

A value the library owns (a URI scheme, a metadata key, a tool name) changes with the
library; a copy does not. Only libraries the file imports are read, so a standard
value that several libraries also spell out (a content type, an RFC name) in a module
that imports none of them is not reported.
"""

from typing import TYPE_CHECKING, override

from .records import finding
from .walker import Rule

if TYPE_CHECKING:
    import ast

    from .records import Span
    from .walker import FileState


class LibraryValues(Rule):  # noqa: MNT104, MNT105 -- one rule's visitor; run.py lists each
    """Reports a string, or f-string text, that an imported library's constant holds.

    Strings are judged after the walk, once every import of the file is known.
    """

    def __init__(self, state: FileState) -> None:
        """Starts with no imports and no strings."""
        super().__init__(state)
        self._site = state.libraries.site(state.path)
        self._modules: set[str] = set()
        self._strings: list[tuple[ast.Constant, str, Span]] = []

    def visit_Import(self, node: ast.Import) -> None:
        """Remembers each imported module."""
        self._modules.update(alias.name for alias in node.names)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        """Remembers an absolute module and each name that may be a module of it."""
        if node.module and not node.level:
            self._modules.add(node.module)
            self._modules.update(f"{node.module}.{alias.name}" for alias in node.names)

    def visit_Constant(self, node: ast.Constant) -> None:
        """Remembers a string, when the file's project has libraries to compare."""
        if self._site is not None and isinstance(node.value, str):
            self._strings.append((node, node.value, self.state.span()))

    @override
    def finish(self) -> None:
        """Reports each string an imported library module's constant holds."""
        if self._site is None or not self._strings:
            return
        values: dict[str, str] = {}
        for dotted in sorted(self._modules):
            if self.state.modules.find(dotted, self.state.place) is None:
                for value, name in self.state.libraries.constants(
                    self._site, dotted
                ).items():
                    values.setdefault(value, name)
        for node, text, span in self._strings:
            name = values.get(text)
            if name is None:
                continue
            module, _, constant = name.rpartition(".")
            advice = (
                f"{constant} from {module}, which the library keeps private; derive "
                "the value from the library's public API, or say in a noqa why the "
                "copy is safe"
                if constant.startswith("_")
                else f"{constant} from {module}; import {constant} so the value "
                "follows the library"
            )
            self.state.records.append(
                finding(
                    self.state.path,
                    node.lineno,
                    span,
                    "MNT203",
                    f'"{text}" copies {advice}',
                )
            )
