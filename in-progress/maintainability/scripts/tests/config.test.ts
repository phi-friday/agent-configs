import { afterEach, describe, expect, test } from "bun:test";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- the test follows the pinned constant itself
import { PYTHON } from "../orchestrator/versions.ts";
import { gitInit, makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

describe("configuration", () => {
  test("a repository without a config file passes with no findings", async () => {
    const repo = await makeRepo({ "README.md": "# empty\n" });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  test("an unknown key fails with MNT002 naming the key", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[rules]\nextnd-select = ["MNT601"]\n',
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT002",
        path: ".maintainability.toml",
        message: expect.stringContaining("rules.extnd-select"),
      },
    ]);
    expect(result.exitCode).toBe(1);
  });

  test("an unknown rule code fails with MNT002 naming the code", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[rules]\nignore = ["MNT104", "MNT999"]\n',
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      { code: "MNT002", path: ".maintainability.toml", message: expect.stringContaining("MNT999") },
    ]);
  });

  test("per-file-ignores accepts glob keys and checks their codes", async () => {
    const repo = await makeRepo({
      ".maintainability.toml":
        '[per-file-ignores]\n"scripts/**" = ["MNT103"]\n"tests/**" = ["MNT9"]\n',
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      { code: "MNT002", path: ".maintainability.toml", message: expect.stringContaining('"MNT9"') },
    ]);
  });

  test("can-import and unlayered-can-import must name defined layers", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[layers.router]",
        'files = ["app/routers/**"]',
        'can-import = ["service", "modle"]',
        "[layers.service]",
        'files = ["app/services/**"]',
        "[layer-boundary]",
        'unlayered-can-import = ["servce"]',
        "",
      ].join("\n"),
      "app/routers/chat.py": "",
      "app/services/chat.py": "",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(finding => finding.message)).toEqual([
      expect.stringContaining('"modle"'),
      expect.stringContaining('"servce"'),
    ]);
  });

  test("entries of [[class-location]], [[banned-api]] and [[module-level-only]] reject unknown keys", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[[class-location]]",
        'extends = ["*Error"]',
        'allow = ["**/exceptions/**"]',
        "[[banned-api]]",
        'names = ["os.getenv"]',
        "[[banned-api]]",
        'name = ["fetch"]',
        "[[module-level-only]]",
        'names = ["sqlalchemy.text"]',
        'allow-arg = ["BEGIN*"]',
        "",
      ].join("\n"),
      "app/exceptions/errors.py": "",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(finding => finding.message)).toEqual([
      expect.stringContaining('"banned-api[1].names": required'),
      expect.stringContaining('"banned-api[1].name": unknown'),
      expect.stringContaining('"module-level-only[0].allow-arg": unknown'),
    ]);
  });

  test("a missing required key fails with MNT002", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[layers.router]",
        'can-import = ["router"]',
        "[[class-location]]",
        'deny = ["app/routers/**"]',
        "[[function-location]]",
        'allow = ["app/env.py"]',
        "[[banned-api]]",
        'allow = ["app/env.py"]',
        "[[module-level-only]]",
        'message = "hoist it"',
        "",
      ].join("\n"),
      "app/routers/chat.py": "",
      "app/env.py": "",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(finding => finding.message)).toEqual([
      expect.stringContaining('"layers.router.files"'),
      expect.stringContaining('"class-location[0].extends"'),
      expect.stringContaining('"function-location[0].names"'),
      expect.stringContaining('"banned-api[0].names"'),
      expect.stringContaining('"module-level-only[0].names"'),
    ]);
  });

  test("[rules] ignore naming MNT002 or MNT003, which always run, fails with MNT002", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[rules]\nignore = ["MNT002", "MNT003", "MNT101"]\n',
      "app/broken.py": "def broken(:\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT002",
        path: ".maintainability.toml",
        message: expect.stringMatching(
          /^"rules\.ignore": "MNT002", "MNT003" always run; .*\[per-file-ignores\]/u
        ),
      },
    ]);
  });

  test("a [[shared-prefix]] entry needs files and a positive min-siblings", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[[shared-prefix]]",
        'files = ["src/**"]',
        "[[shared-prefix]]",
        "min-siblings = 0",
        "",
      ].join("\n"),
      "src/view.ts": "",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(finding => finding.message)).toEqual([
      expect.stringContaining('"shared-prefix[0].min-siblings": required'),
      expect.stringContaining('"shared-prefix[1].files": required'),
      expect.stringContaining('"shared-prefix[1].min-siblings": must be a positive whole number'),
    ]);
  });

  test("a [[class-location]] or [[function-location]] entry needs exactly one of allow and deny", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[[class-location]]",
        'extends = ["*Error"]',
        "[[class-location]]",
        'extends = ["pydantic.BaseModel"]',
        'allow = ["app/models/**"]',
        'deny = ["app/routers/**"]',
        "[[function-location]]",
        'names = ["render*"]',
        "",
      ].join("\n"),
      "app/models/user.py": "",
      "app/routers/chat.py": "",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(finding => finding.message)).toEqual([
      expect.stringContaining('"class-location[0]"'),
      expect.stringContaining('"class-location[1]"'),
      expect.stringContaining('"function-location[0]"'),
    ]);
  });

  test("a value of the wrong type fails with MNT002", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[files]",
        'include = "src/**"',
        "[max-lines]",
        'max = "1000"',
        "[[banned-api]]",
        'names = "os.getenv"',
        "message = 3",
        "",
      ].join("\n"),
      "src/app.ts": "",
    });

    const result = await runCheck(repo);

    expect(result.findings.map(finding => finding.message)).toEqual([
      expect.stringContaining('"files.include"'),
      expect.stringContaining('"max-lines.max"'),
      expect.stringContaining('"banned-api[0].names"'),
      expect.stringContaining('"banned-api[0].message"'),
    ]);
  });

  test("max-lines.max must be a positive whole number", async () => {
    const repo = await makeRepo({ ".maintainability.toml": "[max-lines]\nmax = 0\n" });

    const result = await runCheck(repo);

    expect(result.findings.map(finding => finding.message)).toEqual([
      expect.stringContaining('"max-lines.max"'),
    ]);
  });

  test("a glob that matches no file in the repository fails with MNT002", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": [
        "[files]",
        'exclude = ["**/generated/**"]',
        "[layers.router]",
        'files = ["app/routrs/**", "app/routers/**"]',
        "",
      ].join("\n"),
      "app/routers/chat.py": "",
      "app/generated/schema.py": "",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT002",
        path: ".maintainability.toml",
        message: expect.stringContaining('"layers.router.files": "app/routrs/**" matches no file'),
      },
    ]);
  });

  test("a TOML syntax error fails with MNT002 instead of crashing", async () => {
    const repo = await makeRepo({ ".maintainability.toml": "[rules]\nignore = [\n" });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT002",
        path: ".maintainability.toml",
        message: expect.stringContaining("TOML"),
      },
    ]);
    expect(result.exitCode).toBe(1);
  });
});

