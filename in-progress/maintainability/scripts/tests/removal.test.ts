import { afterEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import node_path from "node:path";

import { committedRepo, removeRepos, runCheck, writeFiles } from "./repo.ts";

afterEach(removeRepos);

const TSX_TESTS = '[files]\ntests = ["**/*.test.tsx"]\n';

/**
 * The MNT701 message for one text.
 * @param text The text the test asserts is absent.
 * @returns The message.
 */
function absent(text: string): string {
  return (
    `asserts "${text}" is absent, but this change removed that text from every other file, ` +
    "so the assertion cannot fail; delete it"
  );
}

/**
 * A component module that renders each text in a paragraph.
 * @param texts The texts.
 * @returns TSX source.
 */
function component(...texts: string[]): string {
  const paragraphs = texts.map(text => `<p>${text}</p>`).join("");
  return `export function View() {\n  return <div>${paragraphs}</div>;\n}\n`;
}

/**
 * A test module whose body lines follow its imports and `test(` line, from line 5.
 * @param body Lines inside the test.
 * @returns TSX source.
 */
function testModule(...body: string[]): string {
  return [
    'import { screen } from "@testing-library/react";',
    'import { expect, test } from "vitest";',
    "",
    'test("view", async ({ page }) => {',
    ...body.map(line => `  ${line}`),
    "});",
    "",
  ].join("\n");
}

describe("MNT701 removed-text-assertion", () => {
  test("a test asserting that text this change removed is absent fails", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": TSX_TESTS,
      "messages/ko.json": '{ "notice": "번역 문구" }\n',
      "src/View.tsx": component(
        "예전 안내 문구",
        "지운 버튼",
        "지운 상태",
        "숨긴 항목",
        "번역 문구"
      ),
      "src/story.tsx": 'export const STORY = "스토리 문구";\nexport const MORE = 1;\n',
      "src/Joined.tsx": "export const joined = (first: string): string => `${first} 문구`;\n",
      "src/Old.test.tsx": testModule('expect(screen.getByText("시험 문구")).toBeVisible();'),
    });
    await writeFiles(repo, {
      "src/View.tsx": component("현재 문구"),
      "src/Old.test.tsx": testModule('expect(screen.getByText("현재 문구")).toBeVisible();'),
      "src/story.tsx":
        'import { expect } from "vitest";\n\nexpect(document.body).not.toHaveTextContent("스토리 문구");\n',
      "src/View.test.tsx": testModule(
        'const ITEMS = [{ title: "숨긴 항목" }];',
        'expect(screen.queryByText("예전 안내 문구")).not.toBeInTheDocument();',
        'expect(screen.queryByText("현재 문구")).not.toBeInTheDocument();',
        'expect(screen.queryByText("번역 문구")).toBeNull();',
        'expect(screen.queryByText("숨긴 항목")).not.toBeInTheDocument();',
        'expect(screen.queryByRole("button", { name: "지운 버튼" })).toBeNull();',
        'expect(screen.getByRole("status")).not.toHaveTextContent("지운 상태");',
        "expect(screen.queryByText(/정규식 문구/u)).not.toBeInTheDocument();",
        'expect(screen.queryByText("합친 문구")).toBeNull();',
        'expect(screen.getByText("없는 문구")).toBeInTheDocument();',
        'expect(screen.queryByText("시험 문구")).toBeNull();'
      ),
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings).toEqual([
      { code: "MNT701", path: "src/View.test.tsx", line: 6, message: absent("예전 안내 문구") },
      { code: "MNT701", path: "src/View.test.tsx", line: 10, message: absent("지운 버튼") },
      { code: "MNT701", path: "src/View.test.tsx", line: 11, message: absent("지운 상태") },
    ]);
  });

  test("an unchanged assertion fails once the change removes its text", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": TSX_TESTS,
      "src/View.tsx": component("관리자 메뉴"),
      "src/View.test.tsx": testModule('expect(screen.queryByText("관리자 메뉴")).toBeNull();'),
    });
    await writeFiles(repo, { "src/View.tsx": component("일반 메뉴") });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings).toEqual([
      { code: "MNT701", path: "src/View.test.tsx", line: 5, message: absent("관리자 메뉴") },
    ]);
  });

  test("Playwright absence assertions count too", async () => {
    const texts = ["지운 링크", "지운 메뉴", "지운 입력", "지운 항목", "두 줄"];
    const repo = await committedRepo({
      ".maintainability.toml": TSX_TESTS,
      "src/View.tsx": component(...texts),
    });
    await writeFiles(repo, {
      "src/View.tsx": component("남은 문구"),
      "src/e2e.test.tsx": testModule(
        'await expect(page.getByText("지운 링크")).toBeHidden();',
        'await expect(page.getByRole("link", { name: "지운 메뉴" })).toHaveCount(0);',
        'await expect.soft(page.getByLabel("지운 입력")).not.toBeVisible();',
        'await expect(page.locator("nav")).not.toContainText("지운 항목");',
        'await expect(page.getByText("두 줄")).toHaveCount(2);'
      ),
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ line, message }) => [line, message])).toEqual([
      [5, absent("지운 링크")],
      [6, absent("지운 메뉴")],
      [7, absent("지운 입력")],
      [8, absent("지운 항목")],
    ]);
  });

  test("text that overlaps another asserted text in a file still counts", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": TSX_TESTS,
      "src/View.tsx": component("Save draft now", "Save draft", "draft now"),
    });
    await writeFiles(repo, {
      "src/View.tsx": component("Save draft now"),
      "src/View.test.tsx": testModule(
        'expect(screen.queryByText("Save draft")).toBeNull();',
        'expect(screen.queryByText("draft now")).toBeNull();'
      ),
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings).toEqual([]);
  });

  test("two tests asserting the same removed text both fail", async () => {
    const assertion = testModule('expect(screen.queryByText("옛 제목")).toBeNull();');
    const repo = await committedRepo({
      ".maintainability.toml": TSX_TESTS,
      "src/View.tsx": component("옛 제목"),
    });
    await writeFiles(repo, {
      "src/View.tsx": component("새 제목"),
      "src/first.test.tsx": assertion,
      "src/second.test.tsx": assertion,
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings).toEqual([
      { code: "MNT701", path: "src/first.test.tsx", line: 5, message: absent("옛 제목") },
      { code: "MNT701", path: "src/second.test.tsx", line: 5, message: absent("옛 제목") },
    ]);
  });

  test("does not run without --base", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": TSX_TESTS,
      "src/View.tsx": component("새 제목"),
      "src/View.test.tsx": testModule('expect(screen.queryByText("옛 제목")).toBeNull();'),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });
});

