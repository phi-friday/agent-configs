"""The runner: only the requested rules run."""

from typing import TYPE_CHECKING

from .conftest import CAST

if TYPE_CHECKING:
    from .conftest import Engine


def test_rules_whose_code_is_not_requested_do_not_run(engine: Engine) -> None:
    assert engine.findings({"app/value.py": f"{CAST}\n"}, codes={"MNT003"}) == []
