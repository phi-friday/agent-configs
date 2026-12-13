#!/usr/bin/env bun
import { homedir } from "node:os";
import node_path from "node:path";

import { $ } from "bun";

import { isFile, logger, REPO_ROOT, runMain, ScriptError } from "./common.ts";
import { type LockedSkill, lockedSkills, resolveLockFile } from "./lock.ts";

const INSTALL_PREFIX = "[install-locked-skills]";
const log = logger(INSTALL_PREFIX);

/**
 * Names what `skills add` installs a skill from: a local path, or a remote source at its ref.
 * @param skill The lock-managed skill.
 * @param repoRoot The directory a relative local source is relative to.
 * @returns The source argument.
 */
export function installSource(skill: LockedSkill, repoRoot: string): string {
  if (skill.sourceType === "local") {
    const expanded =
      skill.source === "~" || skill.source.startsWith("~/")
        ? node_path.join(homedir(), skill.source.slice(1))
        : skill.source;
    return node_path.resolve(repoRoot, expanded);
  }
  if (skill.ref === undefined) {
    return skill.source;
  }
  if (skill.ref.includes("#")) {
    throw new ScriptError(`invalid ref for lock-managed skill ${skill.name}: ${skill.ref}`);
  }
  const separator = skill.source.lastIndexOf("#");
  if (separator === -1) {
    return `${skill.source}#${skill.ref}`;
  }
  const existingRef = skill.source.slice(separator + 1);
  if (existingRef === skill.ref) {
    return skill.source;
  }
  throw new ScriptError(
    `conflicting refs for lock-managed skill ${skill.name}: ` +
      `source has ${existingRef}, metadata has ${skill.ref}`
  );
}

/**
 * Lists the lock-managed skills that `skills/` does not hold yet.
 * @param repoRoot The repository root.
 * @param lockFile The lock file's path.
 * @returns The missing skills, sorted by name.
 */
async function missingLockedSkills(repoRoot: string, lockFile: string): Promise<LockedSkill[]> {
  const skills = await lockedSkills(lockFile);
  const installed = await Promise.all(
    skills.map(skill => isFile(node_path.join(repoRoot, "skills", skill.name, "SKILL.md")))
  );
  return skills.filter((_, index) => installed[index] !== true);
}

/**
 * Runs `npx skills add` for skills from one source, globally for the codex agent.
 * @param source Where `skills add` installs from.
 * @param skills The skills to install from it.
 * @param cwd The directory to run in.
 * @returns npx's exit code.
 */
async function addSkills(source: string, skills: LockedSkill[], cwd: string): Promise<number> {
  const npx = Bun.which("npx");
  if (npx === null) {
    throw new ScriptError("missing npx executable; install Node.js/npm before running setup");
  }
  const names = skills.map(skill => skill.name);
  // Bun's shell, not Bun.spawn: npx is a .cmd script on Windows, which needs a shell to start.
  const result =
    await $`${npx} --yes skills add ${source} --skill ${names} --global --agent codex --yes --full-depth`
      .cwd(cwd)
      .nothrow();
  return result.exitCode;
}

/**
 * Installs the lock-managed skills that are missing, one `npx skills add` per source.
 * @param repoRoot The repository root; its `skills/<name>/SKILL.md` marks a skill as installed.
 * @param lockFile The lock file's path.
 * @returns The skills it installed.
 */
export async function installMissingLockedSkills(
  repoRoot: string,
  lockFile: string
): Promise<LockedSkill[]> {
  const missing = await missingLockedSkills(repoRoot, lockFile);
  if (missing.length === 0) {
    log("all lock-managed skills are installed");
    return [];
  }
  const bySource = new Map<string, LockedSkill[]>();
  for (const skill of missing) {
    const source = installSource(skill, repoRoot);
    bySource.set(source, [...(bySource.get(source) ?? []), skill]);
  }
  for (const source of [...bySource.keys()].sort()) {
    const skills = bySource.get(source) ?? [];
    const names = skills.map(skill => skill.name).join(", ");
    log(`install missing lock-managed skill(s): ${names}`);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one install at a time: they share ~/.agents
    const exitCode = await addSkills(source, skills, repoRoot);
    if (exitCode !== 0) {
      throw new ScriptError(`failed to install lock-managed skill(s) (${exitCode}): ${names}`);
    }
  }
  return missing;
}

if (import.meta.main) {
  await runMain(INSTALL_PREFIX, async () => {
    const repoRoot = node_path.resolve(process.env.REPO_ROOT || REPO_ROOT);
    await installMissingLockedSkills(
      repoRoot,
      await resolveLockFile(repoRoot, process.env.LOCK_FILE)
    );
  });
}
