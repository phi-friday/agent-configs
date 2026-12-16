"""One traversal per file that calls every rule's handlers."""

import ast
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from operator import attrgetter
from types import EllipsisType
from typing import TYPE_CHECKING, override

from .records import Record

if TYPE_CHECKING:
    from .modules import Libraries, ModuleIndex, Place
    from .records import Span

type Affix = tuple[str, str]
"""Literal prefix and suffix of a name glob: names outside both cannot match it."""
type Function = ast.FunctionDef | ast.AsyncFunctionDef
type _Handler = Callable[[Rule, ast.AST], None]
type _Handlers = tuple[tuple[int, _Handler], ...]
type Value = (
    ast.AST
    | list[ast.AST]
    | list[str]
    | str
    | bytes
    | int
    | float
    | complex
    | EllipsisType
    | None
)
"""What a node field holds: child nodes, or a name, number or constant value."""
type _ReadOne = Callable[[ast.AST], Value]
type _ReadMany = Callable[[ast.AST], tuple[Value, ...]]
type _Plan = tuple[_Handlers, _ReadOne | None, _ReadMany | None, _Handlers]
"""Per node class: enter handlers, child-field reader (one or many), leave handlers."""

_COMPOUND = (
    ast.FunctionDef,
    ast.AsyncFunctionDef,
    ast.ClassDef,
    ast.If,
    ast.For,
    ast.AsyncFor,
    ast.While,
    ast.With,
    ast.AsyncWith,
    ast.Try,
    ast.TryStar,
    ast.Match,
)
# `Function` as a tuple, for isinstance, which a type alias cannot serve.
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
# Module-level definitions: the statements MNT104 and MNT301 count as names.
DEFINITIONS = (*FUNCTIONS, ast.ClassDef, ast.TypeAlias)
# Methods of a text that match it against their argument: `name.startswith("x")`.
TEXT_MATCHES = frozenset({"startswith", "endswith"})
# Return types of a type guard, which narrows its argument at the call site: only a
# function can do that.
_TYPE_GUARDS = frozenset({
    f"{module}.{name}"
    for module in ("typing", "typing_extensions")
    for name in ("TypeGuard", "TypeIs")
})
# Definitions that take decorators.
_DECORATED = (*FUNCTIONS, ast.ClassDef)


def statement_span(node: ast.stmt) -> Span:
    """Lines a noqa comment may sit on for this statement.

    A compound statement counts only its header: decorators through the line before
    its body, so a noqa inside the body never suppresses the header's findings.
    """
    if not isinstance(node, _COMPOUND):
        return (node.lineno, node.end_lineno or node.lineno)
    start = node.lineno
    if isinstance(node, _DECORATED) and node.decorator_list:
        start = node.decorator_list[0].lineno
    if isinstance(node, ast.Match):
        body_start = node.cases[0].pattern.lineno if node.cases else node.lineno
    else:
        body_start = node.body[0].lineno if node.body else node.lineno
    return (start, max(node.lineno, body_start - 1))


def statement_extent(node: ast.stmt) -> Span:
    """Every line of a statement, decorators and body included.

    `--base` reports a finding about a definition when any of these lines changed.
    """
    return (statement_span(node)[0], node.end_lineno or node.lineno)


def assigned_names(statement: ast.stmt) -> list[str]:
    """Names an assignment binds; unpacking targets bind no one name."""
    if isinstance(statement, ast.Assign):
        return [
            target.id for target in statement.targets if isinstance(target, ast.Name)
        ]
    if isinstance(statement, ast.AnnAssign) and isinstance(statement.target, ast.Name):
        return [statement.target.id]
    return []


def without_docstring(body: list[ast.stmt]) -> list[ast.stmt]:
    """A function body without its docstring, which says nothing about what it does."""
    match body:
        case [ast.Expr(value=ast.Constant(value=str())), *rest]:
            return rest
        case _:
            return body


def first_string(node: ast.Call) -> str | None:
    """The first positional argument, when it is a string literal."""
    if node.args:
        first = node.args[0]
        if isinstance(first, ast.Constant) and isinstance(first.value, str):
            return first.value
    return None


def parameter_names(args: ast.arguments) -> set[str]:
    """The names of a function's parameters."""
    every = (*args.posonlyargs, *args.args, *args.kwonlyargs, args.vararg, args.kwarg)
    return {each.arg for each in every if each is not None}


def defined_names(statement: ast.stmt) -> list[str]:
    """Names a module-level statement defines: a definition's, else assigned ones."""
    if isinstance(statement, DEFINITIONS):
        name = statement.name
        return [name.id if isinstance(name, ast.Name) else name]
    return assigned_names(statement)


def first_statements(
    body: list[ast.stmt], names_of: Callable[[ast.stmt], list[str]] = defined_names
) -> dict[str, ast.stmt]:
    """Each name the statements bind, with the first statement that binds it."""
    first: dict[str, ast.stmt] = {}
    for statement in body:
        for name in names_of(statement):
            first.setdefault(name, statement)
    return first


