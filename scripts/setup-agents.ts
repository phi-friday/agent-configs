#!/usr/bin/env bun
import { lstat, stat, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import node_path from "node:path";

import { logger, REPO_ROOT, runMain, ScriptError } from "./common.ts";
import { installMissingLockedSkills } from "./install-locked-skills.ts";
import { resolveLockFile } from "./lock.ts";

const SETUP_PREFIX = "[setup-agents]";
const log = logger(SETUP_PREFIX);

/**
 * Tells whether two paths reach the same directory, following links.
 * @param left One path.
 * @param right The other.
 * @returns Whether both are the same existing directory.
 */
async function isSameDirectory(left: string, right: string): Promise<boolean> {
  const [leftStat, rightStat] = await Promise.all([
    stat(left, { bigint: true }).catch(() => null),
    stat(right, { bigint: true }).catch(() => null),
  ]);
  return (
    leftStat?.isDirectory() === true &&
    rightStat !== null &&
    leftStat.dev === rightStat.dev &&
    leftStat.ino === rightStat.ino
  );
}

/**
 * Creates a directory symlink; on Windows without symlink rights, a directory junction instead.
 * @param target The directory to link to.
 * @param linkPath Where the link goes.
 */
async function createDirectoryLink(target: string, linkPath: string): Promise<void> {
  try {
    await symlink(target, linkPath, "dir");
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (process.platform !== "win32") {
      throw new ScriptError(`failed to create symlink: ${linkPath} -> ${target}: ${reason}`);
    }
    log(`symlink failed; creating Windows directory junction instead: ${reason}`);
    await symlink(target, linkPath, "junction").catch((junctionError: unknown) => {
      throw new ScriptError(
        `failed to create directory junction: ${linkPath} -> ${target}: ${String(junctionError)}`
      );
    });
  }
}

/**
 * Makes `linkPath` a directory link to `target`, unless it already is one.
 * @param target The directory to link to.
 * @param linkPath Where the link goes.
 */
export async function ensureAgentLink(target: string, linkPath: string): Promise<void> {
  log(`repo root: ${target}`);
  log(`link path: ${linkPath}`);

  if ((await lstat(linkPath).catch(() => null)) !== null) {
    if (await isSameDirectory(linkPath, target)) {
      log("link path already points to this repo");
      return;
    }
    throw new ScriptError(`link path already exists: ${linkPath}`);
  }

  log("creating link...");
  await createDirectoryLink(target, linkPath);
  if (!(await isSameDirectory(linkPath, target))) {
    throw new ScriptError(`created link does not point to this repo: ${linkPath}`);
  }
}

if (import.meta.main) {
  await runMain(SETUP_PREFIX, async () => {
    const linkPath = node_path.join(homedir(), ".agents");

    await ensureAgentLink(REPO_ROOT, linkPath);
    log("installing lock-managed skills...");
    await installMissingLockedSkills(REPO_ROOT, await resolveLockFile(REPO_ROOT));

    log("done");
    log(`${linkPath} -> ${REPO_ROOT}`);
  });
}
