import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, pythonCast, pythonWrapper, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

// Rule details are pytest tests of the engine (scripts/python/tests/). These check that
// check.ts runs the engine on the pinned Python and applies the config to its findings.

describe("python engine through check.ts", () => {
  test("a file that does not parse fails with MNT003 at the parser's line", async () => {
    const repo = await makeRepo({
      "app/broken.py": "def ok():\n    return 1\n\n\ndef broken(:\n    pass\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      { code: "MNT003", path: "app/broken.py", line: 5, message: expect.any(String) },
    ]);
    expect(result.exitCode).toBe(1);
  });

  test("3.15 syntax parses, because the engine runs on the pinned Python", async () => {
    const repo = await makeRepo({ "app/lazy.py": "lazy import json\n\nVALUE = json\n" });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });
});

describe("rule selection", () => {
  const CAST = pythonCast();

  test("[rules] ignore turns a default rule off", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[rules]\nignore = ["MNT501"]\n',
      "app/value.py": CAST,
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("[rules] select replaces the defaults", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[rules]\nselect = ["MNT003"]\n',
      "app/value.py": CAST,
      "app/broken.py": "def broken(:\n",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT003", "app/broken.py"],
    ]);
  });

  test("files matched by [files] tests are exempt from placement rules", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[files]\ntests = ["tests/**"]\n',
      "tests/helpers.py": pythonWrapper("measure"),
      "app/helpers.py": pythonWrapper(),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT401", "app/helpers.py"],
    ]);
  });
});

describe("checked files", () => {
  test("[files] include and exclude choose the files rules report on", async () => {
    const broken = "def broken(:\n    pass\n";
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[files]",
        'include = ["app/**", "lib/**"]',
        'exclude = ["**/generated/**"]',
        "",
      ].join("\n"),
      "app/broken.py": broken,
      "app/generated/broken.py": broken,
      "lib/broken.py": broken,
      "vendor/broken.py": broken,
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT003", "app/broken.py"],
      ["MNT003", "lib/broken.py"],
    ]);
  });
});