@dataclass(slots=True)
class FileState:
    """What every rule may read about the file being walked."""

    path: str
    tree: ast.Module
    place: Place
    modules: ModuleIndex
    libraries: Libraries
    """Installed libraries' constants (MNT203)."""
    enabled: frozenset[str]
    entry: bool
    """The file runs as a program: `__main__.py`, a `#!` line, or a main guard."""
    apis: tuple[Affix, ...]
    """Banned-api prefilters (MNT303)."""
    calls: tuple[Affix, ...]
    """Module-level-only prefilters (MNT402)."""
    min_shape_size: int
    """Copies inside a declaration are recorded from this size up (MNT304)."""
    suppressions: list[tuple[int, int]]
    """Type-suppression comments: (comment line, line of the code it covers)."""
    records: list[Record] = field(default_factory=list[Record])
    aliases: dict[str, str] = field(default_factory=dict[str, str])
    """Local name -> dotted name it was imported as."""
    statements: list[ast.stmt] = field(default_factory=list[ast.stmt])
    function_depth: int = 0
    scopes: list[ast.AST] = field(default_factory=list[ast.AST])
    """The class and function definitions around the node, innermost last."""

    def span(self) -> Span:
        """Span of the innermost statement around the node being visited."""
        return statement_span(self.statements[-1]) if self.statements else (1, 1)

    def resolve(self, node: ast.expr) -> str | None:
        """Dotted name an expression refers to, following imports.

        Names that were not imported stay as written.
        """
        if isinstance(node, ast.Name):
            return self.aliases.get(node.id, node.id)
        if isinstance(node, ast.Attribute):
            base = self.resolve(node.value)
            return None if base is None else f"{base}.{node.attr}"
        return None

    def is_type_guard(self, returns: ast.expr | None) -> bool:
        """Whether a return annotation is `TypeGuard[...]` or `TypeIs[...]`."""
        return (
            isinstance(returns, ast.Subscript)
            and self.resolve(returns.value) in _TYPE_GUARDS
        )


class Rule:
    """Handlers `visit_<Node>` run before a node's children, `leave_<Node>` after.

    `<Node>` may be any class in the node's MRO, such as `stmt` or `expr`. `finish`
    runs once after the whole tree.
    """

    def __init__(self, state: FileState) -> None:
        """Binds the rule to one file."""
        self.state = state

    def finish(self) -> None:
        """Runs after the walk; rules that judge the whole file override it."""


class Scope(Rule):
    """Keeps `state.function_depth` and `state.scopes` current.

    It runs first, so on a class or function node the other rules already see that
    node counted: `scopes[-1]` is the node itself; the depth includes the function.
    """

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        """Enters a class body."""
        self.state.scopes.append(node)

    def leave_ClassDef(self, node: ast.ClassDef) -> None:  # noqa: ARG002
        """Leaves a class body."""
        self.state.scopes.pop()

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """Enters a function."""
        self.state.function_depth += 1
        self.state.scopes.append(node)

    def leave_FunctionDef(self, node: ast.FunctionDef) -> None:  # noqa: ARG002
        """Leaves a function."""
        self.state.function_depth -= 1
        self.state.scopes.pop()

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """Enters an async function."""
        self.state.function_depth += 1
        self.state.scopes.append(node)

    def leave_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:  # noqa: ARG002
        """Leaves an async function."""
        self.state.function_depth -= 1
        self.state.scopes.pop()


class Walker(ast.NodeVisitor):
    """Walks a tree once, calling every rule's handlers for each node.

    Only `visit` is overridden. Each walker builds its own per-class plan: the
    handlers, and a reader for the child fields except `ctx`. The shared `Load`/`Store`
    singletons, class names and `_fields` tuples are then not touched per node, which
    is what keeps free-threaded threads from contending. Use one walker
    per thread.
    """

    def __init__(self, rule_types: Sequence[type[Rule]]) -> None:
        """Prepares a walker for the given rule classes, in handler order."""
        self._rule_types = tuple(rule_types)
        self._plans: dict[type[ast.AST], _Plan] = {}
        self._rules: tuple[Rule, ...] = ()
        self._statements: list[ast.stmt] = []

    def walk(self, tree: ast.Module, state: FileState) -> None:
        """Runs every rule over one file's tree."""
        self._rules = tuple(rule_type(state) for rule_type in self._rule_types)
        self._statements = state.statements
        self.visit(tree)
        for rule in self._rules:
            rule.finish()

    def _handlers(self, node_type: type[ast.AST], prefix: str) -> _Handlers:
        found: list[tuple[int, _Handler]] = []
        for klass in node_type.__mro__:
            if klass is ast.AST or not issubclass(klass, ast.AST):
                continue
            name = prefix + klass.__name__
            for index, rule_type in enumerate(self._rule_types):
                # NodeVisitor's own visit_<Class> lookup, done once per class.
                handler: _Handler | None = getattr(rule_type, name, None)  # noqa: AGT200
                if handler is not None:
                    found.append((index, handler))
        return tuple(found)

    def _plan(self, node_type: type[ast.AST]) -> _Plan:
        fields = [name for name in node_type._fields if name != "ctx"]
        read_one: _ReadOne | None = attrgetter(fields[0]) if len(fields) == 1 else None
        read_many: _ReadMany | None = attrgetter(*fields) if len(fields) > 1 else None
        plan: _Plan = (
            self._handlers(node_type, "visit_"),
            read_one,
            read_many,
            tuple(reversed(self._handlers(node_type, "leave_"))),
        )
        self._plans[node_type] = plan
        return plan

    @override
    def visit(self, node: ast.AST) -> None:  # noqa: C901 -- one hot loop, kept inline
        """Calls enter handlers, walks the children, then calls leave handlers."""
        enters, read_one, read_many, leaves = self._plans.get(
            node.__class__
        ) or self._plan(node.__class__)
        rules = self._rules
        statement = node if isinstance(node, ast.stmt) else None
        if statement is not None:
            self._statements.append(statement)
        for index, handler in enters:
            handler(rules[index], node)
        if read_many is not None:
            values = read_many(node)
        elif read_one is not None:
            values = (read_one(node),)
        else:
            values = ()
        for value in values:
            if isinstance(value, list):
                for item in value:
                    if isinstance(item, ast.AST):
                        self.visit(item)
            elif isinstance(value, ast.AST):
                self.visit(value)
        for index, handler in leaves:
            handler(rules[index], node)
        if statement is not None:
            self._statements.pop()
