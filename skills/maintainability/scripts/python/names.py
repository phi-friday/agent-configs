"""Name facts: class bases, module-level functions, banned-api uses and calls.

They feed MNT302, MNT305, MNT303 and MNT402. Names resolve through the file's
imports (decision 30); the orchestrator matches the config's globs against them.
"""

import ast
from typing import TYPE_CHECKING, override

from .walker import Rule, statement_extent

if TYPE_CHECKING:
    from collections.abc import Sequence

    from .records import ApiRecord, CallRecord, ClassRecord, FunctionRecord
    from .walker import Affix, FileState


def _passes(name: str, affixes: Sequence[Affix]) -> bool:
    """Whether a name has the literal prefix and suffix of one prefilter glob."""
    return any(
        name.startswith(prefix) and name.endswith(suffix) for prefix, suffix in affixes
    )


def _first_string(node: ast.Call) -> str | None:
    """The first positional argument, when it is a string literal."""
    if node.args:
        first = node.args[0]
        if isinstance(first, ast.Constant) and isinstance(first.value, str):
            return first.value
    return None


class ClassBases(Rule):
    """Records each public class with a base the config's `extends` could match.

    Private classes (`_Name`) are not placed (decision 30). A subscripted base such as
    `RootModel[int]` counts as the class it subscripts; bases that are not names, such
    as calls, are left out.
    """

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        """Resolves the class's bases through the file's imports."""
        if node.name.startswith("_"):
            return
        bases = [
            name
            for base in node.bases
            if (
                name := self.state.resolve(
                    base.value if isinstance(base, ast.Subscript) else base
                )
            )
            is not None
        ]
        if not bases:
            return
        record: ClassRecord = {
            "kind": "class",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "extent": statement_extent(node),
            "name": node.name,
            "bases": bases,
        }
        self.state.records.append(record)