/** ruff `target-version` values for the skill's pinned Python and the release after it. */
const PINNED = `py${PYTHON.major}${PYTHON.minor}`;
const NEWER = `py${PYTHON.major}${PYTHON.minor + 1}`;

describe("ruff target-version", () => {
  test("a target newer than the skill's Python fails with MNT002 on the ruff config", async () => {
    const repo = await makeRepo({ "ruff.toml": `target-version = "${NEWER}"\n` });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      { code: "MNT002", path: "ruff.toml", message: expect.stringContaining(NEWER) },
    ]);
    expect(result.exitCode).toBe(1);
  });

  test("reads [tool.ruff] from pyproject.toml when there is no ruff file", async () => {
    const repo = await makeRepo({
      "pyproject.toml": `[project]\nname = "x"\n\n[tool.ruff]\ntarget-version = "${NEWER}"\n`,
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      { code: "MNT002", path: "pyproject.toml", message: expect.stringContaining(NEWER) },
    ]);
  });

  test("follows ruff's file precedence: .ruff.toml, then ruff.toml, then pyproject.toml", async () => {
    const repo = await makeRepo({
      ".ruff.toml": `target-version = "${PINNED}"\n`,
      "ruff.toml": `target-version = "${NEWER}"\n`,
      "pyproject.toml": `[tool.ruff]\ntarget-version = "${NEWER}"\n`,
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });
});

describe("config discovery", () => {
  test("run from a subdirectory, it finds the config at the git top level", async () => {
    const repo = await makeRepo({ ".maintainability.toml": "[nope]\n", "app/main.py": "" });
    await gitInit(repo);

    const result = await runCheck(node_path.join(repo, "app"));

    expect(result.findings).toEqual([
      { code: "MNT002", path: ".maintainability.toml", message: expect.stringContaining("nope") },
    ]);
  });

  test("reads .agents/.maintainability.toml when the root has none", async () => {
    const repo = await makeRepo({ ".agents/.maintainability.toml": "[nope]\n" });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT002",
        path: ".agents/.maintainability.toml",
        message: expect.stringContaining("nope"),
      },
    ]);
  });

  test("prefers the root file and says the .agents file was ignored", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": "",
      ".agents/.maintainability.toml": "[nope]\n",
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
    expect(result.stderr).toContain(".agents/.maintainability.toml");
  });

  test("--config points at a file outside the repository and wins over discovery", async () => {
    const repo = await makeRepo({ ".maintainability.toml": "" });
    const configDir = await makeRepo({ "custom.toml": "[nope]\n" });
    const config = node_path.join(configDir, "custom.toml");

    const result = await runCheck(repo, ["--config", config]);

    expect(result.findings).toEqual([
      { code: "MNT002", path: config, message: expect.stringContaining("nope") },
    ]);
  });
});
