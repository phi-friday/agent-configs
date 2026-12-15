import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

/** Every declaration kind MNT301 checks. */
const DECLARATION_KINDS = [
  "RESPONSE_LIMIT = 10",
  "RetryPolicy = dict",
  "is_record = lambda value: isinstance(value, dict)",
  "",
  "",
  "def contains_secret(text: str) -> bool:",
  "    return len(text) > RESPONSE_LIMIT",
  "",
  "",
  "type Target = dict[str, str]",
  "",
  "",
  "class Registry:",
  "    pass",
  "",
].join("\n");

describe("MNT301 duplicate-declaration (python)", () => {
  test("rejects every checked declaration kind declared in two modules", async () => {
    const repo = await makeRepo({
      "app/first.py": DECLARATION_KINDS,
      "app/second.py": DECLARATION_KINDS,
    });

    const result = await runCheck(repo);

    expect(result.findings.filter(({ path }) => path === "app/first.py")).toEqual(
      (
        [
          [1, "RESPONSE_LIMIT"],
          [2, "RetryPolicy"],
          [3, "is_record"],
          [6, "contains_secret"],
          [10, "Target"],
          [13, "Registry"],
        ] satisfies [number, string][]
      ).map(([line, name]) => ({
        code: "MNT301",
        path: "app/first.py",
        line,
        message:
          `${name} is also declared at module level in app/second.py; ` +
          "import it from one owning module, or rename it to state its distinct meaning; " +
          "search the repository for the new name first.",
      }))
    );
    expect(result.findings.filter(({ path }) => path === "app/second.py")).toHaveLength(6);
  });

  test("leaves snake_case values and nested declarations to their modules", async () => {
    const source = [
      "settings = {'retries': 3}",
      "",
      "",
      "def wrap() -> int:",
      "    LIMIT = 1",
      "",
      "    def inner() -> int:",
      "        return LIMIT",
      "",
      "    return inner() + settings['retries']",
      "",
    ].join("\n");
    const repo = await makeRepo({ "app/first.py": source, "app/second.py": source });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT301", "app/first.py", 4],
      ["MNT301", "app/second.py", 4],
    ]);
  });

  test("checks tests too, and a checked name sees plain bindings elsewhere", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[files]\ntests = ["tests/**"]\n',
      "tests/test_view.py": 'TOKEN = "token"\nSEED = 1\n',
      "tests/test_edit.py": 'TOKEN = "token"\nSTEP = 2\n',
      "app/log.py": "def logger() -> None:\n    pass\n",
      "app/views.py": "import logging\n\nlogger = logging.getLogger(__name__)\n",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ path, message }) => [path, message.split(";")[0]])).toEqual([
      ["app/log.py", "logger is also declared at module level in app/views.py"],
      ["tests/test_edit.py", "TOKEN is also declared at module level in tests/test_view.py"],
      ["tests/test_view.py", "TOKEN is also declared at module level in tests/test_edit.py"],
    ]);
  });

  test("a program that never imports another may repeat its names (python)", async () => {
    const helper = (index: number): string =>
      [
        "from app.foo import FOO_SUFFIXES",
        "",
        "",
        "def sample(name: str) -> str:",
        `    return name + FOO_SUFFIXES[${index}]`,
        "",
      ].join("\n");
    const repo = await makeRepo({
      "app/foo.py": 'FOO_SUFFIXES = (".foo", ".bar")\n',
      "app/tests/test_foo.py": helper(0),
      "app/tests/test_bar.py": helper(1),
      "tools/cli/run.py": 'ARGUMENTS = ("--foo",)\n',
      "tools/cli/test_run.py": [
        "from tools.cli.run import ARGUMENTS",
        "",
        "",
        "def sample() -> list[str]:",
        '    return [*ARGUMENTS, "--bar"]',
        "",
      ].join("\n"),
    });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ code, path, message }) => [code, path, message.split(";")[0]])).toEqual([
      [
        "MNT301",
        "app/tests/test_bar.py",
        "sample is also declared at module level in app/tests/test_foo.py",
      ],
      [
        "MNT301",
        "app/tests/test_foo.py",
        "sample is also declared at module level in app/tests/test_bar.py",
      ],
    ]);
  });

  test("names one finding per name and module, on its first declaration", async () => {
    const overloads = [
      "from typing import overload",
      "",
      "",
      "@overload",
      "def parse(value: int) -> int: ...",
      "@overload",
      "def parse(value: str) -> str: ...",
      "def parse(value: int | str) -> int | str:",
      "    return value * 2",
      "",
    ].join("\n");
    const repo = await makeRepo({
      "app/first.py": overloads,
      "app/second.py": "def parse(value: str) -> str:\n    return value * 2\n",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT301", "app/first.py", 5],
      ["MNT301", "app/second.py", 1],
    ]);
  });
});

