import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

const EMPTY_TS = "export {};\n";

/**
 * Runs check.ts on empty TS modules.
 * @param code The rule to keep.
 * @param paths Module paths to create.
 * @returns What that rule reported.
 */
async function checkTs(
  code: string,
  paths: readonly string[]
): Promise<{ path: string; message: string }[]> {
  const repo = await makeRepo(Object.fromEntries(paths.map(path => [path, EMPTY_TS])));
  const result = await runCheck(repo);
  return result.findings
    .filter(finding => finding.code === code)
    .map(({ path, message }) => ({ path, message }));
}

describe("MNT101 shared-prefix (typescript)", () => {
  test("reports every sibling module that shares a leading segment with another", async () => {
    expect(
      await checkTs("MNT101", [
        "src/foo/bar/detail-client.ts",
        "src/foo/bar/detail-model.ts",
        "src/foo/bar/detail-model.test.ts",
        "src/foo/bar/handler.ts",
      ])
    ).toEqual(
      ["detail-client.ts", "detail-model.test.ts", "detail-model.ts"].map(name => ({
        path: `src/foo/bar/${name}`,
        message:
          'Sibling modules detail-client, detail-model share the prefix "detail-"; ' +
          "move them into a package named for their shared leading segments.",
      }))
    );
  });

  test("counts a sibling folder as a unit; a folder and a module of one name are one", async () => {
    expect(
      await checkTs("MNT101", [
        "src/app/baz-command.ts",
        "src/app/baz-tools/index.ts",
        "src/app/baz-tools/tools.ts",
        "src/app/foo.ts",
        "src/app/foo/list.ts",
        "src/app/view.ts",
      ])
    ).toEqual([
      {
        path: "src/app/baz-command.ts",
        message:
          'Sibling modules baz-command, baz-tools/ share the prefix "baz-"; ' +
          "move them into a package named for their shared leading segments.",
      },
    ]);
  });

  test("groups modules that share several leading segments by their first", async () => {
    expect(
      (
        await checkTs("MNT101", ["src/shared/foo-bar-target.ts", "src/shared/foo-bar-web-url.ts"])
      ).map(({ path }) => path)
    ).toEqual(["src/shared/foo-bar-target.ts", "src/shared/foo-bar-web-url.ts"]);
  });

  test("counts a module and its colocated test as one unit", async () => {
    expect(
      await checkTs("MNT101", [
        "src/view/client.ts",
        "src/view/client.test.ts",
        "src/view/foo-bar.ts",
        "src/view/foo-bar.spec.ts",
        "src/view/model.ts",
      ])
    ).toEqual([]);
  });

  test("leaves the index entry point and declaration files out of prefix groups", async () => {
    expect(
      await checkTs("MNT101", [
        "src/index.ts",
        "src/index-map.ts",
        "src/text-asset.d.ts",
        "src/text-model.ts",
      ])
    ).toEqual([]);
  });

  test("checks .mjs modules alongside .ts modules", async () => {
    expect(
      (
        await checkTs("MNT101", [
          "scripts/lint/plugin.mjs",
          "scripts/lint/plugin.test.ts",
          "scripts/lint/plugin-rules.mjs",
        ])
      ).map(({ path }) => path)
    ).toEqual([
      "scripts/lint/plugin-rules.mjs",
      "scripts/lint/plugin.mjs",
      "scripts/lint/plugin.test.ts",
    ]);
  });
});

describe("MNT101 group size by path ([[shared-prefix]])", () => {
  /**
   * Runs check.ts on empty TS modules with a config.
   * @param config The `.maintainability.toml` lines.
   * @param paths Module paths to create.
   * @returns The paths MNT101 reported.
   */
  async function reported(config: readonly string[], paths: readonly string[]): Promise<string[]> {
    const repo = await makeRepo({
      ".maintainability.toml": [...config, ""].join("\n"),
      ...Object.fromEntries(paths.map(path => [path, EMPTY_TS])),
    });
    const result = await runCheck(repo);
    return result.findings.filter(({ code }) => code === "MNT101").map(({ path }) => path);
  }

  test("an entry sets how many siblings its files need before they are reported", async () => {
    expect(
      await reported(
        ["[[shared-prefix]]", 'files = ["src/**"]', "min-siblings = 3"],
        [
          "src/app/detail-header.ts",
          "src/app/detail-body.ts",
          "src/app/message-list.ts",
          "src/app/message-item.ts",
          "src/app/message-input.ts",
        ]
      )
    ).toEqual(["src/app/message-input.ts", "src/app/message-item.ts", "src/app/message-list.ts"]);
  });

  test("files no entry matches keep the default of two siblings", async () => {
    expect(
      await reported(
        ["[[shared-prefix]]", 'files = ["src/**"]', "min-siblings = 3"],
        ["src/view.ts", "lib/detail-client.ts", "lib/detail-model.ts"]
      )
    ).toEqual(["lib/detail-client.ts", "lib/detail-model.ts"]);
  });

  test("a later entry wins over an earlier one for the same files", async () => {
    expect(
      await reported(
        [
          "[[shared-prefix]]",
          'files = ["**"]',
          "min-siblings = 5",
          "[[shared-prefix]]",
          'files = ["lib/**"]',
          "min-siblings = 2",
        ],
        [
          "src/detail-client.ts",
          "src/detail-model.ts",
          "lib/detail-client.ts",
          "lib/detail-model.ts",
        ]
      )
    ).toEqual(["lib/detail-client.ts", "lib/detail-model.ts"]);
  });
});

