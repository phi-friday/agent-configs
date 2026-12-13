import { afterEach, describe, expect, test } from "bun:test";
import { lstat, mkdir, readlink, realpath, symlink } from "node:fs/promises";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- tests the script's own exports
import { ScriptError } from "../common.ts";
// oxlint-disable-next-line import/no-relative-parent-imports -- tests the script's own exports
import { ensureAgentLink } from "../setup-agents.ts";
import { newTempDirectory, removeTempDirectories, runScript } from "./fixtures.ts";

afterEach(removeTempDirectories);

const EXPECTED_REPO_ROOT = node_path.resolve(import.meta.dir, "..", "..");

describe("ensureAgentLink", () => {
  test("links a new path to the target directory", async () => {
    const target = await newTempDirectory();
    const linkPath = node_path.join(await newTempDirectory(), ".agents");

    await ensureAgentLink(target, linkPath);

    expect((await lstat(linkPath)).isSymbolicLink()).toBe(true);
    expect(await realpath(linkPath)).toBe(await realpath(target));
  });

  test("leaves a link that already points to the target alone", async () => {
    const target = await newTempDirectory();
    const linkPath = node_path.join(await newTempDirectory(), ".agents");
    await symlink(target, linkPath);

    await ensureAgentLink(target, linkPath);

    expect(await readlink(linkPath)).toBe(target);
  });

  test("refuses a path that holds something else, even a broken link", async () => {
    const target = await newTempDirectory();
    const home = await newTempDirectory();
    const directory = node_path.join(home, "directory");
    const broken = node_path.join(home, "broken");
    await mkdir(directory);
    await symlink(node_path.join(home, "missing"), broken);

    expect(ensureAgentLink(target, directory)).rejects.toBeInstanceOf(ScriptError);
    expect(ensureAgentLink(target, directory)).rejects.toThrow(
      new ScriptError(`link path already exists: ${directory}`)
    );
    expect(ensureAgentLink(target, broken)).rejects.toThrow(
      new ScriptError(`link path already exists: ${broken}`)
    );
  });
});

describe("setup-agents.ts", () => {
  test("links ~/.agents to the repository root, not to scripts/", async () => {
    const home = await newTempDirectory();
    // No npx on PATH: a missing lock-managed skill fails the run instead of installing globally.
    const emptyBin = await newTempDirectory();

    const result = await runScript("setup-agents.ts", { HOME: home, PATH: emptyBin });

    expect(result.stdout).toStartWith(
      `[setup-agents] repo root: ${EXPECTED_REPO_ROOT}\n` +
        `[setup-agents] link path: ${home}/.agents\n` +
        "[setup-agents] creating link...\n" +
        "[setup-agents] installing lock-managed skills...\n"
    );
    expect(await realpath(node_path.join(home, ".agents"))).toBe(
      await realpath(EXPECTED_REPO_ROOT)
    );
  });
});
