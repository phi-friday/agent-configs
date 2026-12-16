import { afterEach, describe, expect, test } from "bun:test";

import { findingsOf, gitInit, makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

const SITE = ".venv/lib/python3.15/site-packages";

/** A library package that keeps its values in a private module beside `__init__.py`. */
const LIBRARY = {
  ".gitignore": ".venv/\n",
  [`${SITE}/foolib/__init__.py`]: "",
  [`${SITE}/foolib/bar/__init__.py`]: "from ._values import FOO_KEY, parse\n",
  [`${SITE}/foolib/bar/_values.py`]: [
    '_SCHEME = "foo+bar://"',
    'FOO_KEY: str = "foo_bar_key"',
    'WORD = "response"',
    'SHORT = "a-b"',
    '__title__ = "foolib-dist"',
    "",
    "def parse(text: str) -> str:",
    "    return text.removeprefix(_SCHEME)",
    "",
  ].join("\n"),
};

describe("MNT203 copied-library-value", () => {
  test("a string or f-string text holding an imported library's constant fails", async () => {
    const findings = await findingsOf("MNT203", {
      ...LIBRARY,
      ".maintainability.toml": '[files]\ntests = ["tests/**"]\n',
      "app/marker.py": [
        "from foolib.bar import parse",
        "",
        'MARKER = "foo+bar://"',
        'URI = f"foo+bar://{parse}"',
        'KEY = "foo_bar_key"',
        'KIND = "response"',
        'NAME = "foolib-dist"',
        'SEPARATOR = "a-b"',
        "",
      ].join("\n"),
      "app/plain.py": 'SCHEME = "foo+bar://"\n',
      "tests/test_marker.py": 'from foolib.bar import parse\n\nEXPECTED = "foo+bar://"\n',
    });

    expect(findings).toEqual([
      [
        "app/marker.py",
        3,
        '"foo+bar://" copies _SCHEME from foolib.bar._values, which the library keeps ' +
          "private; derive the value from the library's public API, or say in a noqa why the " +
          "copy is safe",
      ],
      [
        "app/marker.py",
        4,
        '"foo+bar://" copies _SCHEME from foolib.bar._values, which the library keeps ' +
          "private; derive the value from the library's public API, or say in a noqa why the " +
          "copy is safe",
      ],
      [
        "app/marker.py",
        5,
        '"foo_bar_key" copies FOO_KEY from foolib.bar._values; import FOO_KEY so the value ' +
          "follows the library",
      ],
    ]);
  });

  test("a file reads the libraries of the project folder it is in", async () => {
    const nested = Object.fromEntries(
      Object.entries(LIBRARY).map(([path, text]) => [
        path === ".gitignore" ? path : `backend/${path}`,
        text,
      ])
    );
    const repo = await makeRepo({
      ...nested,
      ".gitignore": "**/.venv/\n",
      "backend/pyproject.toml": '[project]\nname = "foo"\n',
      "backend/app/marker.py": 'from foolib.bar import parse\n\nMARKER = "foo+bar://"\n',
      "tools/marker.py": 'from foolib.bar import parse\n\nMARKER = "foo+bar://"\n',
    });
    await gitInit(repo);

    const result = await runCheck(repo);

    expect(
      result.findings.filter(({ code }) => code === "MNT203").map(({ path, line }) => [path, line])
    ).toEqual([["backend/app/marker.py", 3]]);
  });
});
