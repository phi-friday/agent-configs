import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

/** A router rule: only routers and the composition root may import routers. */
const ROUTER_CONFIG = [
  "[files]",
  'tests = ["backend/tests/**"]',
  "",
  "[layers.router]",
  'files = ["backend/foo/routers/**"]',
  "",
  "[layer-boundary]",
  "unlayered-can-import = []",
  'composition-roots = ["backend/foo/main.py"]',
  "",
].join("\n");

describe("MNT201 layer-boundary (python)", () => {
  test("modules outside the router layer may not import it", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": ROUTER_CONFIG,
      "ruff.toml": 'src = ["backend"]\n',
      "backend/foo/__init__.py": "",
      "backend/foo/routers/__init__.py": "",
      "backend/foo/routers/users.py": "ROUTER = 1\nNAMES = ('a', 'b')\n",
      "backend/foo/routers/admin.py": "from foo.routers.users import ROUTER\n\nADMIN = ROUTER\n",
      "backend/foo/services/__init__.py": "",
      "backend/foo/services/users.py": [
        "from foo.routers.users import ROUTER",
        "from ..routers import users",
        "import json",
        "",
        "VALUES = (ROUTER, users, json)",
        "",
      ].join("\n"),
      "backend/foo/main.py": "from foo.routers import users\n\nAPP = users\n",
      "backend/tests/test_users.py": "from foo.routers.users import ROUTER\n\nCASE = ROUTER\n",
      "scripts/seed.py": "from foo.routers.users import NAMES\n\nSEED = NAMES\n",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT201", "backend/foo/services/users.py", 1],
      ["MNT201", "backend/foo/services/users.py", 2],
      ["MNT201", "scripts/seed.py", 1],
    ]);
    expect(result.findings[0]?.message).toContain("router");
  });

  test("imports resolve through ruff src globs", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[layers.lib]",
        'files = ["libs/**"]',
        "[layer-boundary]",
        "unlayered-can-import = []",
        "",
      ].join("\n"),
      "ruff.toml": 'src = ["libs/*"]\n',
      "libs/shared/helpers.py": "VALUE = 1\nOTHER = 2\n",
      "tools/run.py": "import helpers\n\nRESULT = helpers\n",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT201", "tools/run.py", 1],
    ]);
  });

  test("a file matched by two layers is a config error", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[layers.router]",
        'files = ["app/**"]',
        "[layers.model]",
        'files = ["app/models/**"]',
        "",
      ].join("\n"),
      "app/models/user.py": "USER = 1\nNAME = 2\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT002",
        path: ".maintainability.toml",
        message: expect.stringContaining("app/models/user.py"),
      },
    ]);
  });
});

// Layer-direction cases of a TypeScript CLI, with its layers written as the skill's config.
const LAYERS = [
  ["group", ["group", "command", "handler", "client", "model", "failure", "renderer", "input"]],
  ["command", ["command", "handler", "failure", "renderer", "input", "client", "model"]],
  ["handler", ["handler", "client", "model"]],
  ["client", ["client", "model"]],
  ["model", ["model"]],
  ["failure", ["failure", "model"]],
  ["renderer", ["renderer", "model"]],
  ["input", ["input", "model"]],
] as const;

/**
 * The CLI's layer config.
 * @param compositionRoots `[layer-boundary] composition-roots`.
 * @returns The config file text.
 */
function layerConfig(compositionRoots: readonly string[]): string {
  return [
    "[files]",
    'tests = ["**/*.test.{ts,mts,js,mjs}"]',
    "",
    ...LAYERS.flatMap(([name, canImport]) => [
      `[layers.${name}]`,
      `files = ["**/{*-${name},${name}}.{ts,mts,js,mjs}"]`,
      `can-import = [${canImport.map(layer => `"${layer}"`).join(", ")}]`,
      "",
    ]),
    "[layers.fixtures]",
    'files = ["**/{*-fixtures,fixtures}.{ts,mts,js,mjs}"]',
    "",
    "[layer-boundary]",
    'unlayered-can-import = ["client", "model"]',
    `composition-roots = [${compositionRoots.map(root => `"${root}"`).join(", ")}]`,
    "",
  ].join("\n");
}

