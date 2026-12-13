"""Module-level names: MNT301 declarations, MNT304 shapes and MNT104 small modules.

The orchestrator judges all three from these facts: which names need one owner,
which constants and functions share a shape, and whether a module is new (`--base`).
"""

import ast
from typing import TYPE_CHECKING, override

from .walker import (
    DEFINITIONS,
    Rule,
    Value,
    defined_names,
    statement_extent,
    statement_span,
)

if TYPE_CHECKING:
    from .records import DeclarationRecord, Form, ModuleRecord, Subtree, ValueRecord
    from .walker import FileState


# An entry script's entry function: every script may name its own.
_ENTRY_FUNCTION = "main"


class Declarations(Rule):
    """Records classes, functions, type aliases and assigned names of the module body.

    `definition` marks a def, class, type alias or lambda value; the orchestrator
    also gives UPPER_SNAKE_CASE and PascalCase names one owner. Other assigned names
    are recorded only so a checked name elsewhere can see them. Unpacking targets are
    not declarations of one name.
    """

    def visit_Module(self, node: ast.Module) -> None:
        """Reads the module body's statements; nested ones are not module level.

        An entry script's `main` is left out: every script may name its own.
        """
        entry = _is_entry_script(self.state, node)
        for statement in node.body:
            definition = isinstance(statement, DEFINITIONS) or (
                isinstance(statement, ast.Assign | ast.AnnAssign)
                and isinstance(statement.value, ast.Lambda)
            )
            for name in defined_names(statement):
                if entry and name == _ENTRY_FUNCTION:
                    continue
                record: DeclarationRecord = {
                    "kind": "declaration",
                    "file": self.state.path,
                    "line": statement.lineno,
                    "span": statement_span(statement),
                    "extent": statement_extent(statement),
                    "name": name,
                    "definition": definition,
                }
                self.state.records.append(record)


# Names whose value is the module itself: one expression over them differs per file.
_MODULE_IDENTITY = frozenset({
    "__file__",
    "__loader__",
    "__name__",
    "__package__",
    "__path__",
    "__spec__",
})
# Nodes that open a scope of their own names.
_FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)


def _compared(statement: ast.stmt) -> tuple[str, ast.AST, Form] | None:
    """The name, shape root and form of a declaration MNT304 compares.

    Compared: one-name assignments and `type` aliases (values) and `def`, `async def`
    and lambda assignments (functions). Dunders are left out.
    """
    root: ast.AST
    match statement:
        case ast.FunctionDef(name=name) | ast.AsyncFunctionDef(name=name):
            root = statement
        case ast.TypeAlias(name=ast.Name(id=name), value=value):
            root = value
        case ast.Assign(targets=[ast.Name(id=name)], value=value):
            root = value
        case ast.AnnAssign(target=ast.Name(id=name), value=ast.expr() as value):
            root = value
        case _:
            return None
    if name.startswith("__"):
        return None
    form: Form = "function" if isinstance(root, _FUNCTIONS) else "value"
    return name, root, form


def _bound_names(node: ast.AST) -> dict[str, int]:
    """Number bindings in this scope alone, never in a nested function or class."""
    bound: dict[str, int] = {}
    shared: set[str] = set()
    pending = list(ast.iter_child_nodes(node))
    while pending:
        each = pending.pop()
        match each:
            case (
                ast.FunctionDef(name=name)
                | ast.AsyncFunctionDef(name=name)
                | ast.ClassDef(name=name)
            ):
                bound.setdefault(name, len(bound))
                continue
            case (
                ast.Lambda()
                | ast.ListComp()
                | ast.SetComp()
                | ast.DictComp()
                | ast.GeneratorExp()
            ):
                continue
            case ast.arg(arg=name) | ast.Name(id=name, ctx=ast.Store() | ast.Del()):
                bound.setdefault(name, len(bound))
            case ast.ExceptHandler(name=str(name)) | ast.MatchAs(name=str(name)):
                bound.setdefault(name, len(bound))
            case ast.MatchStar(name=str(name)) | ast.MatchMapping(rest=str(name)):
                bound.setdefault(name, len(bound))
            case ast.alias(name=name, asname=asname):
                bound.setdefault(asname or name.partition(".")[0], len(bound))
            case ast.Global(names=names) | ast.Nonlocal(names=names):
                shared.update(names)
            case _:
                pass
        pending.extend(ast.iter_child_nodes(each))
    return {name: index for name, index in bound.items() if name not in shared}


def _without_docstring(body: list[ast.stmt]) -> list[ast.stmt]:
    """A function body without its docstring, which says nothing about what it does."""
    match body:
        case [ast.Expr(value=ast.Constant(value=str())), *rest]:
            return rest
        case _:
            return body


