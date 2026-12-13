#!/usr/bin/env bun
import { cp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import node_path from "node:path";

import { isFile, logger, REPO_ROOT, runMain, ScriptError } from "./common.ts";
import { lockedSkillRoots, resolveLockFile } from "./lock.ts";

const PUBLISH_PREFIX = "[publish-skills]";
const log = logger(PUBLISH_PREFIX);

// Tests and tool caches stay in in-progress/; published skills ship only what runs.
const TEST_PATTERNS = ["tests", "test_*.py", "conftest.py", "*.test.*"];
const CACHE_PATTERNS = ["__pycache__", "*.py[co]", ".pytest_cache", ".ruff_cache", ".cache"];
const UNPUBLISHED = [...TEST_PATTERNS, ...CACHE_PATTERNS].map(pattern => new Bun.Glob(pattern));

const START_MARKER = "<!-- publish-skills:reference-commits:start -->";
const END_MARKER = "<!-- publish-skills:reference-commits:end -->";
const COMMIT_BLOCK =
  /\n*<!-- publish-skills:reference-commits:start -->[\s\S]*?<!-- publish-skills:reference-commits:end -->\n*/gu;
const LICENSE_HEADING = "\n## License Note";
const LICENSE_LINE = /\nLicense notices for the original repositories are covered by .*\n?$/u;
const REFERENCE_PATH = /`(references\/[^`]+)`/gu;
// One `git config --get-regexp` output line: the key, whitespace, then the value.
const GIT_CONFIG_VALUE = /^\S+\s+(.+)$/u;
// One `git ls-files --stage -z` entry: mode, object, stage, then the path.
const GIT_INDEX_ENTRY = /^(\d+) ([0-9a-f]+) \d+\t(.+)$/su;
// The index mode of a submodule entry; its object is the recorded commit.
const GITLINK_MODE = "160000";

/**
 * Picks the submodules a README names in backticks, by their path or a path inside them.
 * @param text The README's text.
 * @param submodules Submodule paths, sorted.
 * @returns The named ones, in the same order.
 */
function referencedSubmodules(text: string, submodules: readonly string[]): string[] {
  const paths = [...text.matchAll(REFERENCE_PATH)].map(match => match[1] ?? "");
  return submodules.filter(submodule =>
    paths.some(path => path === submodule || path.startsWith(`${submodule}/`))
  );
}

/**
 * Removes the reference-commit block, if any.
 * @param text The README's text.
 * @returns The text without it, ending in one newline.
 */
function withoutCommitBlock(text: string): string {
  return `${text.replace(COMMIT_BLOCK, "\n").trimEnd()}\n`;
}

/**
 * Puts the block in place of an old one, before the license note, or at the end.
 * @param text The README's text.
 * @param block The new reference-commit block.
 * @returns The new text, ending in one newline.
 */
function withCommitBlock(text: string, block: string): string {
  if (text.includes(START_MARKER) && text.includes(END_MARKER)) {
    return `${withoutCommitBlock(text).trimEnd()}\n\n${block}\n`;
  }
  const heading = text.indexOf(LICENSE_HEADING);
  if (heading !== -1) {
    return `${`${text.slice(0, heading)}\n\n${block}\n${text.slice(heading)}`.trimEnd()}\n`;
  }
  const licenseLine = LICENSE_LINE.exec(text);
  if (licenseLine !== null) {
    const before = text.slice(0, licenseLine.index).trimEnd();
    const after = text.slice(licenseLine.index).trimStart();
    return `${`${before}\n\n${block}\n\n${after}`.trimEnd()}\n`;
  }
  return `${text.trimEnd()}\n\n${block}\n`;
}

/**
 * Writes the commits of the submodules a README names into its reference-commit block.
 * @param text The README's text.
 * @param commits Submodule path → its checked-out commit.
 * @returns The README's new text.
 */
export function readmeWithReferenceCommits(
  text: string,
  commits: ReadonlyMap<string, string>
): string {
  const selected = referencedSubmodules(text, [...commits.keys()].sort());
  if (selected.length === 0) {
    return withoutCommitBlock(text);
  }
  const block = [
    START_MARKER,
    "## Reference Commits",
    "",
    "Published against these submodule commits.",
    "",
    ...selected.map(submodule => `- \`${submodule}\`: \`${commits.get(submodule)}\``),
    END_MARKER,
  ].join("\n");
  return withCommitBlock(text, block);
}

export interface PublishPaths {
  repoRoot: string;
  inProgressDir: string;
  skillsDir: string;
  lockFile: string;
}

/**
 * Checks for a directory, following symlinks.
 * @param path The path to check.
 * @returns Whether a directory is there.
 */
async function isDirectory(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() === true;
}

/**
 * Lists the directories directly inside a directory, following symlinks.
 * @param directory The directory to list.
 * @returns Their names, sorted.
 */
async function childDirectories(directory: string): Promise<string[]> {
  const names = await readdir(directory);
  const isChildDirectory = await Promise.all(
    names.map(name => isDirectory(node_path.join(directory, name)))
  );
  return names.filter((_, index) => isChildDirectory[index] === true).sort();
}

/**
 * Runs git and returns what it printed.
 * @param args git's arguments.
 * @param cwd The directory to run in.
 * @returns Its exit code and trimmed stdout.
 */
