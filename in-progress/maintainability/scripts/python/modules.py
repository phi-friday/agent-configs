"""Which repository file an import names (decision 24).

Search roots, in order: the repository's ruff `src` (decision 29), then the parent of
the top-level package that holds the importing file (its own directory when it is not
in a package). That matched `ruff analyze graph` on 11,600 imports of a large
repository.
"""

from dataclasses import dataclass
from pathlib import PurePosixPath


@dataclass(frozen=True, slots=True)
class Place:
    """Where a file sits in the import system."""

    root: str
    """Directory its imports also resolve from: the top-level package's parent."""
    module: tuple[str, ...]
    """Its dotted module name, as parts."""
    package: tuple[str, ...]
    """The package `from . import x` is relative to."""


def _join(directory: str, *parts: str) -> str:
    return PurePosixPath(directory, *parts).as_posix() if directory else "/".join(parts)


class ModuleIndex:
    """Maps dotted module names to repository files."""

    def __init__(self, modules: tuple[str, ...], src: tuple[str, ...]) -> None:
        """Indexes every Python file of the repository, relative to its root."""
        self._files = frozenset(modules)
        self._packages = frozenset(
            PurePosixPath(path).parent.as_posix()
            for path in modules
            if PurePosixPath(path).name == "__init__.py"
        )
        self._src = tuple(
            "" if entry in {"", "."} else entry.strip("/") for entry in src
        )

    def place(self, path: str) -> Place:
        """The import-system place of one repository file."""
        directory = PurePosixPath(path).parent
        while directory.as_posix() in self._packages and directory.name:
            directory = directory.parent
        root = "" if directory.as_posix() == "." else directory.as_posix()
        relative = (
            PurePosixPath(path).relative_to(root) if root else PurePosixPath(path)
        )
        parts = relative.with_suffix("").parts
        if parts and parts[-1] == "__init__":
            module = parts[:-1]
            return Place(root=root, module=module, package=module)
        return Place(root=root, module=parts, package=parts[:-1])

    def find(self, dotted: str, place: Place) -> str | None:
        """The file a dotted module name resolves to from `place`, if it is ours."""
        parts = dotted.split(".")
        for root in (*self._src, place.root):
            for candidate in (
                _join(root, *parts[:-1], f"{parts[-1]}.py"),
                _join(root, *parts, "__init__.py"),
            ):
                if candidate in self._files:
                    return candidate
        return None