class Functions(Rule):
    """Records each module-level function; methods and nested ones are not placed."""

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """A `def` at module level."""
        self._record(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """An `async def` at module level."""
        self._record(node)

    def _record(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        # The Scope rule has pushed the node itself: one scope means module level.
        if len(self.state.scopes) != 1:
            return
        record: FunctionRecord = {
            "kind": "function",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "extent": statement_extent(node),
            "name": node.name,
        }
        self.state.records.append(record)


class ApiUse(Rule):
    """Records each name whose resolved form passes a banned-api prefilter.

    `os.environ.get` yields both `os.environ` and `os.environ.get`; the
    orchestrator's glob match keeps the ones the config names.
    """

    def visit_Name(self, node: ast.Name) -> None:
        """Checks a bare name, resolved through the file's imports."""
        self._check(node)

    def visit_Attribute(self, node: ast.Attribute) -> None:
        """Checks an attribute chain such as `os.environ`."""
        self._check(node)

    def _check(self, node: ast.Name | ast.Attribute) -> None:
        name = self.state.resolve(node)
        if name is None or not _passes(name, self.state.apis):
            return
        record: ApiRecord = {
            "kind": "api",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "name": name,
        }
        self.state.records.append(record)


# Decorators that make a SQLAlchemy hybrid's SQL side (`@x.expression`,
# `@x.inplace.expression`): it is built per mapped class, and only a function can.
_HYBRID_EXPRESSIONS = frozenset({"expression", "update_expression"})


def _is_hybrid_expression(scope: ast.AST) -> bool:
    """A function decorated as a SQLAlchemy hybrid's expression."""
    return isinstance(scope, ast.FunctionDef | ast.AsyncFunctionDef) and any(
        isinstance(decorator, ast.Attribute) and decorator.attr in _HYBRID_EXPRESSIONS
        for decorator in scope.decorator_list
    )


class _Callers(ast.NodeVisitor):
    """Where each name of a module is called from, and which names are used otherwise.

    A call's context is `None` when it runs at import (module level, class bodies,
    decorators and defaults), the name of the module-level function whose body holds
    it, or `""` anywhere else (methods, nested functions, lambdas), which may run at
    any time.
    """

    def __init__(self, module: ast.Module) -> None:
        """Reads the whole module."""
        self.called: dict[str, set[str | None]] = {}
        self.other: set[str] = set()
        self._top = {id(statement) for statement in module.body}
        self._context: str | None = None
        self.visit(module)

    def _within(self, context: str | None, nodes: Sequence[ast.AST]) -> None:
        outer, self._context = self._context, context
        for node in nodes:
            self.visit(node)
        self._context = outer

    def _function(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        defaults = [item for item in node.args.kw_defaults if item is not None]
        for item in (*node.decorator_list, *node.args.defaults, *defaults):
            self.visit(item)
        self._within(node.name if id(node) in self._top else "", node.body)

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """A function's body runs when it is called, not where it is defined."""
        self._function(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """An async function's body runs when it is awaited."""
        self._function(node)

    def visit_Lambda(self, node: ast.Lambda) -> None:
        """A lambda's body may run at any time."""
        self._within("", [node.body])

    def visit_Call(self, node: ast.Call) -> None:
        """Counts a call of a plain name in the current context."""
        if isinstance(node.func, ast.Name):
            self.called.setdefault(node.func.id, set()).add(self._context)
        else:
            self.visit(node.func)
        for item in (*node.args, *node.keywords):
            self.visit(item)

    def visit_Name(self, node: ast.Name) -> None:
        """A name used other than as a callee."""
        self.other.add(node.id)


def _import_only(module: ast.Module) -> frozenset[str]:
    """Private module-level functions whose every caller runs at import.

    Such a function runs once, while the module loads. A public one may be imported
    and called later, so it is never counted.
    """
    callers = _Callers(module)
    found = {
        statement.name
        for statement in module.body
        if isinstance(statement, ast.FunctionDef | ast.AsyncFunctionDef)
        and statement.name.startswith("_")
        and not statement.name.startswith("__")
        and statement.name in callers.called
        and statement.name not in callers.other
    }
    changed = True
    while changed:
        changed = False
        for name in sorted(found):
            if any(
                context is not None and context not in found
                for context in callers.called[name]
            ):
                found.discard(name)
                changed = True
    return frozenset(found)


class ModuleLevelCalls(Rule):
    """Records each call inside a function or lambda whose callee passes a prefilter.

    The orchestrator matches the name and `allow-args` globs. Class bodies at module
    level run once, so their calls are not inside a function. Neither are the bodies
    of private module-level functions that only import-time code calls, nor a
    SQLAlchemy hybrid's expression, which only a function can build.
    """

    def __init__(self, state: FileState) -> None:
        """Counts lambdas on top of the functions `Scope` counts."""
        super().__init__(state)
        self._lambdas = 0
        self._module: ast.Module | None = None
        self._found: list[tuple[CallRecord, str | None]] = []

    def visit_Module(self, node: ast.Module) -> None:
        """Remembers the module, to find what runs only at import."""
        self._module = node

    def visit_Lambda(self, node: ast.Lambda) -> None:  # noqa: ARG002
        """Enters a lambda body."""
        self._lambdas += 1

    def leave_Lambda(self, node: ast.Lambda) -> None:  # noqa: ARG002
        """Leaves a lambda body."""
        self._lambdas -= 1

    def visit_Call(self, node: ast.Call) -> None:
        """Checks a call made inside a function."""
        scopes = self.state.scopes
        if not (self.state.function_depth or self._lambdas) or any(
            _is_hybrid_expression(scope) for scope in scopes
        ):
            return
        name = self.state.resolve(node.func)
        if name is None or not _passes(name, self.state.calls):
            return
        record: CallRecord = {
            "kind": "call",
            "file": self.state.path,
            "line": node.lineno,
            "span": self.state.span(),
            "name": name,
            "argument": _first_string(node),
        }
        # The module-level function whose own body makes the call, outside any lambda.
        owner = scopes[0] if len(scopes) == 1 and not self._lambdas else None
        self._found.append((
            record,
            owner.name
            if isinstance(owner, ast.FunctionDef | ast.AsyncFunctionDef)
            else None,
        ))

    @override
    def finish(self) -> None:
        """Records the calls that may run after import."""
        import_only = (
            _import_only(self._module)
            if self._module is not None and any(owner for _, owner in self._found)
            else frozenset[str]()
        )
        self.state.records.extend(
            record for record, owner in self._found if owner not in import_only
        )
