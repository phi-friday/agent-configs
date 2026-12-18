"""Release eligibility and transport at the PyPI boundary."""

import gzip
import json
from datetime import UTC, datetime
from io import BytesIO
lazy from urllib.request import Request

import pytest
from deps import releases
from deps.project import Config


def test_policy_resolves_package_exemptions_and_overrides() -> None:
    """패키지별 false/기간 값이 전역 컷오프보다 우선하고, 이름은 정규화해 비교합니다."""
    policy = releases.load_cutoff_policy({
        "exclude-newer": "2026-10-19T00:00:00Z",
        "exclude-newer-package": {
            "Pydantic_AI_Slim": False,
            "ruff": "2026-10-21T00:00:00Z",
        },
    })

    assert policy.resolve("pydantic-ai-slim") == (None, "exempt")
    assert policy.resolve("ruff") == (datetime(2026, 10, 21, tzinfo=UTC), "package")
    assert policy.resolve("fastapi") == (datetime(2026, 10, 19, tzinfo=UTC), "global")
    assert releases.load_cutoff_policy({}).resolve("fastapi") == (None, "none")


@pytest.mark.parametrize(
    ("value", "error"), [(3, TypeError), (True, TypeError), ("nonsense", ValueError)]
)
def test_policy_rejects_invalid_package_values(
    value: int | str, error: type[Exception]
) -> None:
    """패키지별 값은 날짜·기간 문자열 또는 false 만 허용합니다."""
    content = f"[tool.uv.exclude-newer-package]\nfoo = {json.dumps(value)}\n"
    with pytest.raises(error, match="exclude-newer-package"):
        Config.parse(content)


@pytest.mark.parametrize("compressed", [False, True])
def test_pypi_accepts_plain_and_gzip_metadata(
    monkeypatch: pytest.MonkeyPatch, *, compressed: bool
) -> None:
    payload = b'{"releases":{"1.1":[{}],"2.0rc1":[{}],"3.0":[{"yanked":true}]}}'

    class Response(BytesIO):
        def __init__(self) -> None:
            super().__init__(gzip.compress(payload) if compressed else payload)
            self.headers = {"Content-Encoding": "gzip" if compressed else "identity"}

    def serve(request: Request, timeout: float) -> Response:
        assert timeout > 0
        assert request.get_header("Accept-encoding") == "gzip"
        return Response()

    monkeypatch.setattr(releases, "urlopen", serve)
    assert releases.get_latest_version("sample", None) == {"version": "1.1"}
