"""MNT304 duplicate-shape facts: each compared declaration's shape and the copies in it.

Shapes are written so that equal values compare equal; which shapes repeat across
modules is the orchestrator's to know.
"""

import ast
from typing import TYPE_CHECKING, override

from .walker import (
    TEXT_MATCHES,
    TYPE_GUARDS,
    Rule,
    Value,
    defined_names,
    statement_extent,
    statement_span,
    without_docstring,
)

if TYPE_CHECKING:
    from .records import Body, Form, Subtree, ValueRecord
    from .walker import FileState


# Marks around each literal value, as the orchestrator's `LITERAL_START` and
# `LITERAL_END` (engines.ts): MNT304 compares functions with their literal values left
# out. `repr` escapes control characters, so neither occurs inside a literal's text.
_LITERAL_START = "\x01"
_LITERAL_END = "\x02"
# Marks around a compared function's reads of its own parameters and of fixed values,
# as the orchestrator's `PARAMETER_START` to `FIXED_END` (engines.ts). Each
# wraps the text as written: without the marks the shape is what it was.
_PARAMETER_START = "\x03"
_PARAMETER_END = "\x04"
_FIXED_START = "\x05"
_FIXED_END = "\x06"
# The start of a ref's name where the name is structure, as the orchestrator's
# `KEY_REF`: it writes the value in without literal marks.
_KEY_REF = "key:"

# Names whose value is the module itself: one expression over them differs per file.
_MODULE_IDENTITY = frozenset({
    "__file__",
    "__loader__",
    "__name__",
    "__package__",
    "__path__",
    "__spec__",
})
# Declarations MNT304 compares as functions: `def`, `async def` and lambda values.
_AnyFunction = ast.FunctionDef | ast.AsyncFunctionDef | ast.Lambda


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
    form: Form = "function" if isinstance(root, _AnyFunction) else "value"
    return name, root, form


def _is_plain(node: ast.expr | None) -> bool:
    """A name, constant or attribute read, or a call, f-string, collection or choice.

    A choice is `a if test else b` of plain parts. `None` is a `**` entry's missing key.
    """
    match node:
        case None | ast.Name() | ast.Constant():
            parts: list[ast.expr | None] = []
        case ast.Attribute(value=value) | ast.Starred(value=value):
            parts = [value]
        case ast.FormattedValue(value=value, format_spec=spec):
            parts = [value, spec]
        case ast.Subscript(value=value, slice=index):
            parts = [value, index]
        case ast.IfExp(test=test, body=body, orelse=orelse):
            parts = [test, body, orelse]
        case ast.Call(func=func, args=args, keywords=keywords):
            parts = [func, *args, *(keyword.value for keyword in keywords)]
        case ast.Dict(keys=keys, values=values):
            parts = [*keys, *values]
        case (
            ast.JoinedStr(values=items)
            | ast.List(elts=items)
            | ast.Tuple(elts=items)
            | ast.Set(elts=items)
        ):
            parts = [*items]
        case _:
            return False
    return all(_is_plain(part) for part in parts)


def _body_expression(function: _AnyFunction) -> tuple[ast.expr | None, bool]:
    """The one expression the whole body is (awaited or not), and if it is returned."""
    if isinstance(function, ast.Lambda):
        return function.body, True
    body = without_docstring(function.body)
    if len(body) != 1 or not isinstance(body[0], ast.Return | ast.Expr):
        return None, False
    value = body[0].value
    if isinstance(value, ast.Await):
        value = value.value
    return value, isinstance(body[0], ast.Return)


def _forwards(function: _AnyFunction) -> bool:
    """Whether the whole body is one call of plain parts (`_is_plain`).

    `click(screen.get_by_role("button", name="Open"))` is one.
    """
    value, _ = _body_expression(function)
    return isinstance(value, ast.Call) and _is_plain(value)


def _returns_data(function: _AnyFunction) -> bool:
    """Whether it takes no parameters and returns plain data (`_is_plain`).

    `def foo(): return {"name": "foo", "scopes": ("read",)}` is data as a function.
    """
    value, returns = _body_expression(function)
    return (
        returns
        and value is not None
        and not _parameters(function.args)
        and _is_plain(value)
    )


def _parameters(args: ast.arguments) -> set[str]:
    """The names of a function's parameters."""
    every = (*args.posonlyargs, *args.args, *args.kwonlyargs, args.vararg, args.kwarg)
    return {each.arg for each in every if each is not None}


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


