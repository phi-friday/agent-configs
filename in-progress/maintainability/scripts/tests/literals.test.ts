import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

const OTHER_LITERALS =
  "when one must change with the other, keep one function and pass the values in; " +
  "otherwise say in a noqa how they differ.";
const WHOLE_COPY =
  "when one must change with the other, keep one and import it; otherwise say in a noqa " +
  "how they differ.";

describe("MNT304 functions compared without their literal values in TypeScript", () => {
  test("functions that differ only in literal values fail, naming the values", async () => {
    const repo = await makeRepo({
      "src/pages.ts": [
        'const fooPage = (items: string[]) => ({ items, limit: 11, offset: 0, order: "desc", total: items.length });',
        'const barPage = (items: number[]) => ({ items, limit: 100, offset: 0, order: "desc", total: items.length });',
        'const bazPage = (items: number[]) => ({ items, limit: 100, offset: 0, order: "asc", total: items.length });',
        'const FOO_PAGE = { limit: 11, offset: 0, order: "desc", size: 20 };',
        'const BAR_PAGE = { limit: 100, offset: 0, order: "asc", size: 50 };',
        'const fooRow = (row: Row) => ({ "foo-id": row.id, "foo-name": row.name, kind: 1 });',
        'const barRow = (row: Row) => ({ "bar-id": row.id, "bar-name": row.name, kind: 1 });',
        'const fooCells = (row: Row) => [row["foo"], row["bar"], row.id, 1];',
        'const barCells = (row: Row) => [row["baz"], row["qux"], row.id, 1];',
        'const FOO_FIELD = "foo";',
        'const BAR_FIELD = "bar";',
        "const fooField = (row: Row) => ({ [FOO_FIELD]: row.value.trim(), id: row.id, kind: 1 });",
        "const barField = (row: Row) => ({ [BAR_FIELD]: row.value.trim(), id: row.id, kind: 1 });",
        "const fooRead = (row: Row) => [row[FOO_FIELD].trim(), row.id, row.kind, 1];",
        "const barRead = (row: Row) => [row[BAR_FIELD].trim(), row.id, row.kind, 1];",
        // Mostly literals: what is left without them is too small to be a copied body.
        'const isFoo = (value: string) => ["foo", "bar", "baz"].includes(value);',
        'const isBar = (value: string) => ["qux", "quux", "corge"].includes(value);',
        // A result checked against a literal is not a case of the input.
        "async function fooList(input: Input) {",
        '  const result = await listOf(input, "foo");',
        '  return result.kind === "foo" ? result.nodes : [];',
        "}",
        "async function barList(input: Input) {",
        '  const result = await listOf(input, "bar");',
        '  return result.kind === "bar" ? result.nodes : [];',
        "}",
        'const FOO_CHARS = "?#";',
        'const BAR_CHARS = "%:";',
        "function hasFooChar(value: string) {",
        "  return value.length > 31 || [...value].some(char => FOO_CHARS.includes(char));",
        "}",
        "function hasBarChar(value: string) {",
        "  return value.length > 32 || [...value].some(char => BAR_CHARS.includes(char));",
        "}",
        // Template text is a value, as a string literal is.
        'const ROOT = "/api";',
        "async function fooItem(id: string) {",
        '  const response = await request(`${ROOT}/foo/${id}`, { method: "GET" });',
        "  if (!response.ok) { throw new Error(`foo ${id} failed`); }",
        "  return response.json();",
        "}",
        "async function barItem(id: string) {",
        '  const response = await request(`${ROOT}/bar/${id}`, { method: "GET" });',
        "  if (!response.ok) { throw new Error(`bar ${id} failed`); }",
        "  return response.json();",
        "}",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 1,
        message:
          "fooPage matches barPage (src/pages.ts:2) with 100 instead of 11 and " +
          `bazPage (src/pages.ts:3) with 100, "asc" instead of 11, "desc"; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 2,
        message:
          "barPage matches fooPage (src/pages.ts:1) with 11 instead of 100 and " +
          `bazPage (src/pages.ts:3) with "asc" instead of "desc"; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 3,
        message:
          'bazPage matches fooPage (src/pages.ts:1) with 11, "desc" instead of 100, "asc" and ' +
          `barPage (src/pages.ts:2) with "desc" instead of "asc"; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 18,
        message: `fooList matches barList (src/pages.ts:22) with "bar", "bar" instead of "foo", "foo"; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 22,
        message: `barList matches fooList (src/pages.ts:18) with "foo", "foo" instead of "bar", "bar"; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 28,
        message: `hasFooChar matches hasBarChar (src/pages.ts:31) with 32, "%:" instead of 31, "?#"; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 31,
        message: `hasBarChar matches hasFooChar (src/pages.ts:28) with 31, "?#" instead of 32, "%:"; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 35,
        message: `fooItem matches barItem (src/pages.ts:40) with "/bar/", "bar " instead of "/foo/", "foo "; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "src/pages.ts",
        line: 40,
        message: `barItem matches fooItem (src/pages.ts:35) with "/foo/", "foo " instead of "/bar/", "bar "; ${OTHER_LITERALS}`,
      },
    ]);
  });

  test("cases a function tests for are not literal values", async () => {
    const repo = await makeRepo({
      "src/keys.ts": [
        "function fooState(state: string) {",
        '  if (state === "fooBar") { return "foo_bar"; }',
        '  return state === "bazQux" ? "baz_qux" : state;',
        "}",
        "function barState(state: string) {",
        '  if (state === "fooBar") { return "foo_bar"; }',
        '  return state === "quuxCorge" ? "quux_corge" : state;',
        "}",
        "function fooLabel(state: string) {",
        '  switch (state) { case "foo": return state.padStart(10, "-"); default: return state; }',
        "}",
        "function barLabel(state: string) {",
        '  switch (state) { case "bar": return state.padStart(10, "-"); default: return state; }',
        "}",
        // The same cases with other results: two tables.
        "function fooDenied(state: string, at: number) {",
        '  if (state === "missing") { return "missing"; }',
        '  return state === "denied" ? "foo_denied" : `${state}:${at.toFixed(2)}`;',
        "}",
        "function barDenied(state: string, at: number) {",
        '  if (state === "missing") { return "missing"; }',
        '  return state === "denied" ? "bar_denied" : `${state}:${at.toFixed(2)}`;',
        "}",
        "function fooMissing(state: string, at: number) {",
        '  if (state === "missing") { return "foo_missing"; }',
        '  return state === "denied" ? "denied" : `${state}:${at.toFixed(2)}`;',
        "}",
        "function barMissing(state: string, at: number) {",
        '  if (state === "missing") { return "bar_missing"; }',
        '  return state === "denied" ? "denied" : `${state}:${at.toFixed(2)}`;',
        "}",
        "function fooPick(state: string, at: number) {",
        '  switch (state) { case "missing": return "foo_missing"; default: return `${state}:${at.toFixed(2)}`; }',
        "}",
        "function barPick(state: string, at: number) {",
        '  switch (state) { case "missing": return "bar_missing"; default: return `${state}:${at.toFixed(2)}`; }',
        "}",
        "function fooKind(name: string, at: number) {",
        '  if (name.endsWith("-foo")) { return "foo"; }',
        '  return name.endsWith("-bar") ? "bar" : `${name}:${at.toFixed(2)}`;',
        "}",
        "function barKind(name: string, at: number) {",
        '  if (name.endsWith("-baz")) { return "baz"; }',
        '  return name.endsWith("-qux") ? "qux" : `${name}:${at.toFixed(2)}`;',
        "}",
        // A case or a result named by a constant is one as much as a literal is.
        'const FOO_ROOT = "/foo";',
        'const FOO_ASSETS = "/foo/assets";',
        'const BAR_ROOT = "/bar";',
        "function isFooPath(path: string) {",
        '  return path === FOO_ROOT || path.startsWith(`${FOO_ASSETS}/`) || path.endsWith(".foo");',
        "}",
        "function isBarPath(path: string) {",
        '  return path === BAR_ROOT || path.startsWith(`${BAR_ROOT}/`) || path.endsWith(".foo");',
        "}",
        "function underFoo(path: string, at: number) {",
        "  return path.startsWith(`${FOO_ROOT}/`) ? path.slice(at).trim() : `${path}:${at.toFixed(2)}`;",
        "}",
        "function underBar(path: string, at: number) {",
        "  return path.startsWith(`${BAR_ROOT}/`) ? path.slice(at).trim() : `${path}:${at.toFixed(2)}`;",
        "}",
        'const FOO_WARN = "foo-warn";',
        'const FOO_ERROR = "foo-error";',
        'const BAR_WARN = "bar-warn";',
        'const BAR_ERROR = "bar-error";',
        "function fooLevel(state: string, at: number) {",
        '  if (state === "warn") { return FOO_WARN; }',
        '  return state === "error" ? FOO_ERROR : `${state}:${at.toFixed(2)}`;',
        "}",
        "function barLevel(state: string, at: number) {",
        '  if (state === "warn") { return BAR_WARN; }',
        '  return state === "error" ? BAR_ERROR : `${state}:${at.toFixed(2)}`;',
        "}",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("functions that differ only in the constants they read fail", async () => {
    const repo = await makeRepo({
      "src/paths.ts": [
        'const ROOT = "foo";',
        'const FOO_SEGMENT = "bar";',
        'const BAR_SEGMENT = "baz";',
        "function fooPath(key: string, name: string) {",
        "  return `${ROOT}.${key.trim()}.${FOO_SEGMENT}.${name.trim()}`;",
        "}",
        "function barPath(key: string, name: string) {",
        "  return `${ROOT}.${key.trim()}.${BAR_SEGMENT}.${name.trim()}`;",
        "}",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [
        4,
        `fooPath matches barPath (src/paths.ts:7) with "baz" instead of "bar"; ${OTHER_LITERALS}`,
      ],
      [
        7,
        `barPath matches fooPath (src/paths.ts:4) with "bar" instead of "baz"; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("a key named by a constant is that constant's value", async () => {
    const row = (kind: string): string =>
      `export const ${kind}Row = (row: Row) => ({ [${kind.toUpperCase()}_ID]: row.id, kind: "${kind}", size: row.size, total: row.items.length });`;
    const repo = await makeRepo({
      "src/foo.ts": ['const FOO_ID = "id";', row("foo")].join("\n"),
      "src/bar.ts": ['const BAR_ID = "id";', row("bar")].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ path, line, message }) => [path, line, message])).toEqual([
      [
        "src/bar.ts",
        2,
        `barRow matches fooRow (src/foo.ts:2) with "foo" instead of "bar"; ${OTHER_LITERALS}`,
      ],
      [
        "src/foo.ts",
        2,
        `fooRow matches barRow (src/bar.ts:2) with "bar" instead of "foo"; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("a function without parameters that returns data is a table, as a constant is", async () => {
    const repo = await makeRepo({
      "src/tables.ts": [
        'const fooSession = () => ({ id: FOO_ID, name: "Foo", role: "admin", scopes: ["read", "write"] });',
        'const barSession = () => ({ id: FOO_ID, name: "Bar", role: "user", scopes: ["read", "list"] });',
        "const fooRanks = () => [3, 1, 2].filter(rank => rank > 1).map(rank => rank * 10);",
        "const barRanks = () => [5, 4, 6].filter(rank => rank > 4).map(rank => rank * 20);",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [
        3,
        `fooRanks matches barRanks (src/tables.ts:4) with 5, 4, 6, 4, 20 instead of 3, 1, 2, 1, 10; ${OTHER_LITERALS}`,
      ],
      [
        4,
        `barRanks matches fooRanks (src/tables.ts:3) with 3, 1, 2, 1, 10 instead of 5, 4, 6, 4, 20; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("type guards are not compared without their literals", async () => {
    const repo = await makeRepo({
      "src/keys.ts": [
        'const FOO_KEYS = ["foo", "bar"] as const;',
        'const BAR_KEYS = ["baz", "qux"] as const;',
        "type FooKey = (typeof FOO_KEYS)[number];",
        "type BarKey = (typeof BAR_KEYS)[number];",
        "function isFooKey(value: unknown): value is FooKey {",
        '  return typeof value === "string" && FOO_KEYS.some(key => key === value.trim());',
        "}",
        "function isBarKey(value: unknown): value is BarKey {",
        '  return typeof value === "string" && BAR_KEYS.some(key => key === value.trim());',
        "}",
        "function assertFooKey(value: unknown): asserts value is FooKey {",
        '  if (typeof value !== "string" || !FOO_KEYS.some(key => key === value.trim())) {',
        '    throw new TypeError("not a foo key");',
        "  }",
        "}",
        "function assertBarKey(value: unknown): asserts value is BarKey {",
        '  if (typeof value !== "string" || !BAR_KEYS.some(key => key === value.trim())) {',
        '    throw new TypeError("not a bar key");',
        "  }",
        "}",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("one call of names and literals is compared only when the pair shares a value and passes the same text", async () => {
    const repo = await makeRepo({
      "src/actions.ts": [
        'import { fireEvent } from "@testing-library/react";',
        'import { page } from "./page.ts";',
        'import { send } from "./send.ts";',
        "const openFoo = (scope: Scope): void => {",
        '  fireEvent.click(scope.getByRole("button", { name: "Open foo" }));',
        "};",
        "const acceptBar = (scope: Scope): void => {",
        '  fireEvent.click(scope.getByRole("checkbox", { name: /^Accept \\d+ bars?$/u }));',
        "};",
        'const fooPage = (items: Item[]) => page(items, { limit: 11, offset: 0, order: "desc" });',
        'const barPage = (items: Item[]) => page(items, { limit: 100, offset: 0, order: "desc" });',
        "const fooError = (id: string, error: Failure) =>",
        "  new AppError(`foo ${id} is missing`, { cause: error, retry: error.retry, scope: id.trim() });",
        "const barError = (id: string, error: Failure) =>",
        "  new AppError(`bar ${id} was removed`, { cause: error, retry: error.retry, scope: id.trim() });",
        // A callback is more than names and literals.
        'const fooNames = (rows: Row[]) => rows.filter(row => row.size > 10).map(row => row.name.padEnd(30, "-"));',
        'const barNames = (rows: Row[]) => rows.filter(row => row.size > 20).map(row => row.name.padEnd(40, "="));',
        // Another address: the method and the schema they share are each one's own.
        'const ROOT = "/api";',
        "const FooSchema = z.object({ id: z.string().min(1), size: z.number().int().max(10) });",
        "const lockFoo = (id: string, options: Options = {}) =>",
        '  send({ label: "lock foo", method: "POST", url: `${ROOT}/foo/${id}/lock` }, FooSchema, options);',
        "const unlockFoo = (id: string, options: Options = {}) =>",
        '  send({ label: "unlock foo", method: "POST", url: `${ROOT}/foo/${id}/unlock` }, FooSchema, options);',
        "const deleteFoo = async (id: string): Promise<void> => {",
        '  await send({ method: "DELETE", url: `${ROOT}/foo/${encodeURIComponent(id)}` }, FooSchema);',
        "};",
        "const deleteBar = async (id: string): Promise<void> => {",
        '  await send({ method: "DELETE", url: `${ROOT}/bar/${encodeURIComponent(id)}` }, FooSchema);',
        "};",
        // A choice between two values is still names and literals.
        'const FOO_ERROR = "The foo request failed.";',
        "const confirmFoo = (step: Step, starting: boolean) =>",
        '  send(step, `${ROOT}/foo/${starting ? "start/check" : "check"}`, { error: FOO_ERROR });',
        "const confirmBar = (step: Step, starting: boolean) =>",
        '  send(step, `${ROOT}/bar/${starting ? "start/check" : "check"}`, { error: FOO_ERROR });',
      ].join("\n"),
      "src/page.ts":
        "export const page = (items: Item[], options: Options) => ({ items, ...options });",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [10, `fooPage matches barPage (src/actions.ts:11) with 100 instead of 11; ${OTHER_LITERALS}`],
      [11, `barPage matches fooPage (src/actions.ts:10) with 11 instead of 100; ${OTHER_LITERALS}`],
      [
        16,
        `fooNames matches barNames (src/actions.ts:17) with 20, 40, "=" instead of 10, 30, "-"; ${OTHER_LITERALS}`,
      ],
      [
        17,
        `barNames matches fooNames (src/actions.ts:16) with 10, 30, "-" instead of 20, 40, "="; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("a component that returns one element of names and literals is one call", async () => {
    const repo = await makeRepo({
      "src/views.tsx": [
        'import { Button, Layout } from "./layout.tsx";',
        'const FOO_LINKS = [{ label: "Foo", to: "/foo/a" }, { label: "Bar", to: "/foo/b" }];',
        'const BAR_LINKS = [{ label: "Baz", to: "/bar/a" }, { label: "Qux", to: "/bar/b" }];',
        "function FooView(): ReactNode {",
        '  return <Layout title="Foo tools" links={FOO_LINKS} />;',
        "}",
        "function BarView(): ReactNode {",
        '  return <Layout title="Bar tools" links={BAR_LINKS} />;',
        "}",
        "function FooTitle({ id }: { id: string }): ReactNode {",
        '  return <Layout title="Foo" links={FOO_LINKS} id={id}><span>{id}</span></Layout>;',
        "}",
        "function BarTitle({ id }: { id: string }): ReactNode {",
        '  return <Layout title="Bar" links={FOO_LINKS} id={id}><span>{id}</span></Layout>;',
        "}",
        // A callback is more than names and literals.
        "function FooButton({ go }: { go: Go }): ReactNode {",
        '  return <Button label="Open" links={FOO_LINKS} onClick={() => go("/foo", 10)} />;',
        "}",
        "function BarButton({ go }: { go: Go }): ReactNode {",
        '  return <Button label="Open" links={FOO_LINKS} onClick={() => go("/foo", 20)} />;',
        "}",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [
        16,
        `FooButton matches BarButton (src/views.tsx:19) with 20 instead of 10; ${OTHER_LITERALS}`,
      ],
      [
        19,
        `BarButton matches FooButton (src/views.tsx:16) with 10 instead of 20; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("a function reported as a whole copy is not reported again for its literals", async () => {
    const page = (limit: number): string =>
      `(items: string[]) => ({ items, limit: ${limit}, offset: 0, order: "desc", total: items.length })`;
    const repo = await makeRepo({
      "src/pages.ts": [
        `const fooPage = ${page(11)};`,
        `const barPage = ${page(11)};`,
        `const bazPage = ${page(100)};`,
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [1, `fooPage has the same shape as barPage (src/pages.ts:2); ${WHOLE_COPY}`],
      [2, `barPage has the same shape as fooPage (src/pages.ts:1); ${WHOLE_COPY}`],
      [
        3,
        "bazPage matches fooPage (src/pages.ts:1) with 11 instead of 100 and " +
          `barPage (src/pages.ts:2) with 11 instead of 100; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("functions in test modules are not compared without their literals", async () => {
    const page = (key: string, limit: number): string =>
      `(items: string[]) => ({ items, ${key}: ${limit}, offset: 0, order: "desc", total: items.length })`;
    const repo = await makeRepo({
      ".maintainability.toml": '[files]\ntests = ["tests/**"]\n',
      "tests/foo.test.ts": [
        `const fooPage = ${page("limit", 11)};`,
        `const barPage = ${page("limit", 100)};`,
      ].join("\n"),
      "tests/bar.fixture.ts": [
        `export const bazPage = ${page("size", 11)};`,
        `export const quxPage = ${page("size", 100)};`,
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, path, line }) => [code, path, line])).toEqual([
      ["MNT304", "tests/bar.fixture.ts", 1],
      ["MNT304", "tests/bar.fixture.ts", 2],
    ]);
  });
});

describe("MNT304 functions compared without their literal values (python)", () => {
  test("functions that differ only in literal values fail (python)", async () => {
    const repo = await makeRepo({
      "app/pages.py": [
        "def foo_page(items):",
        '    return {"items": items, "limit": 11, "offset": 0, "order": "desc", "total": len(items)}',
        "def bar_page(items):",
        '    return {"items": items, "limit": 100, "offset": 0, "order": "desc", "total": len(items)}',
        "def foo_list(source):",
        '    result = load(source, "foo")',
        '    return result.nodes if result.kind == "foo" else []',
        "def bar_list(source):",
        '    result = load(source, "bar")',
        '    return result.nodes if result.kind == "bar" else []',
        'FOO_PAGE = {"limit": 11, "offset": 0, "order": "desc", "size": 20}',
        'BAR_PAGE = {"limit": 100, "offset": 0, "order": "asc", "size": 50}',
        "def foo_row(row):",
        '    return {"foo_id": row.id, "foo_name": row.name, "kind": 1}',
        "def bar_row(row):",
        '    return {"bar_id": row.id, "bar_name": row.name, "kind": 1}',
        "def foo_cells(row):",
        '    return [row["foo"], row["bar"], row.id, 1]',
        "def bar_cells(row):",
        '    return [row["baz"], row["qux"], row.id, 1]',
        'FOO_FIELD = "foo"',
        'BAR_FIELD = "bar"',
        "def foo_field(row):",
        '    return {FOO_FIELD: row.value.strip(), "id": row.id, "kind": 1}',
        "def bar_field(row):",
        '    return {BAR_FIELD: row.value.strip(), "id": row.id, "kind": 1}',
        "def foo_read(row):",
        "    return [row[FOO_FIELD].strip(), row.id, row.kind, 1]",
        "def bar_read(row):",
        "    return [row[BAR_FIELD].strip(), row.id, row.kind, 1]",
        'ROOT = "/api"',
        "async def foo_item(item_id):",
        '    response = await request(f"{ROOT}/foo/{item_id}", method="GET")',
        "    if not response.ok:",
        '        raise LookupError(f"foo {item_id} failed")',
        "    return response.json()",
        "async def bar_item(item_id):",
        '    response = await request(f"{ROOT}/bar/{item_id}", method="GET")',
        "    if not response.ok:",
        '        raise LookupError(f"bar {item_id} failed")',
        "    return response.json()",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT304",
        path: "app/pages.py",
        line: 1,
        message: `foo_page matches bar_page (app/pages.py:3) with 100 instead of 11; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "app/pages.py",
        line: 3,
        message: `bar_page matches foo_page (app/pages.py:1) with 11 instead of 100; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "app/pages.py",
        line: 5,
        message: `foo_list matches bar_list (app/pages.py:8) with 'bar', 'bar' instead of 'foo', 'foo'; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "app/pages.py",
        line: 8,
        message: `bar_list matches foo_list (app/pages.py:5) with 'foo', 'foo' instead of 'bar', 'bar'; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "app/pages.py",
        line: 32,
        message: `foo_item matches bar_item (app/pages.py:37) with '/bar/', 'bar ' instead of '/foo/', 'foo '; ${OTHER_LITERALS}`,
      },
      {
        code: "MNT304",
        path: "app/pages.py",
        line: 37,
        message: `bar_item matches foo_item (app/pages.py:32) with '/foo/', 'foo ' instead of '/bar/', 'bar '; ${OTHER_LITERALS}`,
      },
    ]);
  });

  test("functions that differ only in the constants they read fail (python)", async () => {
    const repo = await makeRepo({
      "app/paths.py": [
        'ROOT = "foo"',
        'FOO_SEGMENT = "bar"',
        'BAR_SEGMENT = "baz"',
        "def foo_path(key, name):",
        '    return f"{ROOT}.{key.strip()}.{FOO_SEGMENT}.{name.strip()}"',
        "def bar_path(key, name):",
        '    return f"{ROOT}.{key.strip()}.{BAR_SEGMENT}.{name.strip()}"',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [
        4,
        `foo_path matches bar_path (app/paths.py:6) with 'baz' instead of 'bar'; ${OTHER_LITERALS}`,
      ],
      [
        6,
        `bar_path matches foo_path (app/paths.py:4) with 'bar' instead of 'baz'; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("a key named by a constant is that constant's value (python)", async () => {
    const row = (kind: string): string =>
      `def ${kind}_row(row):\n    return {${kind.toUpperCase()}_ID: row.id, "kind": "${kind}", "size": row.size, "total": len(row.items)}\n`;
    const repo = await makeRepo({
      "app/foo.py": `FOO_ID = "id"\n${row("foo")}`,
      "app/bar.py": `BAR_ID = "id"\n${row("bar")}`,
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ path, line, message }) => [path, line, message])).toEqual([
      [
        "app/bar.py",
        2,
        `bar_row matches foo_row (app/foo.py:2) with 'foo' instead of 'bar'; ${OTHER_LITERALS}`,
      ],
      [
        "app/foo.py",
        2,
        `foo_row matches bar_row (app/bar.py:2) with 'bar' instead of 'foo'; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("a function without parameters that returns data is a table, as a constant is (python)", async () => {
    const repo = await makeRepo({
      "app/tables.py": [
        "def foo_session():",
        '    return {"id": FOO_ID, "name": "Foo", "role": "admin", "scopes": ("read", "write")}',
        "def bar_session():",
        '    return {"id": FOO_ID, "name": "Bar", "role": "user", "scopes": ("read", "list")}',
        "def foo_ranks():",
        "    return [rank * 10 for rank in (3, 1, 2) if rank > 1]",
        "def bar_ranks():",
        "    return [rank * 20 for rank in (5, 4, 6) if rank > 4]",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [
        5,
        `foo_ranks matches bar_ranks (app/tables.py:7) with 20, 5, 4, 6, 4 instead of 10, 3, 1, 2, 1; ${OTHER_LITERALS}`,
      ],
      [
        7,
        `bar_ranks matches foo_ranks (app/tables.py:5) with 10, 3, 1, 2, 1 instead of 20, 5, 4, 6, 4; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("type guards are not compared without their literals (python)", async () => {
    const repo = await makeRepo({
      "app/keys.py": [
        "import typing",
        "from typing_extensions import TypeIs",
        'FOO_KEYS = ("foo", "bar")',
        'BAR_KEYS = ("baz", "qux")',
        "def is_foo_key(value: object) -> TypeIs[str]:",
        "    return isinstance(value, str) and any(key == value.strip() for key in FOO_KEYS)",
        "def is_bar_key(value: object) -> TypeIs[str]:",
        "    return isinstance(value, str) and any(key == value.strip() for key in BAR_KEYS)",
        "def is_foo_name(value: object) -> typing.TypeGuard[str]:",
        '    return isinstance(value, str) and value.strip().lower() in FOO_KEYS + ("quux",)',
        "def is_bar_name(value: object) -> typing.TypeGuard[str]:",
        '    return isinstance(value, str) and value.strip().lower() in BAR_KEYS + ("corge",)',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("one call of names and literals is compared only when the pair shares a value and passes the same text (python)", async () => {
    const repo = await makeRepo({
      "app/actions.py": [
        "from app.page import page",
        "def open_foo(scope):",
        '    scope.get_by_label("Foo panel").get_by_role("button", name="Open foo").click()',
        "def accept_bar(scope):",
        '    scope.get_by_label("Bar panel").get_by_role("checkbox", name="Accept bars").click()',
        "def foo_page(items):",
        '    return page(items, {"limit": 11, "offset": 0, "order": "desc"})',
        "def bar_page(items):",
        '    return page(items, {"limit": 100, "offset": 0, "order": "desc"})',
        "def foo_error(name, error):",
        '    return AppError(f"foo {name} is missing", cause=error, retry=error.retry, scope=name.strip())',
        "def bar_error(name, error):",
        '    return AppError(f"bar {name} was removed", cause=error, retry=error.retry, scope=name.strip())',
        "def foo_names(rows):",
        '    return sorted(rows, key=lambda row: (row.size > 10, row.name.ljust(30, "-")))',
        "def bar_names(rows):",
        '    return sorted(rows, key=lambda row: (row.size > 20, row.name.ljust(40, "=")))',
        // Another address: the method and the schema they share are each one's own.
        'ROOT = "/api"',
        "async def lock_foo(item_id, options=None):",
        '    return await send(f"{ROOT}/foo/{item_id}/lock", FooSchema, method="POST", options=options)',
        "async def unlock_foo(item_id, options=None):",
        '    return await send(f"{ROOT}/foo/{item_id}/unlock", FooSchema, method="POST", options=options)',
        // A choice between two values is still names and literals.
        'FOO_ERROR = "The foo request failed."',
        "async def confirm_foo(step, starting):",
        `    return await send(step, f"{ROOT}/foo/{'start/check' if starting else 'check'}", error=FOO_ERROR)`,
        "async def confirm_bar(step, starting):",
        `    return await send(step, f"{ROOT}/bar/{'start/check' if starting else 'check'}", error=FOO_ERROR)`,
        "",
      ].join("\n"),
      "app/page.py": 'def page(items, options):\n    return {"items": items, **options}\n',
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [6, `foo_page matches bar_page (app/actions.py:8) with 100 instead of 11; ${OTHER_LITERALS}`],
      [8, `bar_page matches foo_page (app/actions.py:6) with 11 instead of 100; ${OTHER_LITERALS}`],
      [
        14,
        `foo_names matches bar_names (app/actions.py:16) with 20, 40, '=' instead of 10, 30, '-'; ${OTHER_LITERALS}`,
      ],
      [
        16,
        `bar_names matches foo_names (app/actions.py:14) with 10, 30, '-' instead of 20, 40, '='; ${OTHER_LITERALS}`,
      ],
    ]);
  });

  test("registration keys and tested cases are not literal values (python)", async () => {
    const repo = await makeRepo({
      "app/handlers.py": [
        '@register(Foo, "foo")',
        "def _foo_handler(element, compiler, **kw):",
        "    seconds = compiler.process(element.clauses, **kw)",
        '    return f"FOO + ({seconds}) * 1"',
        '@register(Foo, "bar")',
        "def _bar_handler(element, compiler, **kw):",
        "    seconds = compiler.process(element.clauses, **kw)",
        '    return f"BAR + ({seconds}) * 2"',
        'FOO_PATH = "/foo.css"',
        'BAR_PATH = "/bar.js"',
        'FOO_BODY = "foo { color: red; }"',
        'BAR_BODY = "bar();"',
        "@router.get(FOO_PATH, include_in_schema=False)",
        "async def _foo_asset(request):",
        '    return Response(FOO_BODY, media_type="text/css; charset=utf-8", status_code=200, headers=request.headers)',
        "@router.get(BAR_PATH, include_in_schema=False)",
        "async def _bar_asset(request):",
        '    return Response(BAR_BODY, media_type="text/javascript; charset=utf-8", status_code=200, headers=request.headers)',
        "def foo_state(state):",
        '    if state == "fooBar":',
        '        return "foo_bar"',
        '    return "baz_qux" if state == "bazQux" else state.strip()',
        "def bar_state(state):",
        '    if state == "fooBar":',
        '        return "foo_bar"',
        '    return "quux_corge" if state == "quuxCorge" else state.strip()',
        "def foo_label(state):",
        "    match state:",
        '        case "foo":',
        '            return state.rjust(10, "-")',
        "    return state.strip()",
        "def bar_label(state):",
        "    match state:",
        '        case "bar":',
        '            return state.rjust(10, "-")',
        "    return state.strip()",
        "def foo_denied(state, at):",
        '    if state == "missing":',
        '        return "missing"',
        '    return "foo_denied" if state == "denied" else f"{state}:{at:.2f}"',
        "def bar_denied(state, at):",
        '    if state == "missing":',
        '        return "missing"',
        '    return "bar_denied" if state == "denied" else f"{state}:{at:.2f}"',
        "def foo_missing(state, at):",
        '    if state == "missing":',
        '        return "foo_missing"',
        '    return "denied" if state == "denied" else f"{state}:{at:.2f}"',
        "def bar_missing(state, at):",
        '    if state == "missing":',
        '        return "bar_missing"',
        '    return "denied" if state == "denied" else f"{state}:{at:.2f}"',
        "def foo_pick(state, at):",
        "    match state:",
        '        case "missing":',
        '            return "foo_missing"',
        '    return f"{state}:{at:.2f}"',
        "def bar_pick(state, at):",
        "    match state:",
        '        case "missing":',
        '            return "bar_missing"',
        '    return f"{state}:{at:.2f}"',
        "def foo_kind(name, at):",
        '    if name.endswith("-foo"):',
        '        return "foo"',
        '    return "bar" if name.endswith("-bar") else f"{name}:{at:.2f}"',
        "def bar_kind(name, at):",
        '    if name.endswith("-baz"):',
        '        return "baz"',
        '    return "qux" if name.endswith("-qux") else f"{name}:{at:.2f}"',
        'FOO_ROOT = "/foo"',
        'FOO_ASSETS = "/foo/assets"',
        'BAR_ROOT = "/bar"',
        "def is_foo_path(path):",
        '    return path == FOO_ROOT or path.startswith(f"{FOO_ASSETS}/") or path.endswith(".foo")',
        "def is_bar_path(path):",
        '    return path == BAR_ROOT or path.startswith(f"{BAR_ROOT}/") or path.endswith(".foo")',
        "def under_foo(path, at):",
        '    return path[at:].strip() if path.startswith(f"{FOO_ROOT}/") else f"{path}:{at:.2f}"',
        "def under_bar(path, at):",
        '    return path[at:].strip() if path.startswith(f"{BAR_ROOT}/") else f"{path}:{at:.2f}"',
        'FOO_WARN = "foo-warn"',
        'FOO_ERROR = "foo-error"',
        'BAR_WARN = "bar-warn"',
        'BAR_ERROR = "bar-error"',
        "def foo_level(state, at):",
        '    if state == "warn":',
        "        return FOO_WARN",
        '    return FOO_ERROR if state == "error" else f"{state}:{at:.2f}"',
        "def bar_level(state, at):",
        '    if state == "warn":',
        "        return BAR_WARN",
        '    return BAR_ERROR if state == "error" else f"{state}:{at:.2f}"',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });

  test("nested bindings and defaults do not hide different module values", async () => {
    const repo = await makeRepo({
      "app/config.py": [
        "first = 10",
        "second = 20",
        "def left(values):",
        "    return (list(map(lambda first: first + 1, values)), first)",
        "def right(values):",
        "    return (list(map(lambda second: second + 1, values)), second)",
        "def small(first=first):",
        "    return max(0, min(100, first))",
        "def large(second=second):",
        "    return max(0, min(100, second))",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    // Not one shape: what each reads is named as a value of its own.
    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [3, `left matches right (app/config.py:5) with 20 instead of 10; ${OTHER_LITERALS}`],
      [5, `right matches left (app/config.py:3) with 10 instead of 20; ${OTHER_LITERALS}`],
    ]);
  });
});
