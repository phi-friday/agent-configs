import { afterEach, describe, expect, test } from "bun:test";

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
