"""MNT401 thin-wrapper: functions whose whole body hands one call or read through."""

import ast
from typing import override

from .records import finding
from .walker import (
    TYPE_GUARDS,
    FileState,
    Function,
    Rule,
    statement_extent,
    statement_span,
    without_docstring,
)

_PASSTHROUGH_DECORATORS = frozenset({"staticmethod", "classmethod"})
# Two uses by reference (register, then unregister) need one shared identity.
_SHARED_USES = 2


def _last_name(node: ast.expr) -> str:
    """`b` for `a.b`, `a.b(...)` or `b`; empty for anything else."""
    target = node.func if isinstance(node, ast.Call) else node
    if isinstance(target, ast.Attribute):
        return target.attr
    return target.id if isinstance(target, ast.Name) else ""


def _is_simple_operand(node: ast.expr) -> bool:
    """A name, attribute read or constant: nothing is computed."""
    if isinstance(node, ast.Starred):
        return _is_simple_operand(node.value)
    if isinstance(node, ast.Attribute):
        return _is_simple_operand(node.value)
    return isinstance(node, ast.Name | ast.Constant)


def _is_pure_forward(value: ast.expr) -> bool:
    """An attribute read, a comparison of plain operands, or a call passing them on."""
    if isinstance(value, ast.Attribute):
        return _is_simple_operand(value)
    if isinstance(value, ast.Compare):
        return all(
            _is_simple_operand(item) for item in (value.left, *value.comparators)
        )
    if isinstance(value, ast.Call):
        # `cls(...)` builds the classmethod's own model: a factory, not a wrapper.
        if isinstance(value.func, ast.Name) and value.func.id == "cls":
            return False
        arguments = [*value.args, *(keyword.value for keyword in value.keywords)]
        return _is_simple_operand(value.func) and all(
            _is_simple_operand(argument) for argument in arguments
        )
    return False


def _binds_value(value: ast.expr, parameters: set[str]) -> bool:
    """Whether the call passes a value the function does not take as a parameter.

    That is a constant, a name from outside the function, or an attribute of one
    (`make_foo(BAR_ID, "user", extra)`). Such a function binds the value, as
    `functools.partial` does, so its callers need not repeat it. Only the arguments
    count; the callee and its object are what the function calls.
    """
    if not isinstance(value, ast.Call):
        return False
    for argument in (*value.args, *(keyword.value for keyword in value.keywords)):
        root = argument.value if isinstance(argument, ast.Starred) else argument
        while isinstance(root, ast.Attribute):
            root = root.value
        if isinstance(root, ast.Constant) or (
            isinstance(root, ast.Name) and root.id not in parameters
        ):
            return True
    return False


def _is_shared_reference(scope: ast.AST, name: str) -> bool:
    """Whether `scope` passes `name` by reference two or more times and never calls it.

    Those uses need one identity (`atexit.register`, then `atexit.unregister`), so a
    lambda at each would break the pairing.
    """
    called = {
        id(node.func)
        for node in ast.walk(scope)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
    }
    passed = 0
    for node in ast.walk(scope):
        if (
            isinstance(node, ast.Name)
            and node.id == name
            and isinstance(node.ctx, ast.Load)
        ):
            if id(node) in called:
                return False
            passed += 1
    return passed >= _SHARED_USES


def _single_return_value(node: Function) -> ast.expr | None:
    """The expression of a body that is only `return <expr>`, after any docstring."""
    body = without_docstring(node.body)
    if len(body) != 1 or not isinstance(body[0], ast.Return):
        return None
    value = body[0].value
    return value.value if isinstance(value, ast.Await) else value


class ThinWrapper(Rule):
    """Reports functions that only forward a call, read an attribute or compare.

    Not checked: dunders, `from_*` constructors, type guards (`TypeIs`, `TypeGuard`),
    functions with decorators other than staticmethod/classmethod, and Protocol
    members. A `Depends(...)` provider is skipped unless it returns its own argument,
    which injects nothing. A nested or `_private` module-level function that its scope
    only passes by reference, two or more times, is skipped too, as is one whose call
    passes a value it does not take as a parameter.
    """

    def __init__(self, state: FileState) -> None:
        """Collects candidates until the whole file is read."""
        super().__init__(state)
        self._found: list[tuple[Function, str, bool, ast.AST | None]] = []
        self._providers: set[str] = set()
        self._module: ast.AST | None = None

    def _is_candidate(self, node: Function) -> bool:
        if node.name.startswith(("__", "from_")):
            return False
        returns = node.returns
        if (
            isinstance(returns, ast.Subscript)
            and self.state.resolve(returns.value) in TYPE_GUARDS
        ):
            return False
        if any(
            _last_name(item) not in _PASSTHROUGH_DECORATORS
            for item in node.decorator_list
        ):
            return False
        # `scopes[-1]` is the function itself; a method's enclosing scope is its class.
        scopes = self.state.scopes
        owner = scopes[-2] if len(scopes) > 1 else None
        return not (
            isinstance(owner, ast.ClassDef)
            and any(_last_name(base) == "Protocol" for base in owner.bases)
        )

    def _check(self, node: Function) -> None:
        value = _single_return_value(node) if self._is_candidate(node) else None
        if value is None:
            return
        parameters = {
            argument.arg
            for argument in (
                *node.args.posonlyargs,
                *node.args.args,
                *node.args.kwonlyargs,
                *filter(None, (node.args.vararg, node.args.kwarg)),
            )
        }
        if isinstance(value, ast.Name) and value.id in parameters:
            what = f"{node.name}() returns its argument unchanged"
            self._found.append((node, what, True, self._local_scope(node)))
        elif _is_pure_forward(value) and not _binds_value(value, parameters):
            what = f"{node.name}() only returns {ast.unparse(value)[:80]}"
            self._found.append((node, what, False, self._local_scope(node)))

    def _local_scope(self, node: Function) -> ast.AST | None:
        """The scope that sees every use of a function no other module can import.

        That is the enclosing function of a nested one, or the module of a `_private`
        module-level one; methods and public functions have none.
        """
        # `scopes[-1]` is the function itself (the Scope rule runs first).
        enclosing = self.state.scopes[-2:-1]
        if enclosing:
            return None if isinstance(enclosing[0], ast.ClassDef) else enclosing[0]
        return self._module if node.name.startswith("_") else None

    def visit_Module(self, node: ast.Module) -> None:
        """Remembers the module, the scope of its `_private` functions."""
        self._module = node

    def visit_Call(self, node: ast.Call) -> None:
        """Remembers `Depends(provider)` targets anywhere in the file."""
        if _last_name(node) == "Depends":
            self._providers.update(
                argument.id for argument in node.args if isinstance(argument, ast.Name)
            )

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """A function definition."""
        self._check(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """An async function definition."""
        self._check(node)

    @override
    def finish(self) -> None:
        """Reports the candidates."""
        for node, what, returns_argument, scope in self._found:
            if node.name in self._providers and not returns_argument:
                continue
            if scope is not None and _is_shared_reference(scope, node.name):
                continue
            self.state.records.append(
                finding(
                    self.state.path,
                    node.lineno,
                    statement_span(node),
                    "MNT401",
                    f"{what}; call the target directly, or make the function add "
                    "something (validation, a default, a narrower name)",
                    extent=statement_extent(node),
                )
            )
