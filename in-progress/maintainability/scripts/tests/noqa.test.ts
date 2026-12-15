import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, pythonCast, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

// Where a noqa may sit is a pytest test of the engine (scripts/python/tests/test_comments.py).
// These check how check.ts applies the comments it reads.
describe("noqa matching", () => {
  test("a trailing noqa with the finding's code suppresses it", async () => {
    const repo = await makeRepo({
      "app/value.py": pythonCast("  # noqa: MNT501 -- the literal is an int"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  test("a noqa on any line of a statement a formatter split still suppresses it", async () => {
    const repo = await makeRepo({
      "app/value.py": [
        "from typing import cast",
        "",
        "VALUE = cast(",
        "    int,",
        "    1,",
        ")  # noqa: MNT501 -- the literal is an int",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("a noqa on its own line suppresses nothing and fails with MNT004", async () => {
    const repo = await makeRepo({
      "app/value.py": [
        "from typing import cast",
        "",
        "# noqa: MNT501 -- the literal is an int",
        "VALUE = cast(int, 1)",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT004", 3],
      ["MNT501", 4],
    ]);
  });

  test("a noqa that suppresses nothing fails with MNT001", async () => {
    const repo = await makeRepo({
      "app/value.py": "VALUE = 1  # noqa: MNT501 -- left over\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT001",
        path: "app/value.py",
        line: 1,
        message: expect.stringContaining("MNT501"),
      },
    ]);
  });

  test("a noqa in a function's body says which line takes the function's noqa", async () => {
    const repo = await makeRepo({
      "app/helpers.py": [
        "def wrap(value: list[int]) -> int:",
        "    return len(value)  # noqa: MNT401 -- reason",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line, message }) => [code, line, message])).toEqual([
      ["MNT401", 1, expect.stringMatching(/^wrap\(\) /u)],
      [
        "MNT001",
        2,
        "noqa: MNT401 sits in the body of the statement reported on line 1; move it to the " +
          "end of line 1",
      ],
    ]);
  });

  test("a noqa naming an unknown MNT code fails with MNT001", async () => {
    const repo = await makeRepo({
      "app/value.py": pythonCast("  # noqa: MNT501, MNT999 -- the literal is an int"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT001",
        path: "app/value.py",
        line: 3,
        message: expect.stringContaining("MNT999"),
      },
    ]);
  });

  test("a noqa for a rule the config turns off is MNT001", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[rules]\nignore = ["MNT501"]\n',
      "app/value.py": pythonCast("  # noqa: MNT501 -- the literal is an int"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT001",
        path: "app/value.py",
        line: 3,
        message: expect.stringContaining("turns off"),
      },
    ]);
  });

  test("ignoring MNT001 drops unused noqa codes and unused per-file-ignores entries", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[rules]",
        'ignore = ["MNT001"]',
        "[per-file-ignores]",
        '"app/value.py" = ["MNT103"]',
        "",
      ].join("\n"),
      "app/value.py": "VALUE = 1  # noqa: MNT501 -- left over\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  test("ignoring MNT004 drops the misplaced-noqa finding but not what it failed to suppress", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[rules]\nignore = ["MNT004"]\n',
      "app/value.py": [
        "from typing import cast",
        "",
        "# noqa: MNT501 -- the literal is an int",
        "VALUE = cast(int, 1)",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([["MNT501", 4]]);
  });
});
