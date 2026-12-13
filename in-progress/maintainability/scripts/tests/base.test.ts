import { afterEach, describe, expect, test } from "bun:test";

import {
  committedRepo,
  git,
  gitCommit,
  pythonWrapper,
  removeRepos,
  runCheck,
  runCheckRaw,
  writeFiles,
} from "./repo.ts";

afterEach(removeRepos);

/**
 * A committed repository where `app/old.py` then changes its second wrapper.
 * @returns The repository root.
 */
async function changedRepo(): Promise<string> {
  const repo = await committedRepo({
    "app/old.py": `${pythonWrapper("first")}\n\n${pythonWrapper("second")}`,
  });
  await writeFiles(repo, {
    "app/old.py": `${pythonWrapper("first")}\n\n${pythonWrapper("second", "items")}`,
    "app/new.py": `${pythonWrapper("third")}\n\n${pythonWrapper("fourth")}`,
  });
  return repo;
}

describe("--base", () => {
  test("reports only findings on lines changed since the base, and new files whole", async () => {
    const repo = await changedRepo();

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT401", "app/new.py", 1],
      ["MNT401", "app/new.py", 5],
      ["MNT401", "app/old.py", 5],
    ]);
  });

  test("--whole-files reports every finding in a changed file", async () => {
    const repo = await changedRepo();

    const result = await runCheck(repo, ["--base", "HEAD", "--whole-files"]);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT401", "app/new.py", 1],
      ["MNT401", "app/new.py", 5],
      ["MNT401", "app/old.py", 1],
      ["MNT401", "app/old.py", 5],
    ]);
  });

  test("a moved file reports its unchanged lines too", async () => {
    const body = [
      pythonWrapper("first"),
      pythonWrapper("second"),
      pythonWrapper("third"),
      pythonWrapper("fourth"),
    ];
    const repo = await committedRepo({ "app/old.py": body.join("\n\n") });
    await git(repo, "mv", "app/old.py", "app/moved.py");
    await writeFiles(repo, {
      "app/moved.py": [...body.slice(0, 3), pythonWrapper("fourth", "items")].join("\n\n"),
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT401", "app/moved.py", 1],
      ["MNT401", "app/moved.py", 5],
      ["MNT401", "app/moved.py", 9],
      ["MNT401", "app/moved.py", 13],
    ]);
  });

  test("file-level findings show when their file changed", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": "[max-lines]\nmax = 2\n",
      "app/kept.py": "A = 1\nB = 2\nC = 3\n",
      "app/edited.py": "D = 1\nE = 2\nF = 3\n",
    });
    await writeFiles(repo, { "app/edited.py": "D = 1\nE = 2\nF = 4\n" });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT103", "app/edited.py"],
    ]);
  });

  test("without a revision, the base is the merge-base with main", async () => {
    const repo = await committedRepo({ "app/old.py": pythonWrapper("first") });
    await git(repo, "switch", "--quiet", "--create", "feature");
    await writeFiles(repo, {
      "app/old.py": `${pythonWrapper("first")}\n\n${pythonWrapper("second")}`,
    });
    await gitCommit(repo);

    const result = await runCheck(repo, ["--base"]);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT401", "app/old.py", 5],
    ]);
  });

  test("an unknown revision fails with exit 2 and no report", async () => {
    const repo = await committedRepo({ "app/old.py": pythonWrapper("first") });

    const result = await runCheckRaw(repo, ["--json", "--base", "no-such-branch"]);

    expect(result).toEqual({
      exitCode: 2,
      stdout: "",
      stderr: expect.stringContaining('unknown revision "no-such-branch"'),
    });
  });
});

describe("--base on definitions", () => {
  const PLACEMENT =
    '[[class-location]]\nextends = ["*.Base*", "*.Component"]\ndeny = ["*/routers/**"]\n';

  /**
   * Commits `before`, then writes `after` over it.
   * @param before Files of the base commit.
   * @param after Files of the working tree.
   * @returns The repository root.
   */
  async function edited(
    before: Record<string, string>,
    after: Record<string, string>
  ): Promise<string> {
    const repo = await committedRepo({ ".maintainability.toml": PLACEMENT, ...before });
    await writeFiles(repo, after);
    return repo;
  }

  test("a Python function or class is in scope when only its body changed", async () => {
    const shared = (total: number): string =>
      `def shared() -> int:\n    total = ${total}\n    return total\n`;
    const model = (field: string): string =>
      `from pydantic import BaseModel\n\n\nclass User(BaseModel):\n    ${field}: str\n`;
    const repo = await edited(
      {
        "app/a.py": shared(1),
        "app/b.py": shared(1),
        "app/wrap.py": "def first(value: list[int]) -> int:\n    return len(value)\n",
        "app/routers/user.py": model("name"),
      },
      {
        "app/b.py": shared(2),
        "app/wrap.py": "def first(value: list[int]) -> int:\n    return sum(value)\n",
        "app/routers/user.py": model("email"),
      }
    );

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT301", "app/b.py", 1],
      ["MNT302", "app/routers/user.py", 4],
      ["MNT401", "app/wrap.py", 1],
    ]);
  });

  test("a TypeScript function or class is in scope when only its body changed", async () => {
    const shared = (total: number): string =>
      `export function shared(): number {\n  const total = ${total};\n  return total;\n}\n`;
    const widget = (field: string): string =>
      `import { Component } from "react";\n\nexport class Widget extends Component {\n  ${field} = 1;\n}\n`;
    const wrap = (target: string): string =>
      `export function first(value: number[]): number {\n  return Math.${target}(...value);\n}\n`;
    const repo = await edited(
      {
        "src/a.ts": shared(1),
        "src/b.ts": shared(1),
        "src/wrap.ts": wrap("max"),
        "src/routers/widget.ts": widget("size"),
      },
      {
        "src/b.ts": shared(2),
        "src/wrap.ts": wrap("min"),
        "src/routers/widget.ts": widget("width"),
      }
    );

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT301", "src/b.ts", 1],
      ["MNT302", "src/routers/widget.ts", 3],
      ["MNT401", "src/wrap.ts", 1],
    ]);
  });
});

