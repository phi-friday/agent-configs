import { afterEach, describe, expect, test } from "bun:test";
import { cp } from "node:fs/promises";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- the test checks the pinned constant itself
import { OXLINT } from "../orchestrator/versions.ts";
import { makeRepo, makeTempDirectory, removeRepos, runCheck, typescriptAny } from "./repo.ts";

/** The skill folder, which publishing copies whole. */
const SKILL = node_path.join(import.meta.dir, "..", "..");

afterEach(removeRepos);

describe("the TypeScript engine's oxlint", () => {
  // The plugin's types are oxlint's own (oxlint/tree.ts), read from the installed package.
  // They describe the engine only when that package is the version the engine runs.
  // After changing versions.ts, `bun run sync:oxlint` at the repository root installs the same one.
  test("the installed oxlint the plugin is typed against is the version the engine runs", async () => {
    const manifest: unknown = await Bun.file(
      Bun.resolveSync("oxlint/package.json", import.meta.dir)
    ).json();

    expect(manifest).toMatchObject({ version: OXLINT });
  });

  test("a file list longer than the OS argument limit (1 MiB on macOS) is checked in full", async () => {
    const directory = ["a", "b", "c"].map(letter => letter.repeat(200)).join("/");
    const count = 1700;
    const repo = await makeRepo({
      ".maintainability.toml": '[rules]\nselect = ["MNT501"]\n',
      ...Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          `src/${directory}/f${index}.ts`,
          typescriptAny(),
        ])
      ),
    });

    const { findings } = await runCheck(repo);

    expect(findings.filter(({ code }) => code === "MNT501")).toHaveLength(count);
  }, 30_000);

  test("a copy of the skill outside any node_modules still loads the plugin", async () => {
    const copy = await makeTempDirectory("mnt-skill-");
    await cp(SKILL, copy, { recursive: true, filter: source => !source.includes("__pycache__") });
    const repo = await makeRepo({
      "src/value.ts": typescriptAny(),
    });

    const { findings, stderr } = await runCheck(
      repo,
      [],
      node_path.join(copy, "scripts", "check.ts")
    );

    expect({ findings, stderr }).toEqual({
      findings: [expect.objectContaining({ code: "MNT501", path: "src/value.ts" })],
      stderr: "",
    });
  });
});
