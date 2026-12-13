import { afterEach, describe, expect, test } from "bun:test";
import { chmod, readFile, readlink, stat, symlink } from "node:fs/promises";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- tests the script's own exports
import { readmeWithReferenceCommits } from "../publish-skills.ts";
import {
  commitAll,
  gitIn,
  listTree,
  newTempDirectory,
  removeTempDirectories,
  runScript,
  writeTree,
} from "./fixtures.ts";

afterEach(removeTempDirectories);

/**
 * The marker block the publish script writes, as a person would read it in a published README.
 * @param lines The commit lines, e.g. "- `references/up/lib`: `aaa`".
 * @returns The block, without surrounding newlines.
 */
function block(...lines: string[]): string {
  return [
    "<!-- publish-skills:reference-commits:start -->",
    "## Reference Commits",
    "",
    "Published against these submodule commits.",
    "",
    ...lines,
    "<!-- publish-skills:reference-commits:end -->",
  ].join("\n");
}

const COMMITS = new Map([
  ["references/up/lib", "aaa111"],
  ["references/other/repo", "bbb222"],
]);

describe("readmeWithReferenceCommits", () => {
  test("appends the commits of the submodules the README names in backticks", () => {
    const readme = "# Alpha\n\nSee `references/up/lib/skills/x/SKILL.md`.\n";

    expect(readmeWithReferenceCommits(readme, COMMITS)).toBe(
      `${readme}\n${block("- `references/up/lib`: `aaa111`")}\n`
    );
  });

  test("lists several referenced submodules sorted by path", () => {
    const readme = "Uses `references/up/lib` and `references/other/repo/x`.";

    expect(readmeWithReferenceCommits(readme, COMMITS)).toBe(
      `${readme}\n\n${block("- `references/other/repo`: `bbb222`", "- `references/up/lib`: `aaa111`")}\n`
    );
  });

  test("puts the block before a License Note heading", () => {
    const readme = "# A\n\nUses `references/up/lib`.\n\n## License Note\n\nMIT.\n";

    expect(readmeWithReferenceCommits(readme, COMMITS)).toBe(
      `# A\n\nUses \`references/up/lib\`.\n\n\n${block("- `references/up/lib`: `aaa111`")}\n\n## License Note\n\nMIT.\n`
    );
  });

  test("puts the block before a closing license-notices line", () => {
    const notice =
      "License notices for the original repositories are covered by the root `NOTICE.md`.";
    const readme = `# A\n\nUses \`references/up/lib\`.\n\n${notice}\n`;

    expect(readmeWithReferenceCommits(readme, COMMITS)).toBe(
      `# A\n\nUses \`references/up/lib\`.\n\n${block("- `references/up/lib`: `aaa111`")}\n\n${notice}\n`
    );
  });

  test("replaces a block from an earlier publish", () => {
    const readme = `# A\n\nUses \`references/up/lib\`.\n\n${block("- `references/up/lib`: `old`")}\n`;

    expect(readmeWithReferenceCommits(readme, COMMITS)).toBe(
      `# A\n\nUses \`references/up/lib\`.\n\n${block("- `references/up/lib`: `aaa111`")}\n`
    );
  });

  test("does not count a path that only starts with a submodule's name", () => {
    const readme = "# Alpha\n\nSee `references/up/library/SKILL.md`.\n";

    expect(readmeWithReferenceCommits(readme, COMMITS)).toBe(readme);
  });

  test("drops the block when the README names no submodule", () => {
    const readme = `# A\n\nNo references.\n\n${block("- `references/gone/repo`: `old`")}\n\n`;

    expect(readmeWithReferenceCommits(readme, COMMITS)).toBe("# A\n\nNo references.\n");
  });
});

