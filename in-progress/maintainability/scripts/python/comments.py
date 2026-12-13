"""Comment tokens: our noqa comments and type-suppression comments.

Only `tokenize` COMMENT tokens count, so `noqa` inside a string is ignored, and line
numbers come from the tokenizer, never from splitting the text (decision 35).
"""

import io
import re
import tokenize
from dataclasses import dataclass, field

from .records import NoqaRecord

_NOQA = re.compile(
    r"(?i:noqa)\s*:\s*(?P<codes>[A-Z]+[0-9]+(?:\s*,\s*[A-Z]+[0-9]+|\s+[A-Z]+[0-9]+)*)"
)
_CODE = re.compile(r"[A-Z]+[0-9]+")
# Another tool's directive after ours would stop that tool from reading it (r2, s5).
_DIRECTIVE = re.compile(
    r"#\s*(?:noqa\b|type\s*:|fmt\s*:|pyrefly\s*:|pyright\s*:|mypy\s*:|pylint\s*:"
    r"|ruff\s*:|isort\s*:|nosec\b|pragma\b)",
    re.IGNORECASE,
)
_TYPE_SUPPRESSION = re.compile(r"#\s*(?:type|pyrefly)\s*:\s*ignore\b")
_OPENING = frozenset({"(", "[", "{"})
_NOT_CODE = frozenset({
    tokenize.COMMENT,
    tokenize.NL,
    tokenize.NEWLINE,
    tokenize.INDENT,
    tokenize.DEDENT,
    tokenize.ENCODING,
    tokenize.ENDMARKER,
})


@dataclass(slots=True)
class Comments:
    """What the comments of one file say."""

    noqa: list[NoqaRecord] = field(default_factory=list[NoqaRecord])
    """Noqa comments naming MNT codes; `misplaced` when decision 17 does not accept
    the position, and then it suppresses nothing."""
    suppressions: list[tuple[int, int]] = field(default_factory=list[tuple[int, int]])
    """`# type: ignore` and `# pyrefly: ignore`: (comment line, line it covers)."""


def _noqa(path: str, text: str, line: int, *, placed: bool) -> list[NoqaRecord]:
    """Our noqa directives in one comment token."""
    found: list[NoqaRecord] = []
    for match in _NOQA.finditer(text):
        codes = [
            code
            for code in _CODE.findall(match.group("codes"))
            if code.startswith("MNT")
        ]
        if not codes:
            continue
        opens_segment = text[: match.start()].rstrip().endswith("#")
        last = _DIRECTIVE.search(text, match.end()) is None
        found.append({
            "kind": "noqa",
            "file": path,
            "line": line,
            "codes": codes,
            "misplaced": not (placed and opens_segment and last),
        })
    return found


def scan(path: str, source: bytes) -> Comments:
    """Reads every comment of a file that already parsed."""
    comments = Comments()
    waiting: list[int] = []
    last_code: tokenize.TokenInfo | None = None
    try:
        for token in tokenize.tokenize(io.BytesIO(source).readline):
            if token.type not in _NOT_CODE:
                comments.suppressions.extend((line, token.start[0]) for line in waiting)
                waiting.clear()
                last_code = token
                continue
            if token.type != tokenize.COMMENT:
                continue
            line = token.start[0]
            trailing = last_code is not None and last_code.end[0] == line
            # oxfmt moves `{ // noqa` to the next line; accept that spot in both
            # languages. The line above is code, so no next-line directive sits there.
            after_opening = (
                last_code is not None
                and last_code.string in _OPENING
                and last_code.end[0] == line - 1
            )
            comments.noqa.extend(
                _noqa(path, token.string, line, placed=trailing or after_opening)
            )
            if _TYPE_SUPPRESSION.search(token.string):
                if trailing:
                    comments.suppressions.append((line, line))
                else:
                    waiting.append(line)
    except tokenize.TokenError, SyntaxError:
        return Comments()
    return comments