async function runGit(args: string[], cwd: string): Promise<{ exitCode: number; stdout: string }> {
  const child = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "inherit" });
  const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { exitCode, stdout: stdout.trim() };
}

/**
 * Reads the commit the repository records for each submodule: its index entry, which
 * `git add references/<path>` moves once the skills reflect a newer upstream. A newer commit merely
 * checked out in the submodule is not reflected yet, so it is not what the skills were published
 * against.
 * @param repoRoot The repository root, holding `.gitmodules`.
 * @returns Submodule path → commit; empty without `.gitmodules`.
 */
async function submoduleCommits(repoRoot: string): Promise<Map<string, string>> {
  const gitmodules = node_path.join(repoRoot, ".gitmodules");
  if (!(await isFile(gitmodules))) {
    return new Map();
  }
  const config = await runGit(
    ["config", "--file", gitmodules, "--get-regexp", String.raw`^submodule\..*\.path$`],
    repoRoot
  );
  const submodules = (config.exitCode === 0 ? config.stdout.split("\n") : [])
    .map(line => GIT_CONFIG_VALUE.exec(line)?.[1])
    .filter(path => path !== undefined);
  if (submodules.length === 0) {
    return new Map();
  }
  const index = await runGit(["ls-files", "--stage", "-z", "--", ...submodules], repoRoot);
  const recorded = new Map<string, string>();
  for (const entry of index.stdout.split("\0")) {
    const [, mode, commit, path] = GIT_INDEX_ENTRY.exec(entry) ?? [];
    if (mode === GITLINK_MODE && commit !== undefined && path !== undefined) {
      recorded.set(path, commit);
    }
  }
  const unrecorded = submodules.find(submodule => !recorded.has(submodule));
  if (unrecorded !== undefined) {
    throw new ScriptError(`no commit recorded for submodule ${unrecorded}`);
  }
  return recorded;
}

/**
 * Copies one skill into `skills/`, leaving out tests and caches, and stamps its README.
 * @param source The skill's in-progress folder.
 * @param destination Its folder under `skills/`, which must not exist.
 * @param commits Submodule path → commit, for the README.
 */
async function publishSkill(
  source: string,
  destination: string,
  commits: ReadonlyMap<string, string>
): Promise<void> {
  await cp(source, destination, {
    recursive: true,
    verbatimSymlinks: true,
    preserveTimestamps: true,
    force: false,
    errorOnExist: true,
    filter: path =>
      path === source || !UNPUBLISHED.some(pattern => pattern.match(node_path.basename(path))),
  });
  const readme = node_path.join(destination, "README.md");
  if (await isFile(readme)) {
    await writeFile(readme, readmeWithReferenceCommits(await readFile(readme, "utf8"), commits));
  }
}

/**
 * Replaces every unmanaged folder in `skills/` with the in-progress skills.
 * @param paths Where the skills come from and go.
 */
export async function publish(paths: PublishPaths): Promise<void> {
  const { inProgressDir, skillsDir, lockFile } = paths;
  if (!(await isDirectory(inProgressDir))) {
    throw new ScriptError(`missing in-progress directory: ${inProgressDir}`);
  }
  if (!(await isDirectory(skillsDir))) {
    throw new ScriptError(`missing skills directory: ${skillsDir}`);
  }
  if (!(await isFile(lockFile))) {
    throw new ScriptError(`missing skill lock file: ${lockFile}`);
  }
  const lockedRoots = await lockedSkillRoots(lockFile);
  const candidates = await childDirectories(inProgressDir);
  const hasSkill = await Promise.all(
    candidates.map(name => isFile(node_path.join(inProgressDir, name, "SKILL.md")))
  );
  const skills = candidates.filter((_, index) => hasSkill[index] === true);
  if (skills.length === 0) {
    throw new ScriptError(`no publishable skills found under ${inProgressDir}`);
  }
  const clash = skills.find(skill => lockedRoots.has(skill));
  if (clash !== undefined) {
    throw new ScriptError(`refusing to overwrite lock-managed skill: skills/${clash}`);
  }
  const commits = await submoduleCommits(paths.repoRoot);

  const existing = await childDirectories(skillsDir);
  for (const skill of existing) {
    log(
      lockedRoots.has(skill)
        ? `preserve lock-managed skills/${skill}`
        : `remove unmanaged skills/${skill}`
    );
  }
  await Promise.all(
    existing
      .filter(skill => !lockedRoots.has(skill))
      .map(skill => rm(node_path.join(skillsDir, skill), { recursive: true, force: true }))
  );

  for (const skill of skills) {
    log(`publish ${skill}`);
  }
  await Promise.all(
    skills.map(skill =>
      publishSkill(node_path.join(inProgressDir, skill), node_path.join(skillsDir, skill), commits)
    )
  );
  log(`published ${skills.length} skill(s)`);
}

if (import.meta.main) {
  await runMain(PUBLISH_PREFIX, async () => {
    const repoRoot = node_path.resolve(process.env.REPO_ROOT || REPO_ROOT);
    await publish({
      repoRoot,
      inProgressDir: node_path.resolve(
        process.env.IN_PROGRESS_DIR || node_path.join(repoRoot, "in-progress")
      ),
      skillsDir: node_path.resolve(process.env.SKILLS_DIR || node_path.join(repoRoot, "skills")),
      lockFile: await resolveLockFile(repoRoot, process.env.LOCK_FILE),
    });
  });
}