describe("publish-skills.ts", () => {
  const SCRIPT = "publish-skills.ts";
  const LOCK = JSON.stringify({
    skills: {
      "agent-browser": { source: "x/agent-browser", skillPath: "skills/agent-browser/SKILL.md" },
      "pack/nested": { source: "x/pack", skillPath: "skills/vendored/nested/SKILL.md" },
    },
  });

  /**
   * A repository with two publishable skills, a referenced submodule, lock-managed outputs and
   * stale outputs.
   * @returns Its root and the submodule's commit.
   */
  async function makePublishRepo(): Promise<{ root: string; commit: string }> {
    const root = await newTempDirectory();
    await writeTree(root, {
      ".skill-lock.json": LOCK,
      ".gitmodules":
        '[submodule "lib"]\n\tpath = references/up/lib\n\turl = https://example.com/lib.git\n',
      "references/up/lib/README.md": "upstream\n",
      "in-progress/AGENTS.md": "not a skill\n",
      "in-progress/draft/notes.md": "no SKILL.md yet\n",
      "in-progress/alpha/SKILL.md": "# alpha\n",
      "in-progress/alpha/README.md": "# Alpha\n\nAdapted from `references/up/lib/skills/x`.\n",
      "in-progress/alpha/scripts/run.ts": "run\n",
      "in-progress/alpha/scripts/run.py": "run\n",
      "in-progress/alpha/scripts/tests/run.test.ts": "test\n",
      "in-progress/alpha/scripts/tests/helpers.ts": "test helper\n",
      "in-progress/alpha/scripts/check.test.ts": "test\n",
      "in-progress/alpha/scripts/test_run.py": "test\n",
      "in-progress/alpha/scripts/conftest.py": "fixture\n",
      "in-progress/alpha/scripts/__pycache__/run.cpython-315.pyc": "cache\n",
      "in-progress/alpha/scripts/run.pyc": "cache\n",
      "in-progress/alpha/.pytest_cache/v": "cache\n",
      "in-progress/alpha/.ruff_cache/v": "cache\n",
      "in-progress/alpha/.cache/v": "cache\n",
      "in-progress/beta/SKILL.md": "# beta\n",
      "skills/agent-browser/SKILL.md": "locked\n",
      "skills/vendored/nested/SKILL.md": "locked\n",
      "skills/alpha/stale.md": "earlier publish\n",
      "skills/retired/SKILL.md": "retired\n",
    });
    await symlink("SKILL.md", node_path.join(root, "in-progress/alpha/link.md"));
    await chmod(node_path.join(root, "in-progress/alpha/scripts/run.ts"), 0o755);
    const commit = commitAll(node_path.join(root, "references/up/lib"));
    // The repository records that commit for the submodule, as `git add references/up/lib` does.
    gitIn(root, "init", "--quiet");
    gitIn(root, "update-index", "--add", "--cacheinfo", `160000,${commit},references/up/lib`);
    return { root, commit };
  }

  test("replaces unmanaged skill outputs with the in-progress skills, without tests or caches", async () => {
    const { root } = await makePublishRepo();

    const result = await runScript(SCRIPT, { REPO_ROOT: root });

    expect(result).toEqual({
      exitCode: 0,
      stdout: [
        "[publish-skills] preserve lock-managed skills/agent-browser",
        "[publish-skills] remove unmanaged skills/alpha",
        "[publish-skills] remove unmanaged skills/retired",
        "[publish-skills] preserve lock-managed skills/vendored",
        "[publish-skills] publish alpha",
        "[publish-skills] publish beta",
        "[publish-skills] published 2 skill(s)",
        "",
      ].join("\n"),
      stderr: "",
    });
    expect(await listTree(node_path.join(root, "skills"))).toEqual([
      "agent-browser/SKILL.md",
      "alpha/README.md",
      "alpha/SKILL.md",
      "alpha/link.md",
      "alpha/scripts/run.py",
      "alpha/scripts/run.ts",
      "beta/SKILL.md",
      "vendored/nested/SKILL.md",
    ]);
  });

  test("keeps symlinks as relative links and executables executable", async () => {
    const { root } = await makePublishRepo();

    await runScript(SCRIPT, { REPO_ROOT: root });

    expect(await readlink(node_path.join(root, "skills/alpha/link.md"))).toBe("SKILL.md");
    const mode = (await stat(node_path.join(root, "skills/alpha/scripts/run.ts"))).mode;
    expect(mode.toString(8).slice(-3)).toBe("755");
  });

  test("records the referenced submodule's commit in the published README only", async () => {
    const { root, commit } = await makePublishRepo();

    await runScript(SCRIPT, { REPO_ROOT: root });

    expect(await readFile(node_path.join(root, "skills/alpha/README.md"), "utf8")).toBe(
      `# Alpha\n\nAdapted from \`references/up/lib/skills/x\`.\n\n${block(`- \`references/up/lib\`: \`${commit}\``)}\n`
    );
    expect(await readFile(node_path.join(root, "in-progress/alpha/README.md"), "utf8")).toBe(
      "# Alpha\n\nAdapted from `references/up/lib/skills/x`.\n"
    );
  });

  test.each(["agent-browser", "pack", "vendored"])(
    "refuses to publish over the lock-managed skill root %s and changes nothing",
    async name => {
      const { root } = await makePublishRepo();
      await writeTree(root, { [`in-progress/${name}/SKILL.md`]: "# clash\n" });
      const before = await listTree(node_path.join(root, "skills"));

      const result = await runScript(SCRIPT, { REPO_ROOT: root });

      expect(result).toEqual({
        exitCode: 1,
        stdout: "",
        stderr: `[publish-skills] refusing to overwrite lock-managed skill: skills/${name}\n`,
      });
      expect(await listTree(node_path.join(root, "skills"))).toEqual(before);
    }
  );

  test("publishes a skill whose own folder name matches a left-out pattern", async () => {
    const root = await newTempDirectory();
    await writeTree(root, {
      ".skill-lock.json": LOCK,
      "in-progress/tests/SKILL.md": "# tests\n",
      "skills/.keep": "",
    });

    const result = await runScript(SCRIPT, { REPO_ROOT: root });

    expect(result.exitCode).toBe(0);
    expect(await listTree(node_path.join(root, "skills"))).toEqual([".keep", "tests/SKILL.md"]);
  });

  test("refuses a lock file that is not a JSON object and changes nothing", async () => {
    const { root } = await makePublishRepo();
    await writeTree(root, { ".skill-lock.json": "[]" });
    const before = await listTree(node_path.join(root, "skills"));

    const result = await runScript(SCRIPT, { REPO_ROOT: root });

    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: `[publish-skills] invalid skill lock file: ${root}/.skill-lock.json\n`,
    });
    expect(await listTree(node_path.join(root, "skills"))).toEqual(before);
  });

  test("records the commit the repository has for a submodule, not a newer checkout", async () => {
    const { root, commit } = await makePublishRepo();
    const lib = node_path.join(root, "references/up/lib");
    await writeTree(lib, { "CHANGELOG.md": "newer upstream\n" });
    const newer = commitAll(lib);

    await runScript(SCRIPT, { REPO_ROOT: root });

    const readme = await readFile(node_path.join(root, "skills/alpha/README.md"), "utf8");
    expect(readme).toContain(`- \`references/up/lib\`: \`${commit}\``);
    expect(readme).not.toContain(newer);
  });

  test("fails before changing skills/ when the repository records no commit for a submodule", async () => {
    const { root } = await makePublishRepo();
    await writeTree(root, {
      ".gitmodules":
        '[submodule "lib"]\n\tpath = references/up/lib\n' +
        '[submodule "gone"]\n\tpath = references/gone/repo\n',
    });
    const before = await listTree(node_path.join(root, "skills"));

    const result = await runScript(SCRIPT, { REPO_ROOT: root });

    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "[publish-skills] no commit recorded for submodule references/gone/repo\n",
    });
    expect(await listTree(node_path.join(root, "skills"))).toEqual(before);
  });

  test("fails when no in-progress folder holds a SKILL.md", async () => {
    const root = await newTempDirectory();
    await writeTree(root, {
      ".skill-lock.json": LOCK,
      "in-progress/draft/notes.md": "draft\n",
      "skills/retired/SKILL.md": "retired\n",
    });

    const result = await runScript(SCRIPT, { REPO_ROOT: root });

    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: `[publish-skills] no publishable skills found under ${root}/in-progress\n`,
    });
    expect(await listTree(node_path.join(root, "skills"))).toEqual(["retired/SKILL.md"]);
  });

  test("fails on a missing in-progress folder, skills folder or lock file", async () => {
    const root = await newTempDirectory();
    const missing = async (): Promise<string> =>
      (await runScript(SCRIPT, { REPO_ROOT: root })).stderr;

    expect(await missing()).toBe(
      `[publish-skills] missing in-progress directory: ${root}/in-progress\n`
    );
    await writeTree(root, { "in-progress/a/SKILL.md": "# a\n" });
    expect(await missing()).toBe(`[publish-skills] missing skills directory: ${root}/skills\n`);
    await writeTree(root, { "skills/.keep": "" });
    expect(await missing()).toBe(
      `[publish-skills] missing skill lock file: ${root}/.skill-lock.json\n`
    );
  });

  test("reads and writes the folders IN_PROGRESS_DIR and SKILLS_DIR name", async () => {
    const root = await newTempDirectory();
    const elsewhere = await newTempDirectory();
    await writeTree(root, { ".skill-lock.json": LOCK });
    await writeTree(elsewhere, { "drafts/gamma/SKILL.md": "# gamma\n", "out/.keep": "" });

    const result = await runScript(SCRIPT, {
      REPO_ROOT: root,
      IN_PROGRESS_DIR: node_path.join(elsewhere, "drafts"),
      SKILLS_DIR: node_path.join(elsewhere, "out"),
    });

    expect(result.exitCode).toBe(0);
    expect(await listTree(node_path.join(elsewhere, "out"))).toEqual([".keep", "gamma/SKILL.md"]);
  });
});