/** Every declaration kind MNT301 checks in TypeScript. */
const TYPESCRIPT_DECLARATION_KINDS = [
  "const RESPONSE_LIMIT = 10;",
  "let RETRY_COUNT = 1;",
  "function containsSecret(text: string): boolean {",
  "  return text.length > RESPONSE_LIMIT + RETRY_COUNT;",
  "}",
  "const isRecord = (value: unknown): boolean => typeof value === 'object';",
  "const isText = function (value: unknown): boolean {",
  "  return typeof value === 'string';",
  "};",
  "type Target = { url: string };",
  "interface Reader { read(): string }",
  "class Registry {}",
  "enum Mode { Read }",
  "const TargetSchema = { parse: (value: unknown): unknown => value };",
  "export { containsSecret, isRecord, isText, Mode, Registry, RESPONSE_LIMIT, RETRY_COUNT, TargetSchema };",
  "export type { Reader, Target };",
  "",
].join("\n");

describe("MNT301 duplicate-declaration in TypeScript", () => {
  test("rejects every checked declaration kind declared in two modules", async () => {
    const repo = await makeRepo({
      "src/first.ts": TYPESCRIPT_DECLARATION_KINDS,
      "src/second.ts": TYPESCRIPT_DECLARATION_KINDS,
    });

    const { findings } = await runCheck(repo);

    expect(findings.filter(({ path }) => path === "src/first.ts")).toEqual(
      (
        [
          [1, "RESPONSE_LIMIT"],
          [2, "RETRY_COUNT"],
          [3, "containsSecret"],
          [6, "isRecord"],
          [7, "isText"],
          [10, "Target"],
          [11, "Reader"],
          [12, "Registry"],
          [13, "Mode"],
          [14, "TargetSchema"],
        ] satisfies [number, string][]
      ).map(([line, name]) => ({
        code: "MNT301",
        path: "src/first.ts",
        line,
        message:
          `${name} is also declared at module level in src/second.ts; ` +
          "import it from one owning module, or rename it to state its distinct meaning; " +
          "search the repository for the new name first.",
      }))
    );
    expect(findings.filter(({ path }) => path === "src/second.ts")).toHaveLength(10);
  });

  test("leaves snake_case value bindings and nested declarations to their modules", async () => {
    const source = [
      "const temporary_paths: string[] = [];",
      "const settings = { retries: 3 };",
      "function wrap(): number {",
      "  const LIMIT = 1;",
      "  function inner(): number {",
      "    return LIMIT;",
      "  }",
      "  return inner() + temporary_paths.length + settings.retries;",
      "}",
      "export { wrap as first };",
      "",
    ].join("\n");
    const repo = await makeRepo({
      "src/first.ts": source,
      "src/second.ts": source.replace("wrap as first", "wrap as second"),
    });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT301", "src/first.ts", 3],
      ["MNT301", "src/second.ts", 3],
    ]);
  });

  test("checks tests and scripts and skips declaration files", async () => {
    const repo = await makeRepo({
      "src/view/client.test.ts": 'const PAT = "token";\nexport { PAT };\n',
      "src/edit/client.test.ts": 'const PAT = "token";\nexport { PAT };\n',
      "scripts/lint/plugin.mjs": "function readPolicy() {}\nexport { readPolicy };\n",
      "src/policy.ts": "function readPolicy(): void {}\nexport { readPolicy };\n",
      "src/text-asset.d.ts": "type TextAsset = string;\n",
      "src/asset.ts": "type TextAsset = string;\nexport type { TextAsset };\n",
    });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ path, message }) => [path, message.split(";")[0]])).toEqual([
      ["scripts/lint/plugin.mjs", "readPolicy is also declared at module level in src/policy.ts"],
      [
        "src/edit/client.test.ts",
        "PAT is also declared at module level in src/view/client.test.ts",
      ],
      ["src/policy.ts", "readPolicy is also declared at module level in scripts/lint/plugin.mjs"],
      [
        "src/view/client.test.ts",
        "PAT is also declared at module level in src/edit/client.test.ts",
      ],
    ]);
  });

  test("exported, ambient and asserted function declarations count too", async () => {
    const source = [
      "export const parse = ((value: string): number => Number(value)) as (value: string) => number;",
      "export declare function load(): void;",
      "export function save(): void {}",
      "",
    ].join("\n");
    const repo = await makeRepo({ "src/first.ts": source, "src/second.ts": source });

    const { findings } = await runCheck(repo);

    expect(
      findings
        .filter(({ path }) => path === "src/first.ts")
        .map(({ code, line, message }) => [code, line, message.split(" ")[0]])
    ).toEqual([
      ["MNT301", 1, "parse"],
      ["MNT301", 2, "load"],
      ["MNT301", 3, "save"],
    ]);
  });

  test("a noqa in the body of an exported declaration does not cover its header", async () => {
    const shared = [
      "export function shared(): number {",
      "  const total = 1; // noqa: MNT301 -- a body comment covers its own statement",
      "  return total;",
      "}",
      "",
    ].join("\n");
    const repo = await makeRepo({ "src/first.ts": shared, "src/second.ts": shared });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT301", "src/first.ts", 1],
      ["MNT001", "src/first.ts", 2],
      ["MNT301", "src/second.ts", 1],
      ["MNT001", "src/second.ts", 2],
    ]);
  });

  test("Python and TypeScript names live in separate namespaces", async () => {
    const repo = await makeRepo({
      "app/config.py": "class Config:\n    pass\n",
      "src/config.ts": "export interface Config {\n  name: string;\n}\n",
    });

    const { findings } = await runCheck(repo);

    expect(findings).toEqual([]);
  });

  test("two modules that one file imports are one program, even when they import nothing", async () => {
    const repo = await makeRepo({
      "src/limits.ts": "export const LIMIT = 10;\n",
      "src/sizes.ts": "export const LIMIT = 20;\n",
      "src/main.ts": [
        'import { LIMIT as COUNT } from "./limits.ts";',
        'import { LIMIT as SIZE } from "./sizes.ts";',
        "export const TOTAL = COUNT + SIZE;",
        "",
      ].join("\n"),
      "tools/cli/run.ts": "export const LIMIT = 30;\n",
      "tools/cli/main.ts": 'import { LIMIT } from "./run.ts";\nexport const RUNS = LIMIT;\n',
    });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ code, path, message }) => [code, path, message.split(";")[0]])).toEqual([
      ["MNT301", "src/limits.ts", "LIMIT is also declared at module level in src/sizes.ts"],
      ["MNT301", "src/sizes.ts", "LIMIT is also declared at module level in src/limits.ts"],
    ]);
  });

  test("a program that never imports another may repeat its names, even when their build files share a module", async () => {
    const repo = await makeRepo({
      "shared/version.ts": 'export const VERSION = "foo";\n',
      "vite.config.ts": [
        'import { FOO_SUFFIXES } from "./src/foo.ts";',
        'import { VERSION } from "./shared/version.ts";',
        "export default { define: { FOO_SUFFIXES, VERSION } };",
        "",
      ].join("\n"),
      "tools/cli/build.ts": [
        'import { VERSION } from "../../shared/version.ts";',
        'import { ARGUMENTS } from "./run.ts";',
        "export const BUILD = [VERSION, ...ARGUMENTS];",
        "",
      ].join("\n"),
      "src/foo.ts": 'export const FOO_SUFFIXES = [".foo", ".bar"];\n',
      "src/foo.test.ts": [
        'import { FOO_SUFFIXES } from "./foo.ts";',
        "const sample = (name: string): string => `${name}${FOO_SUFFIXES[0] ?? ''}`;",
        'test("foos", () => expect(sample("a")).toBe("a.foo"));',
        "",
      ].join("\n"),
      "src/bar.test.ts": [
        'import { FOO_SUFFIXES } from "./foo.ts";',
        "const sample = (name: string): string => `${name}${FOO_SUFFIXES[1] ?? ''}`;",
        'test("bars", () => expect(sample("a")).toBe("a.bar"));',
        "",
      ].join("\n"),
      "tools/cli/run.ts": 'export const ARGUMENTS = ["--foo"];\n',
      "tools/cli/run.test.ts": [
        'import { ARGUMENTS } from "./run.ts";',
        "const sample = (): string[] => [...ARGUMENTS, '--bar'];",
        'test("runs", () => expect(sample()).toHaveLength(2));',
        "",
      ].join("\n"),
    });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ code, path, message }) => [code, path, message.split(";")[0]])).toEqual([
      ["MNT301", "src/bar.test.ts", "sample is also declared at module level in src/foo.test.ts"],
      ["MNT301", "src/foo.test.ts", "sample is also declared at module level in src/bar.test.ts"],
    ]);
  });
});

describe("MNT301 entry points", () => {
  test("main in entry scripts passes; main in two library modules fails", async () => {
    const entry =
      "def main() -> int:\n    return 0\n\n\nif __name__ == '__main__':\n    raise SystemExit(main())\n";
    const library = "def main() -> int:\n    return 0\n";
    const script =
      "#!/usr/bin/env bun\nfunction main(): number {\n  return 0;\n}\nprocess.exit(main());\n";
    const guarded =
      "export function main(): number {\n  return 0;\n}\nif (import.meta.main) {\n  process.exit(main());\n}\n";
    const repo = await makeRepo({
      "app/worker/entry.py": entry,
      "app/native/worker.py": entry,
      "app/one.py": library,
      "app/two.py": library,
      "scripts/publish.ts": script,
      "scripts/install.ts": guarded,
      "scripts/setup.ts": guarded,
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT301", "app/one.py"],
      ["MNT301", "app/two.py"],
    ]);
  });
});
