import { afterEach, describe, expect, test } from "bun:test";
import node_path from "node:path";

import { gitInit, makeRepo, pythonWrapper, removeRepos, runCheck, runCheckRaw } from "./repo.ts";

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

  test("paths report only the findings in files under them, relative to where it runs", async () => {
    const repo = await makeRepo({
      "app/foo/one.py": pythonWrapper("first"),
      "app/foo/two.py": pythonWrapper("second"),
      "app/bar/three.py": pythonWrapper("third"),
    });
    await gitInit(repo);

    const [fromRoot, fromFolder] = await Promise.all([
      runCheck(repo, ["app/foo/two.py", "app/bar"]),
      runCheck(node_path.join(repo, "app", "foo"), ["one.py"]),
    ]);

    expect(fromRoot.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT401", "app/bar/three.py"],
      ["MNT401", "app/foo/two.py"],
    ]);
    expect(fromFolder.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT401", "app/foo/one.py"],
    ]);
  });

  test("a path that does not exist fails with exit 2", async () => {
    const repo = await makeRepo({ "app/values.py": "LIMIT = 1\n" });

    const result = await runCheckRaw(repo, ["app/missing"]);

    expect(result).toEqual({
      exitCode: 2,
      stdout: "",
      stderr: "maintainability: app/missing does not exist\n",
    });
  });

  test("a path above the repository fails with exit 2", async () => {
    const repo = await makeRepo({ "app/values.py": "LIMIT = 1\n" });
    await gitInit(repo);

    const result = await runCheckRaw(repo, [".."]);

    expect(result).toEqual({
      exitCode: 2,
      stdout: "",
      stderr: "maintainability: .. is outside the repository\n",
    });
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