/** One module per layer, so every layer's glob matches a file. */
const ROLE_MODULE_FILES: Readonly<Record<string, string>> = {
  "package.json": '{ "imports": { "#src/*": "./src/*", "#scripts/*": "./scripts/*" } }\n',
  "src/feature/group.ts": "export {};\n",
  "src/feature/list/command.ts": "export {};\n",
  "src/feature/handler.ts": "export {};\n",
  "src/feature/client.ts": "export {};\n",
  "src/feature/model.ts": "export {};\n",
  "src/feature/failure.ts": "export {};\n",
  "src/feature/renderer.ts": "export {};\n",
  "src/feature/input.ts": "export {};\n",
  "src/feature/fixtures.ts": "export {};\n",
  "src/feature/text.ts": "export {};\n",
  "src/feature/role.test.ts": "export {};\n",
};

async function lintLayers(
  files: Readonly<Record<string, string>>,
  compositionRoots: readonly string[] = []
): Promise<{ file: string; line: number | undefined; message: string }[]> {
  const repo = await makeRepo({
    ".maintainability.toml": layerConfig(compositionRoots),
    ...ROLE_MODULE_FILES,
    ...files,
  });
  const { findings } = await runCheck(repo);
  // A config that matches nothing stops the run; then "no MNT201" would prove nothing.
  expect(findings.filter(({ code }) => code === "MNT002")).toEqual([]);
  return findings
    .filter(({ code }) => code === "MNT201")
    .map(({ path, line, message }) => ({ file: path, line, message }));
}

function importLines(...specifiers: readonly string[]): string {
  return `${specifiers.map(specifier => `import "${specifier}";`).join("\n")}\n`;
}

