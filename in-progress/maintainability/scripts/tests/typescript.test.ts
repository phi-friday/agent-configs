import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck, typescriptAny } from "./repo.ts";

afterEach(removeRepos);

describe("MNT501 type-bypass in TypeScript", () => {
  test.each([
    ["an angle-bracket any assertion", "<any>raw"],
    ["a double assertion through unknown", "raw as unknown as number"],
    ["a double assertion through any", "raw as any as number"],
  ])("%s fails once at its line", async (_, expression) => {
    const repo = await makeRepo({
      "src/value.ts": `const raw: unknown = 1;\nexport const value = ${expression};\n`,
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([["MNT501", 2]]);
  });

  test("a narrowing assertion is not a bypass", async () => {
    const repo = await makeRepo({
      "src/value.ts": 'const raw: unknown = "a";\nexport const value = raw as string;\n',
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test.each([
    "// @ts-ignore",
    "// @ts-expect-error -- untyped",
    "// @ts-nocheck",
    "/* @ts-ignore */",
    "/** @ts-expect-error */",
  ])("%s fails at the comment, and its noqa goes on the code it covers", async comment => {
    const repo = await makeRepo({
      "src/value.ts": [
        "export function read(raw: number): string {",
        `  ${comment}`,
        "  const text: string = raw;",
        "  return text;",
        "}",
        "export const value = read(",
        `  ${comment}`,
        "  1,",
        "); // noqa: MNT501 -- the statement the comment covers",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT501",
        path: "src/value.ts",
        line: 2,
        message: expect.stringContaining("type-suppression comment"),
      },
    ]);
  });

  test("an `as any` assertion fails at its line", async () => {
    const repo = await makeRepo({
      "src/value.ts": typescriptAny(),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT501",
        path: "src/value.ts",
        line: 2,
        message: expect.stringContaining("as any"),
      },
    ]);
    expect(result.exitCode).toBe(1);
  });
});

describe("MNT503 suppression-without-reason", () => {
  test("a disable directive with no reason fails at its line, in each of its forms", async () => {
    const repo = await makeRepo({
      "src/foo.ts": [
        "/* oxlint-disable no-console */",
        "// eslint-disable-next-line no-console",
        'console.log("a");',
        'console.log("b"); // oxlint-disable-line no-console',
        "// oxlint-disable-next-line no-console --",
        'console.log("c");',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT503", 1],
      ["MNT503", 2],
      ["MNT503", 4],
      ["MNT503", 5],
    ]);
  });

  test("a reason after ' -- ' or in a comment on the line above passes; a directive above is none", async () => {
    const repo = await makeRepo({
      "src/foo.ts": [
        "/* oxlint-disable no-console -- foo writes to the console */",
        'console.log("a"); // eslint-disable-line no-console -- bar',
        "// foo prints before the bar is ready,",
        "// so it cannot wait for it.",
        "// oxlint-disable-next-line no-console",
        'console.log("b");',
        "// @ts-expect-error -- baz is untyped",
        "// oxlint-disable-next-line no-console",
        'console.log("c"); // noqa: MNT501 -- the line the comment covers',
        'export const text = "// oxlint-disable-next-line no-console";',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([["MNT503", 8]]);
  });
});

describe("noqa in TypeScript", () => {
  test.each([
    ["at the end of the line", " // noqa: MNT501 -- the value is a number"],
    ["with other tools' codes in its list", " // noqa: E501, MNT501 -- reason"],
    [
      "after an oxlint directive's description",
      " // oxlint-disable-line typescript/no-explicit-any -- untyped; noqa: MNT501 -- reason",
    ],
  ])("a noqa %s suppresses the finding", async (_, comment) => {
    const repo = await makeRepo({ "src/value.ts": typescriptAny(comment) });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test.each([
    ["in a block comment", " /* noqa: MNT501 -- reason */"],
    [
      "before a directive",
      " // noqa: MNT501 -- reason; oxlint-disable-line typescript/no-explicit-any",
    ],
    ["after other text", " // the value is a number; noqa: MNT501"],
    ["after a description that is no directive's", " // a number -- see below; noqa: MNT501"],
  ])("a noqa %s suppresses nothing and fails with MNT004", async (_, comment) => {
    const repo = await makeRepo({ "src/value.ts": typescriptAny(comment) });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT004", 2],
      ["MNT501", 2],
    ]);
  });

  test("a noqa attached to a directive without ' -- ' fails with MNT004, and the directive with MNT503", async () => {
    const repo = await makeRepo({
      "src/value.ts": typescriptAny(
        " // oxlint-disable-line typescript/no-explicit-any // noqa: MNT501"
      ),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT004", 2],
      ["MNT501", 2],
      ["MNT503", 2],
    ]);
  });

  test("a noqa on its own line suppresses nothing and fails with MNT004", async () => {
    const repo = await makeRepo({
      "src/value.ts": [
        "const raw: unknown = 1;",
        "// oxlint-disable-next-line typescript/no-explicit-any -- untyped",
        "// noqa: MNT501 -- reason",
        "export const value = raw as any;",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT004", 3],
      ["MNT501", 4],
    ]);
  });

  test("the comment line right after an opening bracket counts as that line's", async () => {
    const repo = await makeRepo({
      "src/value.ts": [
        "const raw: unknown = 1;",
        "export const value = Object.freeze({",
        "  // noqa: MNT501 -- oxfmt moves `{ // noqa` here",
        "  raw: raw as any,",
        "});",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("the comment line right after an arrow counts as the arrow's line", async () => {
    const repo = await makeRepo({
      "src/value.ts": [
        "const raw: unknown = 1;",
        "export const value = (): unknown =>",
        "  // noqa: MNT501 -- oxfmt moves `=> // noqa` here",
        "  raw as any;",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("a noqa in a function's body says which lines take the function's noqa", async () => {
    const repo = await makeRepo({
      "src/size.ts": [
        "export const size = (",
        "  items: string[]",
        "): number => {",
        "  return items.length; // noqa: MNT401 -- reason",
        "};",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line, message }) => [code, line, message])).toEqual([
      ["MNT401", 1, expect.stringMatching(/^size\(\) only returns items\.length;/u)],
      [
        "MNT001",
        4,
        "noqa: MNT401 sits in the body of the statement reported on line 1; move it to the " +
          "end of one of lines 1-3",
      ],
    ]);
  });

  test("a comment line further below an opening bracket is its own line", async () => {
    const repo = await makeRepo({
      "src/value.ts": [
        "const raw: unknown = 1;",
        "export const value = Object.freeze({",
        "",
        "  // noqa: MNT501 -- reason",
        "  raw: raw as any,",
        "});",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT004", 4],
      ["MNT501", 5],
    ]);
  });

  test("noqa text inside a string is not a comment", async () => {
    const repo = await makeRepo({
      "src/value.ts": typescriptAny(' const note = "// noqa: MNT501";'),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code }) => code)).toEqual(["MNT501"]);
  });

  test("a noqa that suppresses nothing fails with MNT001", async () => {
    const repo = await makeRepo({
      "src/value.ts": "export const value = 1; // noqa: MNT501 -- left over\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT001",
        path: "src/value.ts",
        line: 1,
        message: expect.stringContaining("MNT501"),
      },
    ]);
  });
});

describe("MNT003 syntax-error in TypeScript", () => {
  test("a file oxlint cannot parse fails at the error's line; other files are still checked", async () => {
    const repo = await makeRepo({
      "src/broken.ts": "export const ok = 1;\n\nexport const = ;\n",
      "src/value.ts": typescriptAny(),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT003",
        path: "src/broken.ts",
        line: 3,
        message: expect.stringContaining("cannot parse"),
      },
      {
        code: "MNT501",
        path: "src/value.ts",
        line: 2,
        message: expect.any(String),
      },
    ]);
  });
});

describe("the TypeScript engine's own setup", () => {
  test("the repository's oxlint ignore files and nested configs do not change what is checked", async () => {
    const repo = await makeRepo({
      ".eslintignore": "src/value.ts\n",
      "src/.oxlintrc.json": '{ "ignorePatterns": ["*.ts"], "jsPlugins": ["./missing.js"] }\n',
      "src/value.ts": typescriptAny(),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT501", "src/value.ts"],
    ]);
  });
});

describe("MNT401 thin-wrapper in TypeScript", () => {
  test("functions that only forward a call, read a property or compare fail", async () => {
    const repo = await makeRepo({
      "src/wrappers.ts": [
        'import { join } from "node:path";',
        "export function joined(a: string, b: string): string {",
        "  return join(a, b);",
        "}",
        "export function size(items: string[]): number {",
        "  return items.length;",
        "}",
        "export function same(a: number, b: number): boolean {",
        "  return a === b;",
        "}",
        'export const under = (a: string): string => join(a, "x");',
        "export class Box {",
        "  public value = 1;",
        "  public read(): number {",
        "    return this.value;",
        "  }",
        "}",
        "export async function load(a: string): Promise<string> {",
        "  return await Promise.resolve(a);",
        "}",
        "export function same2(a: number): number {",
        "  return a;",
        "}",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line, message }) => [code, line, message])).toEqual([
      [
        "MNT401",
        2,
        expect.stringMatching(/^joined\(\) only returns join\(a, b\); call the target/u),
      ],
      ["MNT401", 5, expect.stringMatching(/^size\(\) only returns items\.length;/u)],
      ["MNT401", 8, expect.stringMatching(/^same\(\) only returns a === b;/u)],
      ["MNT401", 14, expect.stringMatching(/^read\(\) only returns this\.value;/u)],
      ["MNT401", 18, expect.stringMatching(/^load\(\) only returns Promise\.resolve\(a\);/u)],
      ["MNT401", 21, expect.stringMatching(/^same2\(\) returns its argument unchanged;/u)],
    ]);
  });

  test("a function whose call passes a value it does not take binds it, as partial does, and is not reported", async () => {
    const repo = await makeRepo({
      "src/foo.ts": [
        'import { makeFoo, send } from "./bar.ts";',
        'const BAR_ID = "root";',
        "const ID_LENGTH = 8;",
        "const DECODER = new TextDecoder();",
        'export const firstFoo = (extra: object): object => makeFoo(BAR_ID, "user", "hello", extra);',
        "export const shortId = (id: string): string => id.slice(0, ID_LENGTH);",
        "export const sendTo = (id: string, text: string): void => send(id, text);",
        "export const decode = (bytes: Uint8Array): string => DECODER.decode(bytes);",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT401", 7],
      ["MNT401", 8],
    ]);
  });

  test("type predicates and assertion functions pass: TypeScript narrows only through a function", async () => {
    const repo = await makeRepo({
      "src/codes.ts": [
        'const CODES = { MNT001: "unused-noqa" } as const;',
        "export type Code = keyof typeof CODES;",
        "export function isCode(value: string): value is Code {",
        "  return Object.hasOwn(CODES, value);",
        "}",
        'export const isText = (value: unknown): value is string => typeof value === "string";',
        "export function assertCode(value: string): asserts value is Code {",
        "  return check(value);",
        "}",
        "declare function check(value: string): void;",
        "export function hasKey(record: object, value: string): boolean {",
        "  return Object.hasOwn(record, value);",
        "}",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([["MNT401", 11]]);
  });

  test("functions that add something, constructors, accessors, factories and callbacks pass", async () => {
    const repo = await makeRepo({
      "src/wrappers.ts": [
        'import { join } from "node:path";',
        "declare function logged(target: unknown, key: string): void;",
        "export function next(a: number): number {",
        "  return a + 1;",
        "}",
        "export function withDefault(a = 1): number {",
        "  return a;",
        "}",
        "export function first(items: string[]): string | undefined {",
        "  return items[0];",
        "}",
        "export function twice(a: string): string {",
        "  const joined = join(a, a);",
        "  return joined;",
        "}",
        "export class Box {",
        "  #value = 1;",
        "  public constructor(value: number) {",
        "    this.#value = value;",
        "  }",
        "  public get value(): number {",
        "    return this.#value;",
        "  }",
        "  public static fromNumber(value: number): Box {",
        "    return new Box(value);",
        "  }",
        "  public static parse(value: number): Box {",
        "    return new Box(value);",
        "  }",
        "  public static fromText(text: string): number {",
        "    return Number(text);",
        "  }",
        "  @logged",
        "  public read(): number {",
        "    return this.#value;",
        "  }",
        "}",
        "export const names = ['a'].map(name => join(name, name));",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("a local function the file only passes by reference, twice or more, passes: the uses share its identity", async () => {
    const repo = await makeRepo({
      "src/listen.ts": [
        "const controller = new AbortController();",
        "const stop = (): void => controller.abort();",
        'process.once("SIGINT", stop);',
        'process.removeListener("SIGINT", stop);',
        "const once = (): void => controller.abort();",
        'process.once("SIGTERM", once);',
        "const called = (): void => controller.abort();",
        'process.once("SIGHUP", called);',
        'process.removeListener("SIGHUP", called);',
        "called();",
        "export const shared = (): void => controller.abort();",
        'process.once("SIGUSR1", shared);',
        'process.removeListener("SIGUSR1", shared);',
        "function listed(): void {",
        "  return controller.abort();",
        "}",
        'process.once("SIGUSR2", listed);',
        'process.removeListener("SIGUSR2", listed);',
        "export { listed };",
        "export function wait(signal: AbortSignal): void {",
        '  const handleAbort = (): void => cancel("interrupted");',
        '  signal.addEventListener("abort", handleAbort);',
        '  signal.removeEventListener("abort", handleAbort);',
        "}",
        "declare function cancel(reason: string): void;",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT401", 5],
      ["MNT401", 7],
      ["MNT401", 11],
      ["MNT401", 14],
    ]);
  });

  test("a function that reaches a global through globalThis passes: it binds the global at each call", async () => {
    const repo = await makeRepo({
      "src/transport.ts": [
        "export function defaultFetch(input: string, init?: RequestInit): Promise<Response> {",
        "  return globalThis.fetch(input, init);",
        "}",
        "export const now = (): number => globalThis.performance.now();",
        "export function plainFetch(input: string): Promise<Response> {",
        "  return fetch(input);",
        "}",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([["MNT401", 5]]);
  });

  test("a noqa that oxfmt moved below the header's opening brace suppresses it", async () => {
    const repo = await makeRepo({
      "src/wrappers.ts": [
        'import { join } from "node:path";',
        "export function joined(a: string, b: string): string {",
        "  // noqa: MNT401 -- keeps the public name stable",
        "  return join(a, b);",
        "}",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("a noqa inside the body does not suppress the header", async () => {
    const repo = await makeRepo({
      "src/wrappers.ts": [
        'import { join } from "node:path";',
        "export function joined(a: string, b: string): string {",
        "  return join(a, b); // noqa: MNT401 -- wrong statement",
        "}",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT401", 2],
      ["MNT001", 3],
    ]);
  });
});