/**
 * The MNT702 message.
 * @param name The export.
 * @param importer The file whose import the change removed.
 * @param tested Whether tests still import it.
 * @returns The message.
 */
function orphaned(name: string, importer: string, tested: boolean): string {
  const rest = tested
    ? "only tests import it now; delete it with its tests, or stop exporting it and test the code that uses it"
    : "nothing imports it now; delete it, or stop exporting it when this module still uses it";
  return `this change removed the last production import of ${name} (${importer}); ${rest}`;
}

const TS_TESTS = '[files]\ntests = ["**/*.test.ts"]\n';

describe("MNT702 orphaned-export", () => {
  test("an export whose last production import the change removed fails", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": TS_TESTS,
      "src/foo.ts": [
        "type FooItem = { name: string };",
        "function parseFoo(text: string): string[] { return text.split(','); }",
        "function matchesFoo(file: FooItem, text: string): boolean { return parseFoo(text).includes(file.name); }",
        "function renderFoo(text: string): string { return text; }",
        "export type { FooItem };",
        "export { matchesFoo, parseFoo, renderFoo };",
        "",
      ].join("\n"),
      "src/baz.ts": "export default function baz(): number {\n  return 1;\n}\n",
      "src/bar.ts":
        'import baz from "./baz.ts";\nimport { type FooItem, matchesFoo, parseFoo } from "./foo.ts";\nexport const bar = [baz, matchesFoo, parseFoo] as const;\nexport type Bar = FooItem;\n',
      "src/view.ts": 'import * as foo from "./foo.ts";\nexport const view = foo;\n',
      "src/other.ts": 'import { matchesFoo } from "./foo.ts";\nexport const other = matchesFoo;\n',
      "src/foo.test.ts":
        'import { parseFoo } from "./foo.ts";\nexport const cases = parseFoo("a,b");\n',
    });
    await rm(node_path.join(repo, "src/bar.ts"));
    await writeFiles(repo, {
      "src/view.ts": 'import { renderFoo } from "./foo.ts";\nexport const view = renderFoo;\n',
      "src/fresh.ts": "export function fresh(): number {\n  return 1;\n}\n",
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.filter(({ code }) => code === "MNT702")).toEqual([
      {
        code: "MNT702",
        path: "src/baz.ts",
        line: 1,
        message: orphaned("the default export", "src/bar.ts", false),
      },
      {
        code: "MNT702",
        path: "src/foo.ts",
        line: 5,
        message: orphaned("FooItem", "src/bar.ts", false),
      },
      {
        code: "MNT702",
        path: "src/foo.ts",
        line: 6,
        message: orphaned("parseFoo", "src/bar.ts", true),
      },
    ]);
  });

  test("a Python name in __all__ or a public name the change stopped importing fails", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": '[files]\ntests = ["tests/**"]\n',
      "app/__init__.py": "",
      "app/errors/__init__.py": [
        "from app.errors._model import FooError, BarError",
        "",
        '__all__ = ["BarError", "FooError"]',
        "",
      ].join("\n"),
      "app/errors/_model.py":
        "class FooError(Exception):\n    pass\n\n\nclass BarError(Exception):\n    pass\n",
      "app/text.py":
        "def slugify(text: str) -> str:\n    return text.lower()\n\n\ndef _private(text: str) -> str:\n    return text\n",
      "app/feature.py":
        "from app.errors import FooError\nfrom app.text import slugify\n\nERRORS = (FooError, slugify)\n",
      "app/views.py": "from app.errors import BarError\n\nVIEWS = (BarError,)\n",
      "tests/test_text.py": "from app.text import slugify\n\nCASES = slugify('A')\n",
    });
    await rm(node_path.join(repo, "app/feature.py"));

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.filter(({ code }) => code === "MNT702")).toEqual([
      {
        code: "MNT702",
        path: "app/errors/__init__.py",
        line: 3,
        message: orphaned("FooError", "app/feature.py", false),
      },
      {
        code: "MNT702",
        path: "app/text.py",
        line: 1,
        message: orphaned("slugify", "app/feature.py", true),
      },
    ]);
  });
});

describe("MNT701 removed-text-assertion for Python routes", () => {
  test("a test asserting 404 on a route this change removed fails", async () => {
    const repo = await committedRepo({
      ".maintainability.toml": '[files]\ntests = ["tests/**"]\n',
      "app/foos.py": [
        "from fastapi import APIRouter",
        "",
        'router = APIRouter(prefix="/foos")',
        "",
        "",
        '@router.get("/{foo_id}")',
        "def read(foo_id: str) -> str:",
        "    return foo_id",
        "",
      ].join("\n"),
      "app/bars.py": [
        "from fastapi import APIRouter",
        "",
        'router = APIRouter(prefix="/bars")',
        "",
        "",
        '@router.get("/{bar_id}")',
        "def read(bar_id: str) -> str:",
        "    return bar_id",
        "",
      ].join("\n"),
      "docs/api.md": "- `GET /foos/{foo_id}`\n",
      "tests/__init__.py": "",
    });
    await rm(node_path.join(repo, "app/foos.py"));
    await writeFiles(repo, {
      "tests/test_routes.py": [
        "import pytest",
        "from fastapi import status",
        "",
        'BAR = "b1"',
        "",
        "",
        "def test_foo_route_is_gone(client) -> None:",
        '    response = client.get(f"/api/v1/bars/{BAR}/foos/abc")',
        "    assert response.status_code == 404",
        "",
        "",
        "def test_missing_bar_is_not_found(client) -> None:",
        '    response = client.get("/api/v1/bars/missing")',
        "    assert response.status_code == status.HTTP_404_NOT_FOUND",
        "",
        "",
        '@pytest.mark.parametrize("path", ["/foos/x"])',
        "def test_parametrized(path: str, client) -> None:",
        "    assert client.get(path).status_code == 404",
        "",
        "",
        "def test_foo_route_answers(client) -> None:",
        '    assert client.get("/foos/x").status_code == 200',
        "",
        "",
        "def test_kept(client) -> None:",
        "    response = client.get(  # noqa: MNT701 -- a proxy still serves this path",
        '        "/foos/y"',
        "    )",
        "    assert response.status_code == 404",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    const gone = (path: string): string =>
      `asserts that ${path} is not found, but this change removed "/foos" from all ` +
      "production code, so the assertion cannot fail; delete it";
    expect(result.findings.filter(({ code }) => code === "MNT701")).toEqual([
      {
        code: "MNT701",
        path: "tests/test_routes.py",
        line: 8,
        message: gone("/api/v1/bars/{}/foos/abc"),
      },
      { code: "MNT701", path: "tests/test_routes.py", line: 17, message: gone("/foos/x") },
    ]);
  });
});