describe("MNT104 small-module", () => {
  /**
   * A repository whose working tree adds modules on top of one commit.
   * @returns The repository root.
   */
  async function addedModules(): Promise<string> {
    const repo = await committedRepo({
      ".maintainability.toml": '[files]\ntests = ["tests/**"]\n',
      "app/__init__.py": "",
      "app/existing.py": "def keep(value: str) -> int:\n    return len(value) + 1\n",
    });
    await writeFiles(repo, {
      "app/existing.py": "def keep(text: str) -> int:\n    return len(text) + 1\n",
      "app/helpers.py": [
        "_LIMIT = 3",
        "",
        "",
        "def load(value: str) -> int:",
        "    return len(value) + _LIMIT",
        "",
      ].join("\n"),
      "app/script.py": "import os\n\nprint(os.getcwd())\n",
      "app/pair.py": "FIRST = 1\nSECOND = 2\n",
      "app/tools/__init__.py": "",
      "tests/test_one.py": "def test_one() -> None:\n    assert len('a') == 1\n",
    });
    return repo;
  }

  test("a new module with one public name or none fails, at that name", async () => {
    const repo = await addedModules();

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings).toEqual([
      {
        code: "MNT104",
        path: "app/helpers.py",
        line: 4,
        message: "new module defines one public name, load; move it into the module that owns it",
      },
      {
        code: "MNT104",
        path: "app/script.py",
        line: 1,
        message: "new module defines no public name; move its code into the module that owns it",
      },
    ]);
  });

  test("does not run without --base", async () => {
    const repo = await addedModules();

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });
});

describe("MNT104 small-module in TypeScript", () => {
  test("a new module exporting one name or none fails, at that name", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": '[files]\ntests = ["**/*.test.ts"]\n',
      "src/existing.ts":
        "export function keep(value: string): number {\n  return value.length + 1;\n}\n",
    });
    await writeFiles(repo, {
      "src/existing.ts":
        "export function keep(text: string): number {\n  return text.length + 1;\n}\n",
      "src/helpers.ts": [
        "const LIMIT = 3;",
        "export function load(value: string): number {",
        "  return value.length + LIMIT;",
        "}",
        "",
      ].join("\n"),
      "src/overloads.ts": [
        "export function parse(value: string): string;",
        "export function parse(value: number): number;",
        "export function parse(value: unknown): unknown {",
        "  return [value];",
        "}",
        "",
      ].join("\n"),
      "src/script.ts": '// Prints once.\nconsole.log("run");\n',
      "src/pair.ts": "export const FIRST = 1;\nconst second = 2;\nexport { second as SECOND };\n",
      "src/default.ts": "export default function main(): void {}\n",
      "src/barrel.ts": 'export * from "./helpers.ts";\n',
      "src/index.ts": 'export { load } from "./helpers.ts";\n',
      "src/one.test.ts": 'import { test } from "bun:test";\ntest("one", () => {});\n',
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(
      result.findings.map(({ code, path, line, message }) => [code, path, line, message])
    ).toEqual([
      [
        "MNT104",
        "src/default.ts",
        1,
        "new module defines one public name, default; move it into the module that owns it",
      ],
      [
        "MNT104",
        "src/helpers.ts",
        2,
        "new module defines one public name, load; move it into the module that owns it",
      ],
      [
        "MNT104",
        "src/overloads.ts",
        1,
        "new module defines one public name, parse; move it into the module that owns it",
      ],
      [
        "MNT104",
        "src/script.ts",
        2,
        "new module defines no public name; move its code into the module that owns it",
      ],
    ]);
  });

  test("entry scripts (a #! line, an import.meta.main guard) and tool configs (*.config.* exporting only default) pass", async () => {
    const repo = await committedRepo({
      "src/existing.ts": "export const KEEP = 1;\nexport const MORE = 2;\n",
    });
    await writeFiles(repo, {
      "scripts/run.ts":
        '#!/usr/bin/env bun\nimport { KEEP } from "../src/existing.ts";\nconsole.log(KEEP);\n',
      "scripts/guarded.ts":
        "export function main(): number {\n  return 0;\n}\nif (import.meta.main) {\n  process.exit(main());\n}\n",
      "vite.config.ts": 'const config = { root: "src" };\nexport default config;\n',
      "eslint.config.mjs": "export default [];\n",
      "src/view.config.ts": "export const view = 1;\n",
      "src/page.ts": "export default function page(): void {}\n",
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT104", "src/page.ts"],
      ["MNT104", "src/view.config.ts"],
    ]);
  });
});
