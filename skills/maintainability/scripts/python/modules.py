"""What an import names: a repository file, or an installed library's module.

Search roots for a repository file, in order: the repository's ruff `src`, then the
parent of the top-level package that holds the importing file (its own directory when
it is not in a package). That matched `ruff analyze graph` on 11,600 imports of a large
repository.
"""

import ast
import threading
from concurrent.futures import Future
from dataclasses import dataclass
from pathlib import Path, PurePosixPath


@dataclass(frozen=True, slots=True)
class Place:
    """Where a file sits in the import system."""

    root: str
    """Directory its imports also resolve from: the top-level package's parent."""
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
        return Place(root=root, package=relative.parent.parts)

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


# A shorter value, or one plain word (`response`, `questions`), is too common for
# MNT203 to say that a string copied it.
_MIN_LENGTH = 6


def _module_constants(path: Path, module: str) -> dict[str, str]:
    """The module-level string constants of one library file, by value."""
    try:
        tree = ast.parse(path.read_bytes())
    except OSError, SyntaxError:
        return {}
    constants: dict[str, str] = {}
    for statement in tree.body:
        match statement:
            case (
                ast.Assign(targets=[ast.Name(id=name)], value=value)
                | ast.AnnAssign(target=ast.Name(id=name), value=ast.expr() as value)
            ):
                pass
            case _:
                continue
        if (
            isinstance(value, ast.Constant)
            and isinstance(value.value, str)
            and len(value.value) >= _MIN_LENGTH
            and not value.value.isalpha()
            and not name.startswith("__")
        ):
            constants.setdefault(value.value, f"{module}.{name}")
    return constants


class Libraries:
    """Installed libraries' string constants, each file read once for every thread."""

    def __init__(self, sites: tuple[tuple[str, Path], ...]) -> None:
        """Pairs each project folder ("" for the root) with its site-packages."""
        # Nearest project first: a file reads the libraries of the project it is in.
        self._sites = sorted(sites, key=lambda site: len(site[0]), reverse=True)
        self._lock = threading.Lock()
        self._read: dict[tuple[Path, str], dict[str, str]] = {}
        self._files: dict[Path, Future[dict[str, str]]] = {}

    def site(self, path: str) -> Path | None:
        """The site-packages of the project a repository file belongs to."""
        for project, site in self._sites:
            if not project or path.startswith(f"{project}/"):
                return site
        return None

    def constants(self, site: Path, dotted: str) -> dict[str, str]:
        """The constants of an installed module; a package's own files included.

        A package keeps its values in private modules beside `__init__.py`
        (`foo/_bar.py`) and offers them through functions, so every module
        directly in the package counts.
        """
        key = (site, dotted)
        with self._lock:
            known = self._read.get(key)
        if known is not None:
            return known
        base = site.joinpath(*dotted.split("."))
        found: dict[str, str] = {}
        if (base / "__init__.py").is_file():
            for path in sorted(base.glob("*.py")):
                module = dotted if path.stem == "__init__" else f"{dotted}.{path.stem}"
                for value, name in self._file(path, module).items():
                    found.setdefault(value, name)
        elif base.with_suffix(".py").is_file():
            found = self._file(base.with_suffix(".py"), dotted)
        with self._lock:
            self._read[key] = found
        return found

    def _file(self, path: Path, module: str) -> dict[str, str]:
        """One library file's constants; the first thread parses it, the rest wait.

        Most files import the same few libraries, so without the wait every thread
        would parse them at once.
        """
        with self._lock:
            future = self._files.get(path)
            first = future is None
            if future is None:
                future = self._files[path] = Future()
        if first:
            try:
                future.set_result(_module_constants(path, module))
            except BaseException as error:
                future.set_exception(error)
                raise
        return future.result()
