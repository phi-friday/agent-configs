import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

/** Environment reads only in the settings module, plus a glob ban with no allowed files. */
const BANNED_API = [
  "[[banned-api]]",
  'names = ["os.environ", "*.getenv"]',
  'allow = ["backend/foo/env.py"]',
  'message = "read settings from foo.env"',
  "",
  "[[banned-api]]",
  'names = ["subprocess.*"]',
  "",
].join("\n");

describe("MNT303 banned-api (python)", () => {
  test("resolved names matching a ban fail outside its allowed files", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": BANNED_API,
      "backend/foo/env.py": 'import os\n\nDATA_DIR = os.environ["DATA_DIR"]\n',
      "backend/foo/routers/files.py": [
        "import os",
        "from os import getenv",
        "",
        "",
        "def data_dir() -> str:",
        '    return os.environ.get("DATA_DIR", "") + (getenv("SUFFIX") or "")',
        "",
      ].join("\n"),
      "backend/foo/tools.py": [
        "import subprocess",
        "",
        "",
        "def list_files() -> str:",
        '    return subprocess.run(["ls"], check=True, capture_output=True, text=True).stdout',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT303",
        path: "backend/foo/routers/files.py",
        line: 6,
        message: "os.environ may be used only in backend/foo/env.py: read settings from foo.env",
      },
      {
        code: "MNT303",
        path: "backend/foo/routers/files.py",
        line: 6,
        message: "os.getenv may be used only in backend/foo/env.py: read settings from foo.env",
      },
      {
        code: "MNT303",
        path: "backend/foo/tools.py",
        line: 5,
        message: "subprocess.run is banned",
      },
    ]);
  });
});

// Names resolve through the file's imports: `import { a as b } from "m"` makes `b` "m.a",
// default and namespace imports make the local name "m". Other names stay as written.
describe("MNT303 banned-api in TypeScript", () => {
  test("a banned global, property chain or imported name outside allow fails", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[[banned-api]]",
        'names = ["fetch", "process.env", "node:child_process.*"]',
        'allow = ["src/http/**"]',
        'message = "go through src/http"',
        "",
      ].join("\n"),
      "src/app.ts": [
        'import { exec as run } from "node:child_process";',
        "export function load(): string {",
        "  const home = process.env.HOME;",
        '  run("ls");',
        "  const request = fetch;",
        "  return String(home) + String(request);",
        "}",
        "",
      ].join("\n"),
      "src/http/client.ts": 'export const response = fetch("https://example.com");\n',
    });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ code, line, message }) => [code, line, message])).toEqual([
      ["MNT303", 3, "process.env may be used only in src/http/**: go through src/http"],
      ["MNT303", 4, "node:child_process.exec may be used only in src/http/**: go through src/http"],
      ["MNT303", 5, "fetch may be used only in src/http/**: go through src/http"],
    ]);
  });
});