describe("MNT102 stutter (typescript)", () => {
  test("rejects a module named after its directory", async () => {
    expect(await checkTs("MNT102", ["src/baz/tag/tag.ts"])).toEqual([
      {
        path: "src/baz/tag/tag.ts",
        message:
          'Module "tag" repeats its package name "tag"; ' +
          "name it by its role or responsibility inside the package.",
      },
    ]);
  });

  test("rejects a module and its test that start with the directory name", async () => {
    expect(
      (await checkTs("MNT102", ["src/foo/bar/bar-model.ts", "src/foo/bar/bar-model.test.ts"])).map(
        ({ path }) => path
      )
    ).toEqual(["src/foo/bar/bar-model.test.ts", "src/foo/bar/bar-model.ts"]);
  });

  test("accepts role and responsibility names inside a package", async () => {
    expect(
      await checkTs("MNT102", [
        "src/baz/tag/group.ts",
        "src/foo/bar/model.ts",
        "src/foo/bar/model.test.ts",
        "src/foo/bar/policy-client.ts",
        "src/foo/bar/checklist.ts",
      ])
    ).toEqual([]);
  });
});

describe("MNT101 and MNT102 (python)", () => {
  test("snake_case siblings group by their first word; tests join their module", async () => {
    const repo = await makeRepo({
      "app/users_model.py": "",
      "app/users_router.py": "",
      "app/test_users_model.py": "",
      "app/users_router_test.py": "",
      "app/_cache.py": "",
      "app/cache_store.py": "",
      "app/__init__.py": "",
      "app/__main__.py": "",
      "app/init_db.py": "",
      "app/main_menu.py": "",
      "app/conftest.py": "",
      "app/versions/0001_init.py": "",
      "app/versions/0002_users.py": "",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT101", "app/_cache.py"],
      ["MNT101", "app/cache_store.py"],
      ["MNT101", "app/test_users_model.py"],
      ["MNT101", "app/users_model.py"],
      ["MNT101", "app/users_router.py"],
      ["MNT101", "app/users_router_test.py"],
    ]);
    expect(result.findings.at(-1)?.message).toBe(
      'Sibling modules users_model, users_router share the prefix "users_"; ' +
        "move them into a package named for their shared leading segments."
    );
  });

  test("a module or test named after its package stutters", async () => {
    const repo = await makeRepo({
      "app/users/users.py": "",
      "app/users/users_service.py": "",
      "tests/users/test_users_api.py": "",
      "app/users/service.py": "",
    });

    const result = await runCheck(repo);

    expect(result.findings.filter(({ code }) => code === "MNT102").map(({ path }) => path)).toEqual(
      ["app/users/users.py", "app/users/users_service.py", "tests/users/test_users_api.py"]
    );
  });
});

describe("MNT103 max-lines", () => {
  test("a module longer than [max-lines] max fails", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": "[max-lines]\nmax = 3\n",
      "app/long.py": "A = 1\nB = 2\nC = 3\nD = 4\n",
      "app/short.py": "E = 1\nF = 2\nG = 3\n",
      "src/long.ts": "export const h = 1;\nexport const i = 2;\nexport const j = 3;\nexport {};\n",
      "notes/long.md": "1\n2\n3\n4\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT103",
        path: "app/long.py",
        message: "file has 4 lines, more than the max of 3; split it by responsibility",
      },
      {
        code: "MNT103",
        path: "src/long.ts",
        message: "file has 4 lines, more than the max of 3; split it by responsibility",
      },
    ]);
  });

  test("the default max is 1000 lines", async () => {
    const lines = (name: string, count: number): string =>
      Array.from({ length: count }, (_, index) => `${name}_${index} = ${index}\n`).join("");
    const repo = await makeRepo({
      "app/big.py": lines("BIG", 1001),
      "app/edge.py": lines("EDGE", 1000),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT103", "app/big.py"],
    ]);
  });
});
