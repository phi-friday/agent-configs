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
