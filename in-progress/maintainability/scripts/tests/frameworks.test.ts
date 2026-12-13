import { afterEach, describe, expect, test } from "bun:test";
import node_path from "node:path";

import { makeRepo, removeRepos, runCheckRaw } from "./repo.ts";

afterEach(removeRepos);

const FRAMEWORK_DOCS = node_path.join(import.meta.dir, "..", "..", "references", "frameworks");

const MANIFESTS = {
  "pyproject.toml": [
    "[project]",
    'name = "app"',
    'dependencies = ["SQLAlchemy[asyncio]==2.1.10", "pydantic-settings>=2", "httpx>=1"]',
    "[dependency-groups]",
    'dev = [{ include-group = "test" }, "Alembic ; python_version >= \'3.12\'"]',
    'test = ["pytest>=9"]',
    "",
  ].join("\n"),
  "package.json": JSON.stringify({
    dependencies: { zod: "^4.0.0" },
    devDependencies: { react: "^19.0.0", typescript: "^6.0.0" },
  }),
  "app/values.py": "LIMIT = 1\n",
};

describe("framework docs", () => {
  test("the docs named after the repository's dependencies come before the findings", async () => {
    const repo = await makeRepo(MANIFESTS);

    const result = await runCheckRaw(repo, []);

    expect(result).toEqual({
      exitCode: 0,
      stdout: [
        "Framework docs to read:",
        `  ${node_path.join(FRAMEWORK_DOCS, "alembic.md")}`,
        `  ${node_path.join(FRAMEWORK_DOCS, "react.md")}`,
        `  ${node_path.join(FRAMEWORK_DOCS, "sqlalchemy.md")}`,
        `  ${node_path.join(FRAMEWORK_DOCS, "zod.md")}`,
        "",
        "All checks passed!",
        "",
      ].join("\n"),
      stderr: "",
    });
  });

  test("--json lists them in docs", async () => {
    const repo = await makeRepo(MANIFESTS);

    const result = await runCheckRaw(repo, ["--json"]);

    expect(JSON.parse(result.stdout)).toEqual({
      docs: ["alembic.md", "react.md", "sqlalchemy.md", "zod.md"].map(name =>
        node_path.join(FRAMEWORK_DOCS, name)
      ),
      findings: [],
    });
  });
});
