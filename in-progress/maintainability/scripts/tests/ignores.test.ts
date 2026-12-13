import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, pythonWrapper, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

const CONFIG = ".maintainability.toml";
const THIN_WRAPPER = pythonWrapper();

describe("per-file-ignores", () => {
  test("drop file-level and statement findings for matching files", async () => {
    const repo = await makeRepo({
      [CONFIG]: [
        "[max-lines]",
        "max = 2",
        "[per-file-ignores]",
        '"app/generated/**" = ["MNT103", "MNT401"]',
        "",
      ].join("\n"),
      "app/generated/client.py": `${THIN_WRAPPER}# generated\n`,
      "app/long.py": "A = 1\nB = 2\nC = 3\n",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT103", "app/long.py"],
    ]);
  });

  test("entries that suppress nothing fail with MNT001 on the config", async () => {
    const repo = await makeRepo({
      [CONFIG]: [
        "[rules]",
        'ignore = ["MNT401"]',
        "[per-file-ignores]",
        '"app/**" = ["MNT103", "MNT401", "MNT104"]',
        '"nothing/**" = ["MNT301"]',
        "",
      ].join("\n"),
      "app/short.py": "A = 1\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT001",
        path: CONFIG,
        message: 'per-file-ignores "app/**": MNT103 suppresses nothing; remove it',
      },
      {
        code: "MNT001",
        path: CONFIG,
        message: 'per-file-ignores "app/**": MNT401 names a rule the config turns off; remove it',
      },
      {
        code: "MNT001",
        path: CONFIG,
        message: 'per-file-ignores "nothing/**" matches no file; remove it',
      },
    ]);
  });

  test("apply before noqa, and may drop noqa problems", async () => {
    const repo = await makeRepo({
      [CONFIG]: [
        "[per-file-ignores]",
        '"app/**" = ["MNT401"]',
        '"app/legacy/**" = ["MNT001"]',
        "",
      ].join("\n"),
      "app/wrapped.py": THIN_WRAPPER.replace(":\n", ":  # noqa: MNT401 -- kept for callers\n"),
      "app/legacy/old.py": "A = 1  # noqa: MNT999\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT001",
        path: "app/wrapped.py",
        line: 1,
        message: "noqa: MNT401 suppresses nothing on this statement; remove it",
      },
    ]);
  });
});
