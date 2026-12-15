import { afterEach, describe, expect, test } from "bun:test";

import { committedRepo, makeRepo, removeRepos, runCheck, writeFiles } from "./repo.ts";

afterEach(removeRepos);

/**
 * A SQLAlchemy-style model class.
 * @param name Class name.
 * @param table `__tablename__` value.
 * @returns Python source.
 */
function model(name: string, table: string): string {
  return `class ${name}(Base):\n    __tablename__ = "${table}"\n`;
}

describe("MNT601 new-table", () => {
  /**
   * A committed models module, then a table added to it and a module with another.
   * @returns The repository root.
   */
  async function addedTables(): Promise<string> {
    const base = `class Base: ...\n\n\n${model("User", "users")}`;
    const repo = await committedRepo({
      ".maintainability.toml": '[rules]\nextend-select = ["MNT601"]\nignore = ["MNT104"]\n',
      "app/models.py": base,
    });
    await writeFiles(repo, {
      "app/models.py": `${base}\n\n${model("Team", "teams")}`,
      "app/audit.py": `from app.models import Base\n\n\n${model("Audit", "audits")}`,
    });
    return repo;
  }

  test("a table added since --base fails", async () => {
    const repo = await addedTables();

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings).toEqual([
      {
        code: "MNT601",
        path: "app/audit.py",
        line: 4,
        message:
          "new table 'audits' (Audit); explain why an existing table cannot hold this data, " +
          "or ask the user",
      },
      {
        code: "MNT601",
        path: "app/models.py",
        line: 8,
        message:
          "new table 'teams' (Team); explain why an existing table cannot hold this data, " +
          "or ask the user",
      },
    ]);
  });

  test("a renamed __tablename__ is a new table too", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": '[rules]\nextend-select = ["MNT601"]\n',
      "app/models.py": `class Base: ...\n\n\n${model("User", "users")}`,
    });
    await writeFiles(repo, { "app/models.py": `class Base: ...\n\n\n${model("User", "members")}` });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT601", "app/models.py", 4],
    ]);
  });

  test("an existing table whose header line changed is not new", async () => {
    const header = "class User(Base):  # noqa: MNT601 -- existing table\n";
    const repo = await committedRepo({
      ".maintainability.toml": '[rules]\nextend-select = ["MNT601"]\n',
      "app/models.py": `class Base: ...\n\n\n${header}    __tablename__ = "users"\n`,
    });
    await writeFiles(repo, {
      "app/models.py": `class Base: ...\n\n\n${model("Member", "users")}`,
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings).toEqual([]);
  });

  test("a table moved to another module is not new", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": '[rules]\nextend-select = ["MNT601"]\nignore = ["MNT104"]\n',
      "app/models.py": `class Base: ...\n\n\n${model("User", "users")}`,
    });
    await writeFiles(repo, {
      "app/models.py": "class Base: ...\n",
      "app/users.py": `from app.models import Base\n\n\n${model("User", "users")}`,
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings).toEqual([]);
  });

  test("a computed __tablename__ is new when its class lines changed", async () => {
    const computed = 'class Base: ...\n\n\nPREFIX = "app_"\n\n\nclass User(Base):\n';
    const repo = await committedRepo({
      ".maintainability.toml": '[rules]\nextend-select = ["MNT601"]\n',
      "app/models.py": `${computed}    __tablename__ = PREFIX + "users"\n`,
    });
    await writeFiles(repo, {
      "app/models.py": `${computed}    __tablename__ = PREFIX + "members"\n`,
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT601", "app/models.py", 7],
    ]);
  });

  test("does not run without --base", async () => {
    const repo = await addedTables();

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });
});

describe("MNT603 multiple-revisions", () => {
  /**
   * An Alembic revision module.
   * @param id Its revision id.
   * @returns Python source.
   */
  function revision(id: string): string {
    return `"""Revision ${id}."""\n\nrevision = "${id}"\ndown_revision = "a0"\n`;
  }

  test("two or more new revisions in version-locations fail, on each revision", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": [
        "[rules]",
        'extend-select = ["MNT603"]',
        'ignore = ["MNT104"]',
        "[alembic]",
        'version-locations = ["migrations/versions/**"]',
        "",
      ].join("\n"),
      "migrations/versions/a0_init.py": revision("a0"),
    });
    await writeFiles(repo, {
      "migrations/versions/a1_users.py": revision("a1"),
      "migrations/versions/a2_teams.py": revision("a2"),
      "scripts/copy.py": revision("a3"),
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    const message =
      "2 new Alembic revisions (a1_users.py, a2_teams.py); merge them into one, or ask the user";
    expect(result.findings).toEqual([
      { code: "MNT603", path: "migrations/versions/a1_users.py", line: 3, message },
      { code: "MNT603", path: "migrations/versions/a2_teams.py", line: 3, message },
    ]);
  });

  test("without version-locations any module assigning both counts; one is fine", async () => {
    const config = '[rules]\nextend-select = ["MNT603"]\nignore = ["MNT104"]\n';
    const repo = await committedRepo({ ".maintainability.toml": config });
    await writeFiles(repo, { "db/b1_users.py": revision("b1") });

    const one = await runCheck(repo, ["--base", "HEAD"]);
    await writeFiles(repo, { "tools/b2_teams.py": revision("b2") });
    const two = await runCheck(repo, ["--base", "HEAD"]);

    expect(one.findings).toEqual([]);
    expect(two.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT603", "db/b1_users.py"],
      ["MNT603", "tools/b2_teams.py"],
    ]);
  });
});

describe("MNT602 unused-column", () => {
  test("a column read only by copies, tests or migrations fails", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[rules]",
        'extend-select = ["MNT602"]',
        "[files]",
        'tests = ["tests/**"]',
        "[alembic]",
        'version-locations = ["migrations/**"]',
        "",
      ].join("\n"),
      "app/models.py": [
        "from sqlalchemy.orm import Mapped",
        "",
        "",
        "class Base: ...",
        "",
        "",
        "class User(Base):",
        '    __tablename__ = "users"',
        "    id: Mapped[int]",
        "    name: Mapped[str]",
        "    email: Mapped[str]",
        "    nickname: Mapped[str]",
        "    secret: Mapped[str]",
        "    archived: Mapped[bool]",
        "",
        "    def label(self, dto) -> str:",
        "        return self.name + dto.secret",
        "",
      ].join("\n"),
      "app/views.py": "def show(user) -> str:\n    return user.nickname + str(user.id)\n",
      "app/copy.py": 'def payload(user) -> dict:\n    return {"secret": user.secret}\n',
      "tests/test_users.py": "def test_archived(user) -> None:\n    assert user.archived\n",
      "migrations/a1.py": "def upgrade(row) -> None:\n    print(row.secret)\n",
      "web/user.ts":
        "export const show = (user: { email: string }): string => `<${user.email}>`;\n",
    });

    const result = await runCheck(repo);

    const message = (label: string): string =>
      `${label} is never read by production code; look for indirect reads such as ` +
      "model_validate, and ask the user whether to remove a write-only column";
    expect(result.findings).toEqual([
      { code: "MNT602", path: "app/models.py", line: 13, message: message("User.secret") },
      { code: "MNT602", path: "app/models.py", line: 14, message: message("User.archived") },
    ]);
  });
});