class _Shape:
    """Writes a shape, leaving each module-level name it refers to as a ref.

    Node types and constant values are written, numbers by value (`2_147_483_647` is
    `2147483647`), each value between the literal marks. A constant that is structure
    is written bare, and a module-level name there is a key ref: a dict key, a
    subscript, a case a parameter is tested for (`==`, `startswith`, `endswith`,
    `case`) and what that case returns, and anything in a decorator, which names
    the key the function is registered under. Call keywords and dict entries with
    constant keys are written in key order, which does not change what a field type
    or lookup table means. A parameter or local is a numbered placeholder, so
    `lambda name: name.strip()` and `lambda value: value.strip()` read the same. A
    function is one function whether it is a `def` or a lambda: a lambda is the body
    that returns its expression, and a def's docstring and annotations are left
    out. Sub-expressions from the minimum compared size up are recorded with the
    statement each sits in.
    """

    def __init__(
        self,
        state: FileState,
        local: frozenset[str],
        statement: ast.stmt,
        function: _AnyFunction | None,
    ) -> None:
        """Writes for `statement` of the file `state` walks; `local` is its names.

        `function` is the compared function, whose parameters and fixed values are
        marked.
        """
        self.state = state
        self.local = local
        self.size = 0
        self.parts = [""]
        self._offset = 0
        self.refs: list[tuple[str, str]] = []
        self.subtrees: list[Subtree] = []
        self.body: Body | None = None
        self.parameters: dict[str, str] = {}
        self.fixed: list[str] = []
        self._compared = function
        self._parents = (
            {}
            if function is None
            else {
                id(child): parent
                for parent in ast.walk(function)
                for child in ast.iter_child_nodes(parent)
            }
        )
        self._root: ast.AST | None = None
        self._statements = [statement]
        self._scopes: list[tuple[ast.AST, dict[str, int]]] = []
        # Constants and names that are structure rather than values, by `id`.
        self._keys: set[int] = set()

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

    def _refer(self, node: ast.AST, module: str, name: str) -> None:
        """A ref, marked as a key where it is structure (a key, a case)."""
        self._ref(module, f"{_KEY_REF}{name}" if id(node) in self._keys else name)

    def _position(self) -> tuple[int, int]:
        return (len(self.parts) - 1, self._offset)

    def _local(self, name: str) -> str | None:
        for depth, (_, bindings) in enumerate(reversed(self._scopes)):
            if name in bindings:
                return f"${depth}:{bindings[name]}"
        return None

    def _scope_of(self, name: str) -> ast.AST | None:
        """The innermost function or comprehension that binds `name`."""
        for scope, bindings in reversed(self._scopes):
            if name in bindings:
                return scope
        return None

    def _module_file(self, dotted: str | None) -> str | None:
        """The repository file of a dotted module name."""
        if not dotted:
            return None
        return self.state.modules.find(dotted, self.state.place)

    def _name(self, node: ast.Name) -> None:
        if (local := self._local(node.id)) is not None:
            function = self._compared
            if (
                function is not None
                and self._scope_of(node.id) is function
                and node.id in _parameters(function.args)
            ):
                self.parameters[local.rpartition(":")[2]] = node.id
                local = f"{_PARAMETER_START}{local}{_PARAMETER_END}"
            self._text(local)
            return
        # `__file__` and its kind are this file's own names: their values never match.
        if node.id in self.local or node.id in _MODULE_IDENTITY:
            self._refer(node, "", node.id)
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
            self._refer(node, file, name)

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

    def _reads_parameter(self, node: ast.expr) -> bool:
        """Whether `node` is a parameter of its function, or a property of one."""
        while isinstance(node, ast.Attribute):
            node = node.value
        if not isinstance(node, ast.Name):
            return False
        scope = self._scope_of(node.id)
        return isinstance(scope, _AnyFunction) and node.id in _parameters(scope.args)

    def _is_fixed(self, node: ast.expr | None) -> bool:
        """A constant or module-level name, or an attribute or f-string of them."""
        match node:
            case ast.Constant():
                return True
            case ast.Name(id=name):
                return self._local(name) is None
            case ast.Attribute(value=value) | ast.FormattedValue(value=value):
                return self._is_fixed(value)
            case ast.JoinedStr(values=items):
                return all(self._is_fixed(each) for each in items)
            case _:
                return False

    def _is_callee(self, node: ast.AST) -> bool:
        """Whether `node` is what a call calls: `Kind.parse` in `Kind.parse(x)`."""
        parent = self._parents.get(id(node))
        return isinstance(parent, ast.Call) and parent.func is node

    def _inside_fixed(self, node: ast.AST) -> bool:
        """Whether `node` is part of a larger fixed value.

        `Kind` in `Kind.LOCAL`, or `ROOT` in `f"{ROOT}/foo"`; `Kind.LOCAL` in
        `Kind.LOCAL.lower()` is read whole.
        """
        match self._parents.get(id(node)):
            case ast.Attribute(value=value) as parent if value is node:
                return not self._is_callee(parent)
            case ast.FormattedValue() as parent:
                return self._inside_fixed(parent)
            case ast.JoinedStr() as parent:
                return self._is_fixed(parent)
            case _:
                return False

    def _marks_fixed(self, node: ast.AST) -> bool:
        """Whether `node` is a fixed value of the compared function, which is marked.

        A module-level or builtin name, or an attribute or f-string of them, read
        whole; not a callee or a key. A constant has its own marks.
        """
        return (
            self._compared is not None
            and isinstance(node, ast.expr)
            and not isinstance(node, ast.Constant | ast.FormattedValue)
            and id(node) not in self._keys
            and self._is_fixed(node)
            and not self._is_callee(node)
            and not self._inside_fixed(node)
        )

    def _is_case(self, test: ast.expr) -> bool:
        """Whether `test` checks a parameter against a fixed value: `state == "foo"`."""
        if isinstance(test, ast.Call):
            return (
                isinstance(test.func, ast.Attribute)
                and test.func.attr in TEXT_MATCHES
                and any(self._is_fixed(arg) for arg in test.args)
                and self._reads_parameter(test.func.value)
            )
        if not isinstance(test, ast.Compare) or not all(
            isinstance(op, ast.Eq | ast.NotEq) for op in test.ops
        ):
            return False
        sides = (test.left, *test.comparators)
        return any(self._is_fixed(side) for side in sides) and any(
            self._reads_parameter(side) for side in sides
        )

    def _note_fixed(self, nodes: list[ast.expr | None]) -> None:
        """Records each fixed node of `nodes`, and all inside it, as structure."""
        self._keys.update(
            id(inner)
            for node in nodes
            if node is not None and self._is_fixed(node)
            for inner in ast.walk(node)
        )

    def _note_keys(self, item: ast.AST) -> None:
        """Records the constants and names of `item` that are structure, not values.

        A case and what it returns are a key and an entry of a table.
        """
        entries: list[ast.expr | None] = []
        match item:
            case ast.Dict(keys=keys):
                entries = [*keys]
            case ast.Subscript(slice=key):
                entries = [key]
            case ast.Compare(left=left, comparators=comparators) if self._is_case(item):
                entries = [left, *comparators]
            case ast.Call(args=args) if self._is_case(item):
                entries = [*args]
            case ast.IfExp(test=test, body=body, orelse=orelse) if self._is_case(test):
                entries = [body, orelse]
            case ast.If(test=test, body=body, orelse=orelse) if self._is_case(test):
                entries = [
                    each.value
                    for each in (*body, *orelse)
                    if isinstance(each, ast.Return)
                ]
            case ast.Match(subject=subject, cases=cases) if self._reads_parameter(
                subject
            ):
                entries = [
                    *(
                        node.value
                        for case in cases
                        for node in ast.walk(case.pattern)
                        if isinstance(node, ast.MatchValue)
                    ),
                    *(
                        each.value
                        for case in cases
                        for each in case.body
                        if isinstance(each, ast.Return)
                    ),
                ]
            case _:
                pass
        self._note_fixed(entries)

    def _generic(self, item: ast.AST) -> None:
        self._note_keys(item)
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

    def _function(self, item: _AnyFunction) -> None:
        """Writes a def or lambda; decorators belong to the enclosing scope."""
        self._text(f"(Function async={isinstance(item, ast.AsyncFunctionDef)}")
        if not isinstance(item, ast.Lambda) and item.decorator_list:
            decorators: list[ast.AST] = [*item.decorator_list]
            self._keys.update(
                id(node) for decorator in decorators for node in ast.walk(decorator)
            )
            self._text(" decorators=")
            self.write(decorators)
        self._scopes.append((item, _bound_names(item)))
        self._text(" args=")
        self.write(item.args)
        self._text(" body=")
        start = self._position()
        if isinstance(item, ast.Lambda):
            self._text("[(Return value=")
            self.write(item.body)
            self._text("),]")
        else:
            body: list[ast.AST] = [*without_docstring(item.body)]
            self.write(body)
        if item is self._compared:
            self.body = {"from": start, "to": self._position()}
        self._scopes.pop()
        self._text(")")

    def _node(self, item: ast.AST) -> None:
        self.size += 2 if isinstance(item, ast.Constant) else 1
        match item:
            case ast.Name():
                self._name(item)
            case ast.Constant():
                text = repr(item.value)
                self._text(
                    text
                    if id(item) in self._keys
                    else f"{_LITERAL_START}{text}{_LITERAL_END}"
                )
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
                self._refer(item, file, item.attr)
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
        fixed = self._marks_fixed(item)
        if fixed:
            self._text(_FIXED_START)
            self.fixed.append(ast.unparse(item))
        self._node(item)
        if fixed:
            self._text(_FIXED_END)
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


class Values(Rule):  # noqa: MNT104, MNT105 -- one rule's visitor; run.py lists each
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
            function = root if isinstance(root, _AnyFunction) else None
            shape = _Shape(self.state, local, statement, function)
            shape.write(root)
            returns = (
                None if isinstance(function, ast.Lambda | None) else function.returns
            )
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
                "guard": isinstance(returns, ast.Subscript)
                and self.state.resolve(returns.value) in TYPE_GUARDS,
                "table": function is not None and _returns_data(function),
                "forwards": function is not None and _forwards(function),
                "body": shape.body,
                "parameters": shape.parameters,
                "fixed": shape.fixed,
            }
            self.state.records.append(record)