class _Shape:
    """Writes a shape, leaving each module-level name it refers to as a ref.

    Node types and constant values are written, numbers by value (`2_147_483_647` is
    `2147483647`); call keywords and dict entries with constant keys are written in key
    order, which does not change what a field type or lookup table means. A parameter or
    local is a numbered placeholder, so `lambda name: name.strip()` and
    `lambda value: value.strip()` read the same. A function is one function whether it
    is a `def` or a lambda: a lambda is the body that returns its expression, and a
    def's docstring and annotations are left out. Sub-expressions from the minimum
    compared size up are recorded with the statement each sits in.
    """

    def __init__(
        self, state: FileState, local: frozenset[str], statement: ast.stmt
    ) -> None:
        """Writes for `statement` of the file `state` walks; `local` is its names."""
        self.state = state
        self.local = local
        self.size = 0
        self.parts = [""]
        self._offset = 0
        self.refs: list[tuple[str, str]] = []
        self.subtrees: list[Subtree] = []
        self._root: ast.AST | None = None
        self._statements = [statement]
        self._scopes: list[tuple[ast.AST, dict[str, int]]] = []

    def _text(self, more: str) -> None:
        self.parts[-1] += more
        # Offsets are consumed by JavaScript String.slice, in UTF-16 code units.
        self._offset += (
            len(more) if more.isascii() else len(more.encode("utf-16-le")) // 2
        )

    def _ref(self, module: str, name: str) -> None:
        self.refs.append((module, name))
        self.parts.append("")
        self._offset = 0

    def _position(self) -> tuple[int, int]:
        return (len(self.parts) - 1, self._offset)

    def _local(self, name: str) -> str | None:
        for depth, (_, bindings) in enumerate(reversed(self._scopes)):
            if name in bindings:
                return f"${depth}:{bindings[name]}"
        return None

    def _module_file(self, dotted: str | None) -> str | None:
        """The repository file of a dotted module name."""
        if not dotted:
            return None
        return self.state.modules.find(dotted, self.state.place)

    def _name(self, node: ast.Name) -> None:
        if (local := self._local(node.id)) is not None:
            self._text(local)
            return
        # `__file__` and its kind are this file's own names: their values never match.
        if node.id in self.local or node.id in _MODULE_IDENTITY:
            self._ref("", node.id)
            return
        dotted = self.state.aliases.get(node.id)
        if dotted is None or self._module_file(dotted) is not None:
            self._text(dotted or node.id)
            return
        module, _, name = dotted.rpartition(".")
        file = self._module_file(module)
        if file is None:
            self._text(dotted)
        else:
            self._ref(file, name)

    def _fields(self, node: ast.AST) -> list[tuple[str, Value]]:
        fields: list[tuple[str, Value]] = [
            (field, value)
            for field, value in ast.iter_fields(node)
            if field not in {"ctx", "type_comment"}
        ]
        if isinstance(node, ast.Call):
            by_name = sorted(
                node.keywords, key=lambda item: (item.arg is None, item.arg or "")
            )
            keywords: list[ast.AST] = [*by_name]
            return [*fields[:-1], ("keywords", keywords)]
        keys = (
            [key for key in node.keys if isinstance(key, ast.Constant)]
            if isinstance(node, ast.Dict)
            else []
        )
        if isinstance(node, ast.Dict) and len(keys) == len(node.keys):
            entries = sorted(
                zip(keys, node.values, strict=True),
                key=lambda entry: repr(entry[0].value),
            )
            sorted_keys: list[ast.AST] = [key for key, _ in entries]
            sorted_values: list[ast.AST] = [value for _, value in entries]
            return [("keys", sorted_keys), ("values", sorted_values)]
        return fields

    def _generic(self, item: ast.AST) -> None:
        self._text(f"({type(item).__name__}")
        for field, value in self._fields(item):
            self._text(f" {field}=")
            # Defaults and the first iterable are evaluated in the enclosing scope.
            if (
                isinstance(item, ast.arguments) and field in {"defaults", "kw_defaults"}
            ) or (
                isinstance(item, ast.comprehension)
                and field == "iter"
                and self._scopes
                and isinstance(
                    scope := self._scopes[-1][0],
                    ast.ListComp | ast.SetComp | ast.DictComp | ast.GeneratorExp,
                )
                and scope.generators[0] is item
            ):
                current = self._scopes.pop()
                self.write(value)
                self._scopes.append(current)
            else:
                self.write(value)
        self._text(")")

    def _function(
        self, item: ast.FunctionDef | ast.AsyncFunctionDef | ast.Lambda
    ) -> None:
        """Writes a def or lambda; decorators belong to the enclosing scope."""
        self._text(f"(Function async={isinstance(item, ast.AsyncFunctionDef)}")
        if not isinstance(item, ast.Lambda) and item.decorator_list:
            decorators: list[ast.AST] = [*item.decorator_list]
            self._text(" decorators=")
            self.write(decorators)
        self._scopes.append((item, _bound_names(item)))
        self._text(" args=")
        self.write(item.args)
        self._text(" body=")
        if isinstance(item, ast.Lambda):
            self._text("[(Return value=")
            self.write(item.body)
            self._text("),]")
        else:
            body: list[ast.AST] = [*_without_docstring(item.body)]
            self.write(body)
        self._scopes.pop()
        self._text(")")

    def _node(self, item: ast.AST) -> None:
        self.size += 2 if isinstance(item, ast.Constant) else 1
        match item:
            case ast.Name():
                self._name(item)
            case ast.Constant():
                self._text(repr(item.value))
            case ast.arg():
                # Its annotation says nothing about what the function does.
                self._text(f"(arg arg={self._local(item.arg)})")
            case ast.FunctionDef() | ast.AsyncFunctionDef() | ast.Lambda():
                self._function(item)
            case ast.ListComp() | ast.SetComp() | ast.DictComp() | ast.GeneratorExp():
                self._scopes.append((item, _bound_names(item)))
                self._generic(item)
                self._scopes.pop()
            case ast.Attribute(value=value) if not (
                isinstance(value, ast.Name) and self._local(value.id) is not None
            ) and (file := self._module_file(self.state.resolve(value))):
                # `module.NAME` through `import module`: that module's own name.
                self._ref(file, item.attr)
            case _:
                self._generic(item)

    def write(self, item: Value) -> None:
        """Writes a node, a list of them, or a field's plain value."""
        if isinstance(item, list):
            self._text("[")
            for each in item:
                self.write(each)
                self._text(",")
            self._text("]")
            return
        if not isinstance(item, ast.AST):
            self._text(repr(item))
            return
        if self._root is None:
            self._root = item
        statement = isinstance(item, ast.stmt)
        if statement:
            self._statements.append(item)
        start, before = self._position(), self.size
        self._node(item)
        if item is not self._root and self.size - before >= self.state.min_shape_size:
            around = self._statements[-1]
            self.subtrees.append({
                "from": start,
                "to": self._position(),
                "line": (
                    item.lineno
                    if isinstance(item, ast.expr | ast.stmt | ast.arg | ast.keyword)
                    else around.lineno
                ),
                "span": statement_span(around),
                "extent": statement_extent(around),
            })
        if statement:
            self._statements.pop()


