import { afterEach, describe, expect, test } from "bun:test";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- tests the script's own exports
import { ScriptError } from "../common.ts";
// oxlint-disable-next-line import/no-relative-parent-imports -- tests the script's own exports
import { installSource } from "../install-locked-skills.ts";
import {
  fakeNpx,
  newTempDirectory,
  readNpxCalls,
  removeTempDirectories,
  runScript,
  writeTree,
} from "./fixtures.ts";

afterEach(removeTempDirectories);

describe("installSource", () => {
  const remote = { name: "one", source: "owner/one", skillPath: "skills/one/SKILL.md" };

  test("installs a remote source at its locked ref", () => {
    expect(installSource({ ...remote, ref: "v1.2.0" }, "/repo")).toBe("owner/one#v1.2.0");
    expect(installSource(remote, "/repo")).toBe("owner/one");
  });

  test("keeps a source that already names the locked ref", () => {
    expect(installSource({ ...remote, source: "owner/one#v1", ref: "v1" }, "/repo")).toBe(
      "owner/one#v1"
    );
  });

  test("fails when the source names a different ref than the lock", () => {
    expect(() => installSource({ ...remote, source: "owner/one#v0", ref: "v1" }, "/repo")).toThrow(
      new ScriptError("conflicting refs for lock-managed skill one: source has v0, metadata has v1")
    );
  });

  test("fails on a ref that contains #", () => {
    expect(() => installSource({ ...remote, ref: "v1#x" }, "/repo")).toThrow(
      new ScriptError("invalid ref for lock-managed skill one: v1#x")
    );
  });

  test("resolves a local source against the repository root or home, ignoring ref", () => {
    const local = { ...remote, sourceType: "local", ref: "v1" };

    expect(installSource({ ...local, source: "vendor/one" }, "/repo")).toBe("/repo/vendor/one");
    expect(installSource({ ...local, source: "~/one" }, "/repo")).toBe(
      node_path.join(homedir(), "one")
    );
    expect(installSource({ ...local, source: "/opt/x/../one" }, "/repo")).toBe("/opt/one");
  });
});

