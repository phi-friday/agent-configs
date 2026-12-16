"""Import statements: the alias table every rule resolves names through, and MNT202."""

from pathlib import PurePosixPath
from typing import TYPE_CHECKING

from .records import ImportRecord, finding
from .walker import Rule

if TYPE_CHECKING:
    import ast

# The rules that read imports, as the orchestrator's `IMPORT_CODES`.
_IMPORT_CODES = frozenset({"MNT105", "MNT201", "MNT301", "MNT702"})


class Imports(Rule):  # noqa: MNT104 -- one rule's visitor; run.py lists each
    """Records what each imported local name refers to, and reports private imports."""

    def _check_private(self, node: ast.stmt, module: str) -> None:
        """MNT202: `a.pkg._mod` may be imported only from inside a `pkg` directory.

        The package is the segments between the
        top-level package and the first `_private` segment; a private module right
        under the top-level package is not checked.
        """
        if "MNT202" not in self.state.enabled:
            return
        segments = module.split(".")
        index = next(
            (
                position
                for position, segment in enumerate(segments)
                if segment.startswith("_") and not segment.startswith("__")
            ),
            None,
        )
        if index is None:
            return
        package = tuple(segments[1:index])
        directory = PurePosixPath(self.state.path).parts[:-1]
        inside = any(
            directory[start : start + len(package)] == package
            for start in range(len(directory) - len(package) + 1)
        )
        if package and not inside:
            self.state.records.append(
                finding(
                    self.state.path,
                    node.lineno,
                    self.state.span(),
                    "MNT202",
                    f'"{module}" is private to package "{".".join(package)}"; '
                    "import what it offers through that package's public module",
                )
            )

    def _record(
        self, node: ast.stmt, targets: dict[str, tuple[str, list[str] | None]]
    ) -> None:
        """Import facts (`_IMPORT_CODES`): each repository file it names."""
        if not _IMPORT_CODES & self.state.enabled:
            return
        span = self.state.span()
        for target, (module, names) in targets.items():
            if target != self.state.path:
                record: ImportRecord = {
                    "kind": "import",
                    "file": self.state.path,
                    "line": node.lineno,
                    "span": span,
                    "module": module,
                    "target": target,
                    "names": names,
                }
                self.state.records.append(record)

    def _absolute(self, node: ast.ImportFrom) -> str | None:
        """The module `from <module> import` names, with relative levels resolved."""
        if not node.level:
            return node.module or ""
        package = self.state.place.package
        if node.level - 1 > len(package):
            return None
        base = package[: len(package) - (node.level - 1)]
        return ".".join([*base, *([node.module] if node.module else [])])

    def visit_Import(self, node: ast.Import) -> None:
        """`import a.b` binds `a`; `import a.b as c` binds `c` to `a.b`."""
        targets: dict[str, tuple[str, list[str] | None]] = {}
        for alias in node.names:
            if alias.asname is not None:
                self.state.aliases[alias.asname] = alias.name
            else:
                top = alias.name.partition(".")[0]
                self.state.aliases[top] = top
            self._check_private(node, alias.name)
            target = self.state.modules.find(alias.name, self.state.place)
            if target is not None:
                targets.setdefault(target, (alias.name, None))
        self._record(node, targets)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        """`from a import b as c` binds `c` to `a.b`; `b` may itself be a module.

        A module imported this way, or `*`, may use any name of its target.
        """
        module = self._absolute(node)
        if module is None:
            return
        targets: dict[str, tuple[str, list[str] | None]] = {}
        for alias in node.names:
            dotted = f"{module}.{alias.name}" if module else alias.name
            if alias.name != "*":
                self.state.aliases[alias.asname or alias.name] = dotted
            found = (
                self.state.modules.find(dotted, self.state.place) if module else None
            )
            if found is not None:
                targets.setdefault(found, (dotted, None))
                continue
            target = (
                self.state.modules.find(module, self.state.place) if module else None
            )
            if target is None:
                continue
            _, names = targets.setdefault(target, (module, []))
            if alias.name == "*":
                targets[target] = (module, None)
            elif names is not None:
                names.append(alias.name)
        if not node.level and module:
            self._check_private(node, module)
        self._record(node, targets)
