import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

/** Models kept out of routers and exceptions kept in an exceptions package, as MNT302 tables. */
const CLASS_LOCATION = [
  "[files]",
  'tests = ["backend/tests/**"]',
  "",
  "[[class-location]]",
  'extends = ["pydantic.BaseModel", "pydantic.RootModel"]',
  'deny = ["backend/foo/routers/**"]',
  "",
  "[[class-location]]",
  'extends = ["*Error", "*Exception"]',
  'allow = ["**/exceptions/**"]',
  "",
].join("\n");

describe("MNT302 class-location (python)", () => {
  test("classes extending a configured base must sit where the table allows", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": CLASS_LOCATION,
      "backend/foo/routers/users.py": [
        "from pydantic import BaseModel",
        "",
        "",
        "class UserForm(BaseModel):",
        "    name: str",
        "",
        "",
        "class _Query(BaseModel):",
        "    page: int",
        "",
      ].join("\n"),
      "backend/foo/models/users.py": [
        "import pydantic",
        "",
        "",
        "class UserModel(pydantic.BaseModel):",
        "    name: str",
        "",
      ].join("\n"),
      "backend/foo/services/users.py": [
        "from foo.exceptions.base import AppError",
        "",
        "",
        "class UserMissing(AppError):",
        "    pass",
        "",
      ].join("\n"),
      "backend/foo/exceptions/base.py": "class AppError(Exception):\n    pass\n",
      "backend/tests/test_users.py": "class FakeError(Exception):\n    pass\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT302",
        path: "backend/foo/routers/users.py",
        line: 4,
        message:
          "UserForm extends pydantic.BaseModel; it must not be defined in backend/foo/routers/**",
      },
      {
        code: "MNT302",
        path: "backend/foo/services/users.py",
        line: 4,
        message: "UserMissing extends foo.exceptions.base.AppError; define it in **/exceptions/**",
      },
    ]);
  });
});

// Names resolve through the file's imports: `import { a as b } from "m"` makes `b` "m.a",
// default and namespace imports make the local name "m". Other names stay as written.
describe("MNT302 class-location in TypeScript", () => {
  test("a class extending a configured base, resolved through imports, outside allow fails", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[[class-location]]",
        'extends = ["*Error"]',
        'allow = ["src/errors/**"]',
        "",
        "[[class-location]]",
        'extends = ["react.Component"]',
        'deny = ["src/models/**"]',
        "",
      ].join("\n"),
      "src/errors/base.ts": "export class AppError extends Error {}\n",
      "src/users/errors.ts": [
        'import { AppError as Base } from "#errors";',
        "export class UserError extends Base {}",
        "class _LocalError extends Error {}",
        "declare function mixin(base: unknown): new () => object;",
        "export class Mixed extends mixin(Error) {}",
        "export { _LocalError };",
        "",
      ].join("\n"),
      "src/models/view.ts": [
        'import * as React from "react";',
        "export class View extends React.Component {}",
        "",
      ].join("\n"),
    });

    const { findings } = await runCheck(repo);

    expect(findings.map(({ code, path, line, message }) => [code, path, line, message])).toEqual([
      [
        "MNT302",
        "src/models/view.ts",
        2,
        "View extends react.Component; it must not be defined in src/models/**",
      ],
      [
        "MNT302",
        "src/users/errors.ts",
        2,
        "UserError extends #errors.AppError; define it in src/errors/**",
      ],
    ]);
  });
});
