import { afterEach, describe, expect, test } from "bun:test";

import { committedRepo, makeRepo, removeRepos, runCheck, writeFiles } from "./repo.ts";

afterEach(removeRepos);

/**
 * The MNT306 message for a value no name holds.
 * @param value The value as written.
 * @param count How many times it is written.
 * @returns The message.
 */
function repeated(value: string, count: number): string {
  return (
    `"${value}" is written ${count} times in style files; ` +
    "name it once, as a $variable or a custom property the style lint accepts, and use the name"
  );
}

/**
 * The MNT306 message for an inline copy of a named value.
 * @param value The value as written.
 * @param name The name that holds it.
 * @param at Where the name is declared.
 * @returns The message.
 */
function copies(value: string, name: string, at: string): string {
  return `"${value}" copies ${name} (${at}); use the name`;
}

describe("MNT306 duplicate-css-value", () => {
  test("a value written twice or more in style files fails at each copy", async () => {
    const repo = await makeRepo({
      "src/styles/_a.scss": [
        "$ease: cubic-bezier(0.4, 0, 0.2, 1);",
        "",
        ".title {",
        "  line-height: calc(1.25 / 0.875);",
        "  transition: opacity 150ms $ease;",
        "  grid-template-columns: minmax(0, 1fr) auto;",
        "  transform: scale(0.95);",
        "  color: #fff;",
        "  box-shadow: 0 1px 2px rgb(0 0 0 / 5%);",
        "  // line-height: calc(1.75 / 1.25);",
        "}",
        "",
      ].join("\n"),
      "src/styles/_b.scss": [
        ".body {",
        "  line-height: calc(1.25   /   0.875);",
        "  transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);",
        "  grid-template-columns: minmax(0, 1fr) auto;",
        "  transform: scale(0.95);",
        "  color: #fff;",
        "  box-shadow: 0 1px 2px rgb(0 0 0 / 5%);",
        "  background: url(https://cdn.example.com//x.png);",
        "  /* line-height: calc(1.75 / 1.25); */",
        "  --leading: calc(1.75 / 1.25);",
        "  &:hover { margin: calc(1.75 / 1.25); }",
        "}",
        "",
      ].join("\n"),
      "src/app.css": [
        ".card {",
        "  line-height: calc(1.25 / 0.875); /* noqa: MNT306 -- the vendor sheet's value */",
        "  margin:",
        "    calc(1.75 / 1.25);",
        "}",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    const leading = copies("calc(1.75 / 1.25)", "var(--leading)", "src/styles/_b.scss:10");
    expect(result.findings).toEqual([
      { code: "MNT306", path: "src/app.css", line: 3, message: leading },
      {
        code: "MNT306",
        path: "src/styles/_a.scss",
        line: 4,
        message: repeated("calc(1.25 / 0.875)", 3),
      },
      {
        code: "MNT306",
        path: "src/styles/_a.scss",
        line: 9,
        message: repeated("0 1px 2px rgb(0 0 0 / 5%)", 2),
      },
      {
        code: "MNT306",
        path: "src/styles/_b.scss",
        line: 2,
        message: repeated("calc(1.25 / 0.875)", 3),
      },
      {
        code: "MNT306",
        path: "src/styles/_b.scss",
        line: 3,
        message: copies("cubic-bezier(0.4, 0, 0.2, 1)", "$ease", "src/styles/_a.scss:1"),
      },
      {
        code: "MNT306",
        path: "src/styles/_b.scss",
        line: 7,
        message: repeated("0 1px 2px rgb(0 0 0 / 5%)", 2),
      },
      { code: "MNT306", path: "src/styles/_b.scss", line: 11, message: leading },
    ]);
  });

  test("a value that reads var() is named by a $variable only, not a custom property", async () => {
    const reads = "a custom property would take its var() from where the property is declared";
    const repo = await makeRepo({
      "src/a.scss": [
        "$shade: color-mix(in oklab, var(--foo) 20%, transparent);",
        ":root { --hover: color-mix(in oklab, var(--foo) 80%, white); }",
        ".bar { --foo: red; }",
        ".bar a:hover { color: color-mix(in oklab, var(--foo) 80%, white); }",
        ".baz { border-color: color-mix(in oklab, var(--foo) 20%, transparent); }",
        "",
      ].join("\n"),
      "src/b.css": [
        ".a { color: color-mix(in oklab, var(--bar) 50%, black); }",
        ".b { color: color-mix(in oklab, var(--bar) 50%, black); }",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    const scss =
      '"color-mix(in oklab, var(--foo) 80%, white)" is written 2 times in style files; ' +
      `name it once as a $variable and use the name (${reads})`;
    const css =
      '"color-mix(in oklab, var(--bar) 50%, black)" is written 2 times in style files; ' +
      `${reads}, so name it only when every copy is in that scope; otherwise say why in a noqa`;
    expect(result.findings).toEqual([
      { code: "MNT306", path: "src/a.scss", line: 2, message: scss },
      { code: "MNT306", path: "src/a.scss", line: 4, message: scss },
      {
        code: "MNT306",
        path: "src/a.scss",
        line: 5,
        message: copies(
          "color-mix(in oklab, var(--foo) 20%, transparent)",
          "$shade",
          "src/a.scss:1"
        ),
      },
      { code: "MNT306", path: "src/b.css", line: 1, message: css },
      { code: "MNT306", path: "src/b.css", line: 2, message: css },
    ]);
  });

  test("a noqa on a line of its own is misplaced; an unused one is reported", async () => {
    const repo = await makeRepo({
      "src/a.scss": [
        ".a {",
        "  // noqa: MNT306 -- reason",
        "  line-height: calc(1.25 / 0.875);",
        "  color: red; // noqa: MNT306 -- nothing to suppress",
        "}",
        ".b { line-height: calc(1.25 / 0.875); }",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ code, line }) => [code, line])).toEqual([
      ["MNT004", 2],
      ["MNT306", 3],
      ["MNT001", 4],
      ["MNT306", 6],
    ]);
  });

  test("with --base only copies on changed lines are reported", async () => {
    const repo = await committedRepo({
      "src/a.scss": ".a { line-height: calc(1.25 / 0.875); }\n",
    });
    await writeFiles(repo, {
      "src/b.scss": ".b { line-height: calc(1.25 / 0.875); }\n",
    });

    const result = await runCheck(repo, ["--base", "HEAD"]);

    expect(result.findings.map(({ code, path }) => [code, path])).toEqual([
      ["MNT306", "src/b.scss"],
    ]);
  });
});

describe("MNT308 sass-variable-in-custom-property", () => {
  test("a Sass variable in a custom property's value without #{} fails", async () => {
    const repo = await makeRepo({
      "src/a.scss": [
        '@use "foo";',
        "$bar: 1px;",
        ".a {",
        "  --plain: foo.$bar;",
        "  --wrapped: #{foo.$bar};",
        "  --inside: calc(#{$bar} * 2);",
        "  --both: calc($bar * 2) foo.$baz;",
        "  --quoted: '$bar';",
        "  width: $bar;",
        "}",
        "",
      ].join("\n"),
      "src/b.css": ".b { --plain: $bar; }\n",
    });

    const result = await runCheck(repo);

    const evaluated = "Sass evaluates only #{} in a custom property";
    expect(result.findings).toEqual([
      {
        code: "MNT308",
        path: "src/a.scss",
        line: 4,
        message: `--plain gets "foo.$bar" as text: ${evaluated}; write #{foo.$bar}`,
      },
      {
        code: "MNT308",
        path: "src/a.scss",
        line: 7,
        message: `--both gets "$bar", "foo.$baz" as text: ${evaluated}; write #{$bar}, #{foo.$baz}`,
      },
    ]);
  });
});
