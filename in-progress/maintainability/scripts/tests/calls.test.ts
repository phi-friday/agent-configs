import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

/** SQL built once at module level, except session control. */
const MODULE_LEVEL_ONLY = [
  "[files]",
  'tests = ["backend/tests/**"]',
  "",
  "[[module-level-only]]",
  'names = ["sqlalchemy.text", "sqlalchemy.select"]',
  'allow-args = ["begin*", "pragma*"]',
  'message = "build statements once at module level"',
  "",
].join("\n");

describe("MNT402 module-level-only (python)", () => {
  test("configured calls fail inside functions unless the first string is allowed", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": MODULE_LEVEL_ONLY,
      "backend/foo/repo.py": [
        "import sqlalchemy as sa",
        "",
        'COUNT = sa.text("SELECT count(*) FROM users")',
        "",
        "",
        "def lock(session) -> None:",
        '    session.execute(sa.text("BEGIN IMMEDIATE"))',
        '    session.execute(sa.text("SELECT 1"))',
        '    session.execute(sa.select(sa.column("id")))',
        "",
      ].join("\n"),
      "backend/tests/test_repo.py": [
        "import sqlalchemy as sa",
        "",
        "",
        "def test_query() -> None:",
        '    assert sa.text("SELECT 1") is not None',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT402",
        path: "backend/foo/repo.py",
        line: 8,
        message:
          "sqlalchemy.text must be called at module level, not inside a function: " +
          "build statements once at module level",
      },
      {
        code: "MNT402",
        path: "backend/foo/repo.py",
        line: 9,
        message:
          "sqlalchemy.select must be called at module level, not inside a function: " +
          "build statements once at module level",
      },
    ]);
  });
});

// Names resolve through the file's imports: `import { a as b } from "m"` makes `b` "m.a",
// default and namespace imports make the local name "m". Other names stay as written.
describe("MNT402 module-level-only in TypeScript", () => {
  test("configured calls and constructions fail inside functions unless the first string is allowed", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[[module-level-only]]",
        'names = ["redis.createClient", "pg.Pool", "*.query"]',
        'allow-args = ["set *"]',
        "",
      ].join("\n"),
      "src/db.ts": [
        'import { createClient } from "redis";',
        'import * as pg from "pg";',
        "export const client = createClient();",
        "const pool = new pg.Pool();",
        "export async function handler(): Promise<void> {",
        "  createClient();",
        '  await pool.query("SET search_path TO app");',
        "  await pool.query(`SET role app`);",
        '  await pool.query("select 1");',
        "  const later = (): unknown => new pg.Pool();",
        "  later();",
        "}",
        "export const connect = (): unknown => [createClient()];",
        "export class Repository {",
        "  public open(): unknown {",
        "    return { client: createClient() };",
        "  }",
        "}",
        "",
      ].join("\n"),
    });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ code, line, message }) => [code, line, message])).toEqual([
      ["MNT402", 6, "redis.createClient must be called at module level, not inside a function"],
      ["MNT402", 9, "pool.query must be called at module level, not inside a function"],
      ["MNT402", 10, "pg.Pool must be called at module level, not inside a function"],
      ["MNT402", 13, "redis.createClient must be called at module level, not inside a function"],
      ["MNT402", 16, "redis.createClient must be called at module level, not inside a function"],
    ]);
  });
});

describe("MNT402 code that runs only at import", () => {
  test("a private builder only module-level code calls, and a hybrid expression, pass (python)", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": MODULE_LEVEL_ONLY,
      "backend/tests/test_nothing.py": "",
      "backend/foo/statements.py": [
        "import sqlalchemy as sa",
        "",
        "",
        "def _pragma(name: str) -> sa.ScalarSelect[int]:",
        "    return sa.select(sa.column(name)).scalar_subquery()",
        "",
        "",
        "def _twice(name: str) -> sa.ScalarSelect[int]:",
        "    return _pragma(name) + _pragma(name)",
        "",
        "",
        'USED = sa.select(_pragma("page_count") - _twice("freelist_count"))',
        "",
        "",
        "def _runtime(name: str) -> sa.Select:",
        "    return sa.select(sa.column(name))",
        "",
        "",
        "def count(session, name: str) -> int:",
        "    return session.execute(_runtime(name)).scalar()",
        "",
        "",
        "def public(name: str) -> sa.Select:",
        "    return sa.select(sa.column(name))",
        "",
        "",
        'STARTUP = public("x")',
        "",
        "",
        "def _from_method(name: str) -> sa.Select:",
        "    return sa.select(sa.column(name))",
        "",
        "",
        "class Repo:",
        "    def load(self) -> sa.Select:",
        '        return _from_method("x")',
        "",
      ].join("\n"),
      "backend/foo/models.py": [
        "import sqlalchemy as sa",
        "from sqlalchemy.ext.hybrid import hybrid_property",
        "",
        "",
        "class Group:",
        "    @hybrid_property",
        "    def size(self) -> int:",
        "        return len(self.users)",
        "",
        "    @size.inplace.expression",
        "    @classmethod",
        "    def _size_expression(cls):",
        "        return sa.select(sa.func.count()).scalar_subquery()",
        "",
        "    def members(self):",
        '        return sa.select(sa.column("id"))',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(
      result.findings
        .filter(({ code }) => code === "MNT402")
        .map(({ code, path, line }) => [code, path, line])
    ).toEqual([
      ["MNT402", "backend/foo/models.py", 16],
      ["MNT402", "backend/foo/statements.py", 16],
      ["MNT402", "backend/foo/statements.py", 24],
      ["MNT402", "backend/foo/statements.py", 31],
    ]);
  });

  test("a module function only module-level code calls passes; an exported one fails (TS)", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[[module-level-only]]\nnames = ["db.prepare"]\n',
      "src/statements.ts": [
        'import { prepare } from "db";',
        "function pragma(name: string): unknown {",
        "  return prepare(`PRAGMA ${name}`);",
        "}",
        'export const USED = [pragma("page_count"), pragma("page_size")];',
        "const runtime = (name: string): unknown => prepare(name);",
        "export function count(name: string): unknown {",
        "  return runtime(name);",
        "}",
        "export function shared(name: string): unknown {",
        "  return prepare(name);",
        "}",
        'export const STARTUP = shared("x");',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(
      result.findings.filter(({ code }) => code === "MNT402").map(({ code, line }) => [code, line])
    ).toEqual([
      ["MNT402", 6],
      ["MNT402", 11],
    ]);
  });
});
