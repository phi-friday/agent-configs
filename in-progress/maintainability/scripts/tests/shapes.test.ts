import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

/** A value large enough to compare (13 syntax nodes). */
const ORDERS =
  '[["env", "file", "keychain"], ["file", "env", "keychain"], ["keychain", "env", "file"]]';

const SAME_SHAPE =
  "when one must change with the other, keep one and import it; otherwise say in a noqa how they differ";

describe("MNT304 duplicate-shape in TypeScript", () => {
  test("two names whose values match once their constants are inlined fail", async () => {
    const repo = await makeRepo({
      "src/primitive-model.ts": [
        'import { z } from "zod";',
        "export const DIGITS = /^[1-9][0-9]*$/u;",
        "const MAX_INT32 = 2_147_483_647;",
        "const PositiveInt32Schema = z.number().int().min(1).max(MAX_INT32);",
        "export const CanonicalPositiveInt32Schema = z",
        "  .string()",
        "  .regex(DIGITS)",
        "  .transform(Number)",
        "  .pipe(PositiveInt32Schema);",
        "",
      ].join("\n"),
      "src/download/model.ts": [
        'import { z } from "zod";',
        'import { DIGITS } from "../primitive-model.ts";',
        "const MAXIMUM_MAX_BYTES = 2147483647;",
        "export const MaxBytesSchema = z",
        "  .string()",
        "  .regex(DIGITS)",
        "  .transform(Number)",
        "  .pipe(z.number().int().min(1).max(MAXIMUM_MAX_BYTES));",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT304",
        path: "src/download/model.ts",
        line: 4,
        message: `MaxBytesSchema has the same shape as CanonicalPositiveInt32Schema (src/primitive-model.ts:5); ${SAME_SHAPE}.`,
      },
      {
        code: "MNT304",
        path: "src/primitive-model.ts",
        line: 5,
        message: `CanonicalPositiveInt32Schema has the same shape as MaxBytesSchema (src/download/model.ts:4); ${SAME_SHAPE}.`,
      },
    ]);
  });

  test("a namespace import and reordered object keys still match", async () => {
    const repo = await makeRepo({
      "src/limits.ts": "export const MAX_ITEMS = 100;\n",
      "src/first.ts": [
        'import { z } from "zod";',
        'import { MAX_ITEMS } from "./limits.ts";',
        "export const PageSchema = z.object({ size: z.number().max(MAX_ITEMS), cursor: z.string() });",
        "",
      ].join("\n"),
      "src/second.ts": [
        'import { z } from "zod";',
        'import * as limits from "./limits.ts";',
        "export const WindowSchema = z.object({ cursor: z.string(), size: z.number().max(limits.MAX_ITEMS) });",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT304", "src/first.ts", 3],
      ["MNT304", "src/second.ts", 3],
    ]);
  });

  test("aliases, small values, other shapes and a test beside production pass", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[files]\ntests = ["**/*.test.ts"]\n',
      "src/model.ts": [
        'import { z } from "zod";',
        "export const IdSchema = z.string().regex(/^[0-9]+$/u).transform(Number).pipe(z.number());",
        "export const IdAlias = IdSchema;",
        "export const NameSchema = z.string().min(1);",
        "export const TitleSchema = z.string().min(1);",
        "export const CodeSchema = z.string().regex(/^[A-Z]+$/u).transform(Number).pipe(z.number());",
        "",
      ].join("\n"),
      "src/model.test.ts": [
        'import { z } from "zod";',
        "const ExpectedId = z.string().regex(/^[0-9]+$/u).transform(Number).pipe(z.number());",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("two tests that copy one value fail: they share it from a fixtures module", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[files]\ntests = ["**/*.test.ts"]\n',
      "src/first.test.ts": `export const ORDERS = ${ORDERS};\n`,
      "src/second.test.ts": `export const PRECEDENCE = ${ORDERS};\n`,
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT304", "src/first.test.ts"],
      ["MNT304", "src/second.test.ts"],
    ]);
  });

  test("one name with one shape in two modules is MNT301's alone (TS)", async () => {
    const value = `export const ORDERS = ${ORDERS};\n`;
    const repo = await makeRepo({ "src/first.ts": value, "src/second.ts": value });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT301", "src/first.ts"],
      ["MNT301", "src/second.ts"],
    ]);
  });
});

/** A Pydantic field type large enough to compare, line 7 of its module. */
const PRIMITIVES = [
  "from typing import Annotated",
  "",
  "from pydantic import Field",
  "",
  'DIGITS = r"^[1-9][0-9]*$"',
  "MAX_INT32 = 2_147_483_647",
  "PositiveInt32 = Annotated[str, Field(pattern=DIGITS, max_length=10), Field(le=MAX_INT32)]",
  "",
].join("\n");

describe("MNT304 duplicate-shape (python)", () => {
  test("an imported constant, reordered keywords and a spelled-out number still match", async () => {
    const repo = await makeRepo({
      "app/__init__.py": "",
      "app/primitives.py": PRIMITIVES,
      "app/download/__init__.py": "",
      "app/download/model.py": [
        "from typing import Annotated",
        "",
        "from pydantic import Field",
        "",
        "from app.primitives import DIGITS",
        "",
        "MaxBytes = Annotated[str, Field(max_length=10, pattern=DIGITS), Field(le=2147483647)]",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT304",
        path: "app/download/model.py",
        line: 7,
        message: `MaxBytes has the same shape as PositiveInt32 (app/primitives.py:7); ${SAME_SHAPE}.`,
      },
      {
        code: "MNT304",
        path: "app/primitives.py",
        line: 7,
        message: `PositiveInt32 has the same shape as MaxBytes (app/download/model.py:7); ${SAME_SHAPE}.`,
      },
    ]);
  });

  test("a constant read through its module matches one imported by name", async () => {
    const repo = await makeRepo({
      "app/__init__.py": "",
      "app/primitives.py": PRIMITIVES,
      "app/limits.py": [
        "from typing import Annotated",
        "",
        "from pydantic import Field",
        "",
        "from app import primitives",
        "",
        "Limit = Annotated[str, Field(pattern=primitives.DIGITS, max_length=10), Field(le=primitives.MAX_INT32)]",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT304", "app/limits.py", 7],
      ["MNT304", "app/primitives.py", 7],
    ]);
  });
});

describe("MNT304 values that read their own module", () => {
  test("one expression over __file__ or import.meta in two modules passes: each reads its own file", async () => {
    const python = [
      "from pathlib import Path",
      "",
      '_INSTRUCTION = (Path(__file__).parent / "instruction.md").read_text(encoding="utf-8").strip()',
      "",
    ].join("\n");
    const typescript = [
      'import { readFileSync } from "node:fs";',
      'const TEMPLATE = readFileSync(new URL("./template.md", import.meta.url), "utf8").trim();',
      "export const DIRECTORY = [__dirname, __dirname, __dirname, __dirname, __dirname, __dirname, __dirname, __dirname].join('/');",
      "",
    ].join("\n");
    const repo = await makeRepo({
      "agents/title.py": python,
      "agents/repair.py": python.replace("_INSTRUCTION", "_INSTRUCTIONS"),
      "src/title.ts": typescript,
      "src/repair.ts": typescript.replace("TEMPLATE", "TEXT").replace("DIRECTORY", "FOLDER"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });
});
