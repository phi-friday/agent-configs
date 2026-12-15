"""Checks the Python files named in a JSON request on stdin.

Run as `python -m python.run` from the skill's `scripts` directory. Prints one JSON
record per line on stdout; the orchestrator (`check.ts`) judges the records.
"""

import ast
import gc
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

from .bypass import TypeBypass
from .catches import ErrorMessageComparison
from .comments import Comments, scan
from .declarations import Declarations, PublicNames
from .endpoints import ApiRequests
from .imports import Imports
from .modules import ModuleIndex
from .names import ApiUse, ClassBases, Functions, ModuleLevelCalls
from .records import Record, finding
from .schema import Columns, Reads, Revisions, Tables
from .shapes import Values
from .walker import Affix, FileState, Rule, Scope, Walker
from .wrappers import ThinWrapper

# Free-threaded GC stops every thread while it runs, and a pool of threads parsing
# large files keeps crossing the default threshold (2000 new container objects).
# 200_000 is well above the AST nodes alive at once in a 2135-file repository (about
# 59,000 with 12 threads), so collections stop interrupting the parse. Risk: cyclic
# garbage waits for the next collection; 200,000 cyclic objects measured about 20 MB.
# The AST itself has no cycles and is freed by reference counting.
_GC_THRESHOLD = 200_000

type _Json = str | int | float | bool | list[_Json] | dict[str, _Json] | None
"""Any value `json.loads` returns; the request is validated from it."""

# Handler order: earlier rules see a node first and leave it last.
_RULES: tuple[tuple[type[Rule], str | None], ...] = (
    (Scope, None),
    (Imports, None),
    (TypeBypass, "MNT501"),
    (ErrorMessageComparison, "MNT502"),
    (ThinWrapper, "MNT401"),
    (Declarations, "MNT301"),
    (Values, "MNT304"),
    (ClassBases, "MNT302"),
    (Functions, "MNT305"),
    (ApiUse, "MNT303"),
    (ModuleLevelCalls, "MNT402"),
    (ApiRequests, "MNT307"),
    (PublicNames, None),
    (Tables, "MNT601"),
    (Revisions, "MNT603"),
    (Columns, "MNT602"),
    (Reads, "MNT602"),
)


@dataclass(frozen=True, slots=True)
class Request:
    """What the orchestrator asks the runner to check."""

    root: Path
    files: tuple[str, ...]
    codes: frozenset[str]
    """Rule codes enabled for this run."""
    modules: tuple[str, ...]
    """Every Python file of the repository, for import resolution."""
    src: tuple[str, ...]
    """The repository's ruff `src` directories."""
    apis: tuple[Affix, ...]
    """Banned-api prefilters (MNT303)."""
    calls: tuple[Affix, ...]
    """Module-level-only prefilters (MNT402)."""
    min_shape_size: int
    """Shapes from this size up are compared (MNT304)."""


def _affix(item: _Json) -> Affix:
    """Reads one `[prefix, suffix]` prefilter.

    Raises:
        TypeError: When the item is not a pair of strings.
    """
    match item:
        case [str(prefix), str(suffix)]:
            return (prefix, suffix)
        case _:
            raise TypeError("each prefilter must be [prefix, suffix]")


def _read_request(text: str) -> Request:
    """Validates the orchestrator's JSON request.

    Raises:
        TypeError: When the request does not have the expected shape.
    """
    raw = json.loads(text)
    if not isinstance(raw, dict):
        raise TypeError("request must be a JSON object")
    root = raw.get("root")
    lists = {
        key: raw.get(key)
        for key in ("files", "codes", "modules", "src", "apis", "calls")
    }
    min_shape_size = raw.get("minShapeSize")
    if (
        not isinstance(root, str)
        or not isinstance(min_shape_size, int)
        or not all(isinstance(value, list) for value in lists.values())
    ):
        raise TypeError(
            "request needs root, files, codes, modules, src, apis, calls, minShapeSize"
        )
    strings = {
        key: tuple(item for item in value if isinstance(item, str))
        for key, value in lists.items()
        if isinstance(value, list)
    }
    affixes: dict[str, tuple[Affix, ...]] = {
        key: tuple(_affix(item) for item in raw[key]) for key in ("apis", "calls")
    }
    return Request(
        root=Path(root),
        files=strings["files"],
        codes=frozenset(strings["codes"]),
        modules=strings["modules"],
        src=strings["src"],
        apis=affixes["apis"],
        calls=affixes["calls"],
        min_shape_size=min_shape_size,
    )


def _syntax_error(path: str, error: SyntaxError | ValueError) -> Record:
    """Turns a parser failure into an MNT003 finding."""
    line = error.lineno if isinstance(error, SyntaxError) and error.lineno else 1
    message = error.msg if isinstance(error, SyntaxError) else str(error)
    return finding(path, line, (line, line), "MNT003", f"cannot parse: {message}")


def _check_file(
    request: Request, modules: ModuleIndex, walker: Walker, path: str
) -> list[Record]:
    """Parses one file, walks it once, and returns its records."""
    source = (request.root / path).read_bytes()
    try:
        tree = ast.parse(source, filename=path)
    except (SyntaxError, ValueError) as error:
        return [_syntax_error(path, error)]
    # Our noqa needs "MNT" and MNT501's comments need "ignore"; skip tokenize otherwise.
    comments = (
        scan(path, source) if b"MNT" in source or b"ignore" in source else Comments()
    )
    state = FileState(
        path=path,
        place=modules.place(path),
        modules=modules,
        enabled=request.codes,
        shebang=source.startswith(b"#!"),
        apis=request.apis,
        calls=request.calls,
        min_shape_size=request.min_shape_size,
        suppressions=comments.suppressions,
    )
    walker.walk(tree, state)
    return [*state.records, *comments.noqa]


def _check_chunk(
    request: Request, modules: ModuleIndex, paths: tuple[str, ...]
) -> list[Record]:
    """Checks one thread's share of the files with that thread's own walker."""
    walker = Walker([
        rule for rule, code in _RULES if code is None or code in request.codes
    ])
    return [
        record
        for path in paths
        for record in _check_file(request, modules, walker, path)
    ]


def run(request: Request) -> list[Record]:
    """Checks every requested file on a thread pool and returns all records."""
    workers = max(1, min(len(request.files), os.process_cpu_count() or 1))
    # Strided chunks: each thread walks its own files with its own caches.
    chunks = [request.files[index::workers] for index in range(workers)]
    modules = ModuleIndex(request.modules, request.src)
    with ThreadPoolExecutor(workers) as pool:
        results = pool.map(lambda chunk: _check_chunk(request, modules, chunk), chunks)
        return [record for chunk in results for record in chunk]


def main() -> int:
    """Reads the request on stdin and prints one JSON record per line."""
    gc.set_threshold(_GC_THRESHOLD)
    records = run(_read_request(sys.stdin.read()))
    sys.stdout.write(
        "".join(
            json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n"
            for record in records
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
