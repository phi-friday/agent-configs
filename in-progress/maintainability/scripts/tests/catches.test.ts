import { afterEach, describe, expect, test } from "bun:test";

import { findingsOf, removeRepos } from "./repo.ts";

afterEach(removeRepos);

/**
 * The MNT502 message.
 * @param text The message read, as written.
 * @returns The finding's message.
 */
function wording(text: string): string {
  return `${text} branches on the caught error's wording; check its class or a code field instead`;
}

describe("MNT502 error-message-comparison", () => {
  test("TypeScript: a caught error's message decides a branch", async () => {
    const found = await findingsOf("MNT502", {
      "src/run.ts": [
        'const SAFE_MESSAGES = new Set(["Not found"]);',
        "",
        "export function run(task: () => void): string {",
        "  try {",
        "    task();",
        "  } catch (error) {",
        "    if (!(error instanceof Error)) throw error;",
        '    if (SAFE_MESSAGES.has(error.message)) return "safe";',
        '    if (error.message === "Forbidden") return "forbidden";',
        '    if (error.message.toLowerCase().includes("timeout")) return "timeout";',
        '    if (/quota/u.test(error.message)) return "quota";',
        '    if ((error as Error)?.message !== "x") return "x";',
        '    if ((<Error>error).message === "y") return "y";',
        "    switch (error.message) {",
        '      case "gone":',
        '        return "gone";',
        "    }",
        "    console.error(error.message);",
        "    return error.message;",
        "  }",
        '  return "ok";',
        "}",
        "",
        "export function blank(form: { message: string }): boolean {",
        '  return form.message === "";',
        "}",
        "",
      ].join("\n"),
    });

    expect(found).toEqual([
      ["src/run.ts", 8, wording("error.message")],
      ["src/run.ts", 9, wording("error.message")],
      ["src/run.ts", 10, wording("error.message")],
      ["src/run.ts", 11, wording("error.message")],
      ["src/run.ts", 12, wording("(error as Error)?.message")],
      ["src/run.ts", 13, wording("(<Error>error).message")],
      ["src/run.ts", 14, wording("error.message")],
    ]);
  });

  test("Python: a caught exception's text decides a branch", async () => {
    const found = await findingsOf("MNT502", {
      "app/run.py": [
        "import re",
        "",
        'SAFE = {"not found"}',
        "",
        "",
        "def run(task) -> str:",
        "    try:",
        "        task()",
        "    except ValueError as exc:",
        "        if str(exc) in SAFE:",
        '            return "safe"',
        '        if "timeout" in str(exc).lower():',
        '            return "timeout"',
        '        if exc.args[0] == "forbidden":',
        '            return "forbidden"',
        '        if str(exc).startswith("quota"):',
        '            return "quota"',
        '        if re.search("rate", str(exc)):',
        '            return "rate"',
        "        match str(exc):",
        '            case "gone":',
        '                return "gone"',
        '        if str(task) == "skip":',
        '            return "skip"',
        "        print(str(exc))",
        "        raise RuntimeError(str(exc)) from exc",
        '    return "ok"',
        "",
        "",
        "def blank(form) -> bool:",
        '    return str(form) == ""',
        "",
      ].join("\n"),
    });

    expect(found).toEqual([
      ["app/run.py", 10, wording("str(exc)")],
      ["app/run.py", 12, wording("str(exc)")],
      ["app/run.py", 14, wording("exc.args[0]")],
      ["app/run.py", 16, wording("str(exc)")],
      ["app/run.py", 18, wording("str(exc)")],
      ["app/run.py", 20, wording("str(exc)")],
    ]);
  });

  test("test files may check the message they expect", async () => {
    const found = await findingsOf("MNT502", {
      ".maintainability.toml": '[files]\ntests = ["tests/**"]\n',
      "tests/test_run.py": [
        "def test_run() -> None:",
        "    try:",
        '        raise ValueError("boom")',
        "    except ValueError as exc:",
        '        assert str(exc) == "boom"',
        "",
      ].join("\n"),
    });

    expect(found).toEqual([]);
  });
});
