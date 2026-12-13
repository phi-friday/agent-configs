"""Module-level names: MNT301 declarations, MNT304 values and MNT104 small modules.

The orchestrator judges all three from these facts: which names need one owner,
which values share a shape, and whether a module is new (`--base`).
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
    from .records import DeclarationRecord, ModuleRecord, ValueRecord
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


def _constant(statement: ast.stmt) -> tuple[ast.Name, ast.expr] | None:
    """The name and value of a one-name module-level assignment that is not a lambda."""
    if isinstance(statement, ast.Assign) and len(statement.targets) == 1:
        target, value = statement.targets[0], statement.value
    elif isinstance(statement, ast.AnnAssign) and statement.value is not None:
        target, value = statement.target, statement.value
    else:
        return None
    if (
        not isinstance(target, ast.Name)
        or target.id.startswith("__")
        or isinstance(value, ast.Lambda)
    ):
        return None
    return target, value


class _Shape:
    """Writes a value's shape, leaving each module-level name it refers to as a ref.

    Node types and constant values are written, numbers by value (`2_147_483_647` is
    `2147483647`); call keywords and dict entries with constant keys are written in key
    order, which does not change what a field type or lookup table means.
    """

    def __init__(self, state: FileState, local: frozenset[str]) -> None:
        """Writes for the file `state` walks, whose module-level names are `local`."""
        self.state = state
        self.local = local
        self.size = 0
        self.parts = [""]
        self.refs: list[tuple[str, str]] = []

    def _text(self, more: str) -> None:
        self.parts[-1] += more

    def _ref(self, module: str, name: str) -> None:
        self.refs.append((module, name))
        self.parts.append("")

    def _module_file(self, dotted: str | None) -> str | None:
        """The repository file of a dotted module name."""
        if not dotted:
            return None
        return self.state.modules.find(dotted, self.state.place)

    def _name(self, node: ast.Name) -> None:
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
        self.size += 1
        if isinstance(item, ast.Name):
            self._name(item)
            return
        if isinstance(item, ast.Constant):
            self._text(repr(item.value))
            return
        if isinstance(item, ast.Attribute):
            file = self._module_file(self.state.resolve(item.value))
            if file is not None:
                # `module.NAME` through `import module`: that module's own name.
                self._ref(file, item.attr)
                return
        self._text(f"({type(item).__name__}")
        for field, value in self._fields(item):
            self._text(f" {field}=")
            self.write(value)
        self._text(")")


class Values(Rule):
    """MNT304 facts: the shape of each module-level constant's value.

    A constant is a one-name assignment whose value is not a lambda; dunders are
    left out. The orchestrator inlines the constants each shape refers to and
    compares the results. Shapes are written after the walk, once every import is
    known.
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
        """Writes one record per constant."""
        if self._module is None:
            return
        body = self._module.body
        local = frozenset(
            name for statement in body for name in defined_names(statement)
        )
        for statement in body:
            constant = _constant(statement)
            if constant is None:
                continue
            target, value = constant
            shape = _Shape(self.state, local)
            shape.write(value)
            record: ValueRecord = {
                "kind": "value",
                "file": self.state.path,
                "line": statement.lineno,
                "span": statement_span(statement),
                "extent": statement_extent(statement),
                "name": target.id,
                "size": shape.size,
                "parts": shape.parts,
                "refs": shape.refs,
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
