import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, pythonWrapper, removeRepos, runCheckRaw } from "./repo.ts";

afterEach(removeRepos);

describe("check.ts output", () => {
  test("without --json, prints one line per finding and a count", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": "[max-lines]\nmax = 2\n",
      "app/helpers.py": `${pythonWrapper()}# end\n`,
    });

    const result = await runCheckRaw(repo, []);

    expect(result.exitCode).toBe(1);
    expect(result.stdout.split("\n")).toEqual([
      "app/helpers.py: MNT103 file has 3 lines, more than the max of 2; split it by responsibility",
      expect.stringMatching(/^app\/helpers\.py:1: MNT401 /u),
      "Found 2 findings.",
      "",
    ]);
  });

  test("a clean repository passes with exit 0", async () => {
    const repo = await makeRepo({ "app/values.py": "LIMIT = 1\n" });

    const result = await runCheckRaw(repo, []);

    expect(result).toEqual({ exitCode: 0, stdout: "All checks passed!\n", stderr: "" });
  });

  test("--whole-files without --base fails with exit 2", async () => {
    const repo = await makeRepo({ "app/values.py": "LIMIT = 1\n" });

    const result = await runCheckRaw(repo, ["--whole-files"]);

    expect(result).toEqual({
      exitCode: 2,
      stdout: "",
      stderr: "maintainability: --whole-files needs --base\n",
    });
  });

  test("an unknown option fails with exit 2 and no report", async () => {
    const repo = await makeRepo({ "app/values.py": "LIMIT = 1\n" });

    const result = await runCheckRaw(repo, ["--json", "--bogus"]);

    expect(result).toEqual({
      exitCode: 2,
      stdout: "",
      stderr: expect.stringContaining("--bogus"),
    });
  });
});
