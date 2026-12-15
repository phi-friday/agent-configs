"""MNT401 thin-wrapper and its exemptions."""

from textwrap import dedent
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .conftest import Engine


def test_forwarding_a_call_reading_an_attribute_or_comparing_fails(
    engine: Engine,
) -> None:
    source = '''\
        class Users:
            def __init__(self, store: dict[int, str]) -> None:
                self.store = store

            def find(self, user_id: int) -> str | None:
                """Finds a user."""
                return self.store.get(user_id)

            async def fetch(self, user_id: int) -> str | None:
                return await self.load(user_id)

            def size(self) -> int:
                return self.store.size

            def same(self, other: object) -> bool:
                return self.store == other
    '''

    findings = engine.findings({"app/users.py": dedent(source)})

    assert [line for _, _, line in findings] == [5, 9, 12, 15]


def test_a_function_whose_call_passes_a_value_it_does_not_take_is_not_reported(
    engine: Engine,
) -> None:
    source = """\
        from functools import partial

        from app.bar import DECODER, make_foo, send

        BAR_ID = "root"
        ID_LENGTH = 8


        def first_foo(extra: dict[str, str]) -> dict[str, str]:
            return make_foo(BAR_ID, "user", "hello", extra)


        def short_id(value: str) -> str:
            return value.ljust(ID_LENGTH)


        assistant_foo = partial(make_foo, BAR_ID, "assistant")


        def send_to(target: str, *texts: str) -> None:
            return send(target, *texts)


        def decode(data: bytes) -> str:
            return DECODER.decode(data)
    """

    findings = engine.findings({"app/foo.py": dedent(source)})

    assert [line for _, _, line in findings] == [20, 24]


def test_returning_its_own_argument_fails_even_as_a_depends_provider(
    engine: Engine,
) -> None:
    source = """\
        from fastapi import Depends


        def current(token: str) -> str:
            return token


        def route(user: str = Depends(current)) -> str:
            name = user.strip()
            return name.title()
    """

    findings = engine.findings({"app/deps.py": dedent(source)})

    assert findings == [("MNT401", "app/deps.py", 4)]


def test_dunders_factories_decorated_protocol_members_and_providers_pass(
    engine: Engine,
) -> None:
    source = """\
        from typing import Protocol

        from fastapi import Depends


        class Reader(Protocol):
            def read(self, key: str) -> str:
                return self.lookup(key)


        class Model:
            def __len__(self) -> int:
                return self.count()

            @classmethod
            def from_text(cls, text: str) -> 'Model':
                return cls(text)

            @classmethod
            def build(cls, text: str) -> 'Model':
                return cls(text)

            @property
            def name(self) -> str:
                return self.text


        def provider(model: Model) -> int:
            return model.count()


        def route(count: int = Depends(provider)) -> int:
            total = count + 1
            return total
    """

    assert engine.findings({"app/model.py": dedent(source)}) == []


def test_type_guards_pass_because_narrowing_needs_a_function(engine: Engine) -> None:
    source = """\
        from typing import TypeGuard, TypeIs

        import typing_extensions

        CODES = {"MNT001": "unused-noqa"}


        def is_code(value: str) -> TypeIs[str]:
            return value in CODES


        def is_codes(value: list[object]) -> TypeGuard[list[str]]:
            return all(value)


        def is_name(value: object) -> typing_extensions.TypeIs[str]:
            return isinstance(value, str)


        def has_code(value: str) -> bool:
            return value in CODES
    """

    findings = engine.findings({"app/codes.py": dedent(source)})

    assert [line for _, _, line in findings] == [20]


def test_a_local_function_only_passed_by_reference_twice_or_more_passes(
    engine: Engine,
) -> None:
    source = """\
        import atexit
        import logging
        import threading


        def watch(event: threading.Event) -> None:
            def on_exit() -> None:
                return event.set()

            atexit.register(on_exit)
            atexit.unregister(on_exit)


        def _flush() -> None:
            return logging.shutdown()


        atexit.register(_flush)
        atexit.unregister(_flush)


        def _once() -> None:
            return logging.shutdown()


        atexit.register(_once)


        def _called() -> None:
            return logging.shutdown()


        atexit.register(_called)
        atexit.unregister(_called)
        _called()


        def public() -> None:
            return logging.shutdown()


        atexit.register(public)
        atexit.unregister(public)
    """

    findings = engine.findings({"app/hooks.py": dedent(source)})

    assert findings == [
        ("MNT401", "app/hooks.py", 22),
        ("MNT401", "app/hooks.py", 29),
        ("MNT401", "app/hooks.py", 38),
    ]