class Values(Rule):
    """MNT304 facts: the shape of each module-level constant and function.

    The orchestrator inlines the constants each shape refers to and compares the
    results. Shapes are written after the walk, once every import is known.
    """

    def __init__(self, state: FileState) -> None:
        """Waits for the module node."""
        super().__init__(state)
        self._module: ast.Module | None = None

    def visit_Module(self, node: ast.Module) -> None:
        """Remembers the module body."""
        self._module = node

    @override
    def finish(self) -> None:
        """Writes one record per compared declaration."""
        if self._module is None:
            return
        body = self._module.body
        local = frozenset(
            name for statement in body for name in defined_names(statement)
        )
        for statement in body:
            compared = _compared(statement)
            if compared is None:
                continue
            name, root, form = compared
            shape = _Shape(self.state, local, statement)
            shape.write(root)
            record: ValueRecord = {
                "kind": "value",
                "file": self.state.path,
                "line": statement.lineno,
                "span": statement_span(statement),
                "extent": statement_extent(statement),
                "name": name,
                "form": form,
                "size": shape.size,
                "parts": shape.parts,
                "refs": shape.refs,
                "subtrees": shape.subtrees,
            }
            self.state.records.append(record)


def _is_main_guard(statement: ast.stmt) -> bool:
    """`if __name__ == "__main__":`."""
    if not isinstance(statement, ast.If) or not isinstance(statement.test, ast.Compare):
        return False
    test = statement.test
    return (
        isinstance(test.left, ast.Name)
        and test.left.id == "__name__"
        and len(test.ops) == 1
        and isinstance(test.ops[0], ast.Eq)
        and len(test.comparators) == 1
        and isinstance(test.comparators[0], ast.Constant)
        and test.comparators[0].value == "__main__"
    )


def _is_entry_script(state: FileState, module: ast.Module) -> bool:
    """A module run as a program: `__main__.py`, a `#!` line, or a main guard."""
    return (
        state.shebang
        or state.path.rpartition("/")[2] == "__main__.py"
        or any(_is_main_guard(statement) for statement in module.body)
    )


class SmallModule(Rule):
    """Records a module whose body defines at most one distinct public name.

    The record points at the first statement defining that name, where its noqa goes
    (decision 36), or at the first statement when there is none. Entry scripts are
    not modules other code imports, so they are left out: `__main__.py`, a `#!` line,
    or a module-level `if __name__ == "__main__":`.
    """

    def visit_Module(self, node: ast.Module) -> None:
        """Reads the module body's definitions."""
        if _is_entry_script(self.state, node):
            return
        first: dict[str, ast.stmt] = {}
        for statement in node.body:
            for name in defined_names(statement):
                if not name.startswith("_"):
                    first.setdefault(name, statement)
                    if len(first) > 1:
                        return
        anchor = next(iter(first.values()), node.body[0] if node.body else None)
        record: ModuleRecord = {
            "kind": "module",
            "file": self.state.path,
            "line": 1 if anchor is None else anchor.lineno,
            "span": (1, 1) if anchor is None else statement_span(anchor),
            "names": list(first),
        }
        self.state.records.append(record)