describe("install-locked-skills.ts", () => {
  const SCRIPT = "install-locked-skills.ts";

  /**
   * The arguments `npx` gets to install skills from one source.
   * @param source The source argument.
   * @param names The skills' names.
   * @returns The arguments after `npx`.
   */
  function addArgs(source: string, ...names: string[]): string[] {
    return [
      "--yes",
      "skills",
      "add",
      source,
      "--skill",
      ...names,
      "--global",
      "--agent",
      "codex",
      "--yes",
      "--full-depth",
    ];
  }

  /**
   * A repository whose lock lists `skills` and whose `skills/` holds `installed`.
   * @param skills Skill name → lock entry.
   * @param installed Names of skills already in `skills/`.
   * @param lockName The lock file's name.
   * @returns The repository root.
   */
  async function makeRepo(
    skills: Record<string, unknown>,
    installed: string[] = [],
    lockName = ".skill-lock.json"
  ): Promise<string> {
    const root = await newTempDirectory();
    await writeTree(root, {
      [lockName]: JSON.stringify({ version: 3, skills }),
      ...Object.fromEntries(installed.map(name => [`skills/${name}/SKILL.md`, `# ${name}\n`])),
    });
    return root;
  }

  test("with every locked skill present, installs nothing", async () => {
    const root = await makeRepo(
      { one: { source: "owner/one", skillPath: "skills/one/SKILL.md" } },
      ["one"]
    );
    const npx = await fakeNpx();

    const result = await runScript(SCRIPT, { REPO_ROOT: root, PATH: npx.bin });

    expect(result).toEqual({
      exitCode: 0,
      stdout: "[install-locked-skills] all lock-managed skills are installed\n",
      stderr: "",
    });
    expect(await readNpxCalls(npx.log)).toEqual([]);
  });

  test("installs the missing skills with one npx call per source, from the repository root", async () => {
    const root = await makeRepo(
      {
        solo: { source: "owner/solo", skillPath: "skills/solo/SKILL.md" },
        "pack-b": { source: "owner/pack", ref: "v2", skillPath: "skills/b/SKILL.md" },
        "pack-a": { source: "owner/pack", ref: "v2", skillPath: "skills/a/SKILL.md" },
        present: { source: "owner/present", skillPath: "skills/present/SKILL.md" },
      },
      ["present"]
    );
    const npx = await fakeNpx();

    const result = await runScript(SCRIPT, { REPO_ROOT: root, PATH: npx.bin });

    expect(result).toEqual({
      exitCode: 0,
      stdout:
        "[install-locked-skills] install missing lock-managed skill(s): pack-a, pack-b\n" +
        "[install-locked-skills] install missing lock-managed skill(s): solo\n",
      stderr: "",
    });
    const cwd = await realpath(root);
    expect(await readNpxCalls(npx.log)).toEqual([
      { cwd, args: addArgs("owner/pack#v2", "pack-a", "pack-b") },
      { cwd, args: addArgs("owner/solo", "solo") },
    ]);
  });

  test("stops at the first failed install and reports its exit code", async () => {
    const root = await makeRepo({
      first: { source: "owner/a", skillPath: "skills/first/SKILL.md" },
      second: { source: "owner/b", skillPath: "skills/second/SKILL.md" },
    });
    const npx = await fakeNpx(3);

    const result = await runScript(SCRIPT, { REPO_ROOT: root, PATH: npx.bin });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(
      "[install-locked-skills] failed to install lock-managed skill(s) (3): first\n"
    );
    expect(await readNpxCalls(npx.log)).toEqual([
      { cwd: await realpath(root), args: addArgs("owner/a", "first") },
    ]);
  });

  test("fails with a hint when npx is not on PATH", async () => {
    const root = await makeRepo({ one: { source: "owner/one", skillPath: "skills/one/SKILL.md" } });
    const emptyBin = await newTempDirectory();

    const result = await runScript(SCRIPT, { REPO_ROOT: root, PATH: emptyBin });

    expect(result).toEqual({
      exitCode: 1,
      stdout: "[install-locked-skills] install missing lock-managed skill(s): one\n",
      stderr:
        "[install-locked-skills] missing npx executable; install Node.js/npm before running setup\n",
    });
  });

  test("reads the legacy skill-lock.json when .skill-lock.json is absent", async () => {
    const root = await makeRepo(
      { legacy: { source: "owner/legacy", skillPath: "skills/legacy/SKILL.md" } },
      [],
      "skill-lock.json"
    );
    const npx = await fakeNpx();

    const result = await runScript(SCRIPT, { REPO_ROOT: root, PATH: npx.bin });

    expect(result.exitCode).toBe(0);
    expect(await readNpxCalls(npx.log)).toEqual([
      { cwd: await realpath(root), args: addArgs("owner/legacy", "legacy") },
    ]);
  });

  test("reads the lock file LOCK_FILE names", async () => {
    const root = await makeRepo({ ignored: { source: "owner/x", skillPath: "skills/x/SKILL.md" } });
    const elsewhere = await makeRepo({
      chosen: { source: "owner/chosen", skillPath: "skills/chosen/SKILL.md" },
    });
    const npx = await fakeNpx();

    const result = await runScript(SCRIPT, {
      REPO_ROOT: root,
      LOCK_FILE: node_path.join(elsewhere, ".skill-lock.json"),
      PATH: npx.bin,
    });

    expect(result.exitCode).toBe(0);
    expect((await readNpxCalls(npx.log)).map(call => call.args)).toEqual([
      addArgs("owner/chosen", "chosen"),
    ]);
  });

  test("fails when there is no lock file", async () => {
    const root = await newTempDirectory();

    const result = await runScript(SCRIPT, { REPO_ROOT: root });

    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: `[install-locked-skills] missing skill lock file: ${root}/.skill-lock.json\n`,
    });
  });
});
