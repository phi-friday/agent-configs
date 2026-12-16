"""Records the engine prints, one JSON object per line."""

from typing import Literal, NotRequired, TypedDict

type Span = tuple[int, int]
"""First and last line of the statement a noqa comment may sit on."""


class EngineFinding(TypedDict):
    """A rule result the engine judges by itself."""

    kind: Literal["finding"]
    file: str
    line: int
    span: Span
    extent: NotRequired[Span]
    """Lines of the whole definition the finding is about, for `--base`."""
    code: str
    message: str


class NoqaRecord(TypedDict):
    """A noqa comment that names MNT codes; the orchestrator matches it to findings."""

    kind: Literal["noqa"]
    file: str
    line: int
    codes: list[str]
    misplaced: bool


class ImportRecord(TypedDict):
    """An import that resolves to a repository file (imports.py `_IMPORT_CODES`)."""

    kind: Literal["import"]
    file: str
    line: int
    span: Span
    module: str
    target: str
    names: list[str] | None
    """The names it takes from the target; None when it may use any (`import a.b`)."""


class ExportRecord(TypedDict):
    """A name a module offers (MNT702): in its `__all__`, else any public name."""

    kind: Literal["export"]
    file: str
    line: int
    span: Span
    name: str


class DeclarationRecord(TypedDict):
    """A module-level name (MNT301 is judged from these across files)."""

    kind: Literal["declaration"]
    file: str
    line: int
    span: Span
    extent: Span
    """Lines of the whole statement, body included, for `--base`."""
    name: str
    definition: bool
    """A def, class, `type` alias or lambda value, which needs one owning module.

    The orchestrator also gives UPPER_SNAKE_CASE and PascalCase names one owner. Any
    declaration, checked or not, counts as the other module's.
    """


type Form = Literal["value", "function"]
"""What a declaration is compared as: a value (`type` aliases too) or a function."""

# `from` is a keyword: the functional form names the key.
Subtree = TypedDict(
    "Subtree",
    {
        "from": tuple[int, int],
        "to": tuple[int, int],
        "line": int,
        "span": Span,
        "extent": Span,
    },
)
"""A sub-expression from the minimum compared size up: where it starts and ends in
`parts` (`(part, offset)`, end exclusive), and the statement it sits in."""

Body = TypedDict("Body", {"from": tuple[int, int], "to": tuple[int, int]})
"""Where a function's body starts and ends in `parts`, its parameters left out."""


class ValueRecord(TypedDict):
    """A module-level constant or function (MNT304 judges these across files)."""

    kind: Literal["value"]
    file: str
    line: int
    span: Span
    extent: Span
    """Lines of the whole statement, for `--base`."""
    name: str
    form: Form
    size: int
    """Syntax nodes in the shape as written; a literal counts two, a ref one."""
    parts: list[str]
    """The shape, split at each module-level name it refers to."""
    refs: list[tuple[str, str]]
    """`(module, name)` per gap; an empty module is this file, else a repo file."""
    subtrees: list[Subtree]
    guard: bool
    """A type guard: its return type is `TypeIs[...]` or `TypeGuard[...]`."""
    table: bool
    """It takes no parameters and returns one plain expression (`shapes._is_plain`)."""
    forwards: bool
    """Its whole body is one call of plain parts (`shapes._is_plain`)."""
    body: Body | None
    """Where a function's body is in `parts`; None for a value."""
    parameters: dict[str, str]
    """The name of each parameter the shape marks, by the number its mark ends in."""
    fixed: list[str]
    """The source of each fixed value the function reads, in written order."""


class FunctionRecord(TypedDict):
    """A module-level function (MNT305 is judged from these)."""

    kind: Literal["function"]
    file: str
    line: int
    span: Span
    extent: Span
    """Lines of the whole function, body included, for `--base`."""
    name: str


class ClassRecord(TypedDict):
    """A public class and its direct bases (MNT302 is judged from these)."""

    kind: Literal["class"]
    file: str
    line: int
    span: Span
    extent: Span
    """Lines of the whole statement, body included, for `--base`."""
    name: str
    bases: list[str]
    """Dotted names the bases resolve to through imports, else as written."""


class ApiRecord(TypedDict):
    """A name that may be a banned API; the orchestrator matches it (MNT303)."""

    kind: Literal["api"]
    file: str
    line: int
    span: Span
    name: str
    """Dotted name the expression resolves to through imports, else as written."""


class CallRecord(TypedDict):
    """A call inside a function that may be module-level only (MNT402)."""

    kind: Literal["call"]
    file: str
    line: int
    span: Span
    name: str
    """Dotted name the callee resolves to through imports, else as written."""
    argument: str | None
    """The first positional argument when it is a string literal."""


class RequestRecord(TypedDict):
    """A call that sends an HTTP request to a path written as a literal (MNT307)."""

    kind: Literal["request"]
    file: str
    line: int
    span: Span
    method: str
    """The method the call is named for: `get`, `post`, `put`, `patch` or `delete`."""
    path: str
    """The first argument, a string that starts with `/`."""


class NotFoundRecord(TypedDict):
    """A path a test writes beside an assertion of a 404 response (MNT701)."""

    kind: Literal["not-found"]
    file: str
    line: int
    span: Span
    path: str
    """The string, or an f-string with `{}` per substitution; it starts with `/`."""


class ModuleRecord(TypedDict):
    """A module's public names (MNT104 and MNT105, for new modules only)."""

    kind: Literal["module"]
    file: str
    line: int
    span: Span
    names: list[str]


class TableRecord(TypedDict):
    """A class declaring `__tablename__` (MNT601, for new tables only)."""

    kind: Literal["table"]
    file: str
    line: int
    span: Span
    name: str
    table: str
    """The `__tablename__` value, as written."""
    at: int
    """Line of the `__tablename__` statement."""


class RevisionRecord(TypedDict):
    """An Alembic revision module (MNT603, for new revisions only)."""

    kind: Literal["revision"]
    file: str
    line: int
    span: Span


class ColumnRecord(TypedDict):
    """A `Mapped[...]` attribute of a table class (MNT602)."""

    kind: Literal["column"]
    file: str
    line: int
    span: Span
    name: str
    label: str
    """`Class.attribute`."""


class ReadsRecord(TypedDict):
    """Attribute names one file reads (MNT602)."""

    kind: Literal["reads"]
    file: str
    names: list[str]
    own: list[str]
    """Reads through `self` or `cls`."""


type Record = (
    EngineFinding
    | NoqaRecord
    | ImportRecord
    | ExportRecord
    | DeclarationRecord
    | ValueRecord
    | ClassRecord
    | FunctionRecord
    | ApiRecord
    | CallRecord
    | RequestRecord
    | NotFoundRecord
    | ModuleRecord
    | TableRecord
    | RevisionRecord
    | ColumnRecord
    | ReadsRecord
)


def finding(
    path: str,
    line: int,
    span: Span,
    code: str,
    message: str,
    *,
    extent: Span | None = None,
) -> EngineFinding:
    """Builds a finding record; `extent` for a finding about a whole definition."""
    record: EngineFinding = {
        "kind": "finding",
        "file": path,
        "line": line,
        "span": span,
        "code": code,
        "message": message,
    }
    if extent is not None:
        record["extent"] = extent
    return record
