import { afterEach, describe, expect, test } from "bun:test";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- tests the script's own exports
import { ScriptError } from "../common.ts";
// oxlint-disable-next-line import/no-relative-parent-imports -- tests the script's own exports
import { lockedSkills } from "../lock.ts";
import { newTempDirectory, removeTempDirectories, writeTree } from "./fixtures.ts";

afterEach(removeTempDirectories);

/**
 * Writes a lock file in a new directory.
 * @param lock The lock file's JSON value.
 * @returns The lock file's path.
 */
async function writeLock(lock: unknown): Promise<string> {
  const root = await newTempDirectory();
  await writeTree(root, { ".skill-lock.json": JSON.stringify(lock) });
  return node_path.join(root, ".skill-lock.json");
}

describe("lockedSkills", () => {
  test("lists installable entries by name, taking source before sourceUrl", async () => {
    const lockFile = await writeLock({
      skills: {
        zeta: {
          source: "owner/zeta",
          sourceUrl: "https://example.com/zeta.git",
          sourceType: "github",
          ref: "v1.0.0",
          skillPath: "skills/zeta/SKILL.md",
        },
        alpha: { sourceUrl: "https://example.com/alpha.git", skillPath: "skills/alpha/SKILL.md" },
        "no-path": { source: "owner/no-path" },
        "no-source": { source: "", skillPath: "skills/no-source/SKILL.md" },
        "not-an-object": "owner/x",
      },
    });

    expect(await lockedSkills(lockFile)).toEqual([
      {
        name: "alpha",
        source: "https://example.com/alpha.git",
        skillPath: "skills/alpha/SKILL.md",
      },
      {
        name: "zeta",
        source: "owner/zeta",
        skillPath: "skills/zeta/SKILL.md",
        ref: "v1.0.0",
        sourceType: "github",
      },
    ]);
  });

  test("fails when the lock file is missing", async () => {
    const root = await newTempDirectory();
    const lockFile = node_path.join(root, ".skill-lock.json");

    expect(lockedSkills(lockFile)).rejects.toThrow(
      new ScriptError(`missing skill lock file: ${lockFile}`)
    );
  });

  test("fails on an empty ref or a non-string sourceType", async () => {
    const badRef = await writeLock({
      skills: { one: { source: "owner/one", skillPath: "skills/one/SKILL.md", ref: "" } },
    });
    const badType = await writeLock({
      skills: { two: { source: "owner/two", skillPath: "skills/two/SKILL.md", sourceType: 3 } },
    });

    expect(lockedSkills(badRef)).rejects.toThrow("invalid ref for lock-managed skill one");
    expect(lockedSkills(badType)).rejects.toThrow("invalid sourceType for lock-managed skill two");
  });

  test("treats a null ref as no ref", async () => {
    const lockFile = await writeLock({
      skills: { one: { source: "owner/one", skillPath: "skills/one/SKILL.md", ref: null } },
    });

    expect(await lockedSkills(lockFile)).toEqual([
      { name: "one", source: "owner/one", skillPath: "skills/one/SKILL.md" },
    ]);
  });

  test("finds nothing in a lock whose skills are not an object", async () => {
    expect(await lockedSkills(await writeLock({ skills: ["one"] }))).toEqual([]);
  });

  test("refuses a lock file that is not a JSON object", async () => {
    const lockFile = await writeLock(null);

    expect(lockedSkills(lockFile)).rejects.toThrow(
      new ScriptError(`invalid skill lock file: ${lockFile}`)
    );
  });
});