describe("MNT201 layer-boundary in TypeScript", () => {
  test("accepts every allowed edge, same-role imports, and command imports of clients", async () => {
    expect(
      await lintLayers({
        "src/feature/group.ts": importLines(
          "./list/command.ts",
          "./handler.ts",
          "./renderer.ts",
          "./input.ts",
          "./other-group.ts"
        ),
        "src/feature/other-group.ts": "export {};\n",
        "src/feature/scaffold-command.ts": "export {};\n",
        "src/feature/list/command.ts": importLines(
          "#src/feature/handler.ts",
          "#src/feature/failure.ts",
          "#src/feature/renderer.ts",
          "#src/feature/input.ts",
          "#src/feature/client.ts",
          "#src/feature/model.ts",
          "#src/feature/scaffold-command.ts"
        ),
        "src/feature/other-handler.ts": importLines("./handler.ts", "./client.ts", "./model.ts"),
        "src/feature/policy-client.ts": importLines("./client.ts", "./model.ts"),
        "src/feature/other-failure.ts": importLines("./failure.ts", "./model.ts"),
        "src/feature/renderer.ts": importLines("./model.ts", "./text.ts"),
        "src/feature/input.ts": importLines("./model.ts"),
        "src/feature/other-model.ts": importLines("./model.ts"),
      })
    ).toEqual([]);
  });

  test("rejects a type-only import of a handler from a model", async () => {
    expect(
      await lintLayers({
        "src/feature/detail-model.ts": 'import type { Result } from "./handler.ts";\n',
      })
    ).toEqual([
      {
        file: "src/feature/detail-model.ts",
        line: 1,
        message:
          'A model module must not import the handler module "src/feature/handler.ts"; ' +
          "it may import layers model",
      },
    ]);
  });

  test("rejects a failure state type imported by a client", async () => {
    expect(
      (
        await lintLayers({
          "src/feature/release-client.ts": 'import type { Failure } from "./failure.ts";\n',
        })
      ).map(({ message }) => message)
    ).toEqual([
      'A client module must not import the failure module "src/feature/failure.ts"; ' +
        "it may import layers client, model",
    ]);
  });

  test("checks re-exports and string-literal dynamic imports but not computed ones", async () => {
    expect(
      (
        await lintLayers({
          "src/feature/view-model.ts": [
            'export { run } from "./handler.ts";',
            'export * from "./failure.ts";',
            'const handler_module = import("./handler.ts");',
            "const failure_module = import(`./failure.ts`);",
            'const module_name = "./handler.ts";',
            "const computed_module = import(module_name);",
            'type Run = typeof import("./handler.ts").run;',
            "export { computed_module, failure_module, handler_module };",
            "export type { Run };",
            "",
          ].join("\n"),
        })
      ).map(({ line }) => line)
    ).toEqual([1, 2, 3, 4, 7]);
  });

  test("resolves #src, #scripts, and relative specifiers and ignores package and built-in imports", async () => {
    expect(
      (
        await lintLayers({
          "src/feature/nested/detail-model.ts": importLines(
            "#src/feature/handler.ts",
            "../handler.ts",
            "./handler-text.ts",
            "zod",
            "node:path",
            "#package-metadata"
          ),
          "scripts/tool/rule.mjs": importLines("#scripts/tool/fixtures.ts"),
          "scripts/tool/fixtures.ts": "export {};\n",
        })
      ).map(({ file, line, message }) => [file, line, message.split(";")[0]])
    ).toEqual([
      [
        "scripts/tool/rule.mjs",
        1,
        'A module outside every layer must not import the fixtures module "scripts/tool/fixtures.ts"',
      ],
      [
        "src/feature/nested/detail-model.ts",
        1,
        'A model module must not import the handler module "src/feature/handler.ts"',
      ],
      [
        "src/feature/nested/detail-model.ts",
        2,
        'A model module must not import the handler module "src/feature/handler.ts"',
      ],
    ]);
  });

  test("limits role-less modules to client, model, and role-less imports", async () => {
    expect(
      (
        await lintLayers({
          "src/feature/target.ts": importLines(
            "./client.ts",
            "./model.ts",
            "./text.ts",
            "./handler.ts",
            "./failure.ts",
            "./list/command.ts",
            "./group.ts"
          ),
          "src/feature/web-url-model.ts": importLines("./target.ts"),
        })
      ).map(({ file, line }) => [file, line])
    ).toEqual([
      ["src/feature/target.ts", 4],
      ["src/feature/target.ts", 5],
      ["src/feature/target.ts", 6],
      ["src/feature/target.ts", 7],
    ]);
  });

  test("lets only test and fixtures modules import a fixtures module", async () => {
    expect(
      (
        await lintLayers({
          "src/feature/detail-model.ts": importLines("./fixtures.ts"),
          "src/feature/handler.test.ts": importLines("./fixtures.ts", "./group.ts"),
          "src/feature/server-fixtures.ts": importLines("./fixtures.ts", "./handler.ts"),
        })
      ).map(({ file, line }) => [file, line])
    ).toEqual([["src/feature/detail-model.ts", 1]]);
  });

  test("exempts only the configured composition roots", async () => {
    expect(
      (
        await lintLayers(
          {
            "src/index.ts": importLines("#src/cli/tree.ts", "#src/feature/group.ts"),
            "src/cli/tree.ts": importLines("#src/feature/group.ts"),
            "src/cli/runner.ts": importLines("#src/feature/renderer.ts"),
            "src/cli/help.ts": importLines("#src/feature/group.ts"),
          },
          ["src/index.ts", "src/cli/tree.ts", "src/cli/runner.ts"]
        )
      ).map(({ file }) => file)
    ).toEqual(["src/cli/help.ts"]);
  });
});
