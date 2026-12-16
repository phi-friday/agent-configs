import { readFile } from "node:fs/promises";
import node_path from "node:path";

import { isFile, ScriptError } from "./common.ts";

export interface LockedSkill {
  name: string;
  source: string;
  skillPath: string;
  ref?: string;
  sourceType?: string;
}

type JsonObject = Record<string, unknown>;

/**
 * Tells a JSON object from arrays, null and scalars.
 * @param value A parsed JSON value.
 * @returns Whether it is an object.
 */
function isJsonObject(value: unknown): value is JsonObject {
  // noqa: MNT304 -- in-progress skills are self-contained, so they cannot share this
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Picks the skill lock file: `.skill-lock.json`, or the legacy `skill-lock.json` when only that
 * one exists.
 * @param repoRoot The repository root.
 * @param override A lock file path that replaces `.skill-lock.json` (the `LOCK_FILE` variable).
 * @returns The lock file's absolute path; it may not exist.
 */
export async function resolveLockFile(repoRoot: string, override?: string): Promise<string> {
  const lockFile = node_path.resolve(override || node_path.join(repoRoot, ".skill-lock.json"));
  const legacyLock = node_path.join(repoRoot, "skill-lock.json");
  return !(await isFile(lockFile)) && (await isFile(legacyLock)) ? legacyLock : lockFile;
}

/**
 * Reads an optional lock entry field that, when present, must be a non-empty string.
 * @param metadata The skill's lock entry.
 * @param key The field's name.
 * @param name The skill's name, for the error.
 * @returns The value, or undefined when the field is absent or null.
 */
function optionalText(metadata: JsonObject, key: string, name: string): string | undefined {
  const value = metadata[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== "string" || value === "") {
    throw new ScriptError(`invalid ${key} for lock-managed skill ${name}`);
  }
  return value;
}

/**
 * Builds a skill from its lock entry.
 * @param name The skill's name.
 * @param metadata Its lock entry.
 * @returns The skill, or undefined when the entry has no source or skill path.
 */
function lockedSkillFromMetadata(name: string, metadata: JsonObject): LockedSkill | undefined {
  const { source, sourceUrl, skillPath } = metadata;
  const installFrom =
    typeof source === "string" && source !== ""
      ? source
      : typeof sourceUrl === "string" && sourceUrl !== ""
        ? sourceUrl
        : undefined;
  if (installFrom === undefined || typeof skillPath !== "string" || skillPath === "") {
    return undefined;
  }
  const ref = optionalText(metadata, "ref", name);
  const sourceType = optionalText(metadata, "sourceType", name);
  return {
    name,
    source: installFrom,
    skillPath,
    ...(ref === undefined ? {} : { ref }),
    ...(sourceType === undefined ? {} : { sourceType }),
  };
}

/**
 * Reads the lock file's skill entries.
 * @param lockFile The lock file's path.
 * @returns Skill name → lock entry; empty when the lock has no `skills` object.
 * @throws {ScriptError} When the file is missing or is not a JSON object.
 */
async function readLockEntries(lockFile: string): Promise<JsonObject> {
  if (!(await isFile(lockFile))) {
    throw new ScriptError(`missing skill lock file: ${lockFile}`);
  }
  const lock: unknown = JSON.parse(await readFile(lockFile, "utf8"));
  if (!isJsonObject(lock)) {
    throw new ScriptError(`invalid skill lock file: ${lockFile}`);
  }
  return isJsonObject(lock.skills) ? lock.skills : {};
}

/**
 * Reads the skills the lock file can install.
 * @param lockFile The lock file's path.
 * @returns The skills, sorted by name.
 */
export async function lockedSkills(lockFile: string): Promise<LockedSkill[]> {
  const skills = await readLockEntries(lockFile);
  const locked: LockedSkill[] = [];
  for (const name of Object.keys(skills).sort()) {
    const metadata = skills[name];
    const skill =
      name !== "" && isJsonObject(metadata) ? lockedSkillFromMetadata(name, metadata) : undefined;
    if (skill !== undefined) {
      locked.push(skill);
    }
  }
  return locked;
}

/**
 * Names the `skills/` roots the lock file owns: each skill name's first segment, and the folder
 * under `skills/` its skillPath points into.
 * @param lockFile The lock file's path.
 * @returns The root names.
 */
export async function lockedSkillRoots(lockFile: string): Promise<Set<string>> {
  const roots = new Set<string>();
  for (const [name, metadata] of Object.entries(await readLockEntries(lockFile))) {
    if (name !== "") {
      roots.add(name.split("/")[0] ?? name);
    }
    const skillPath = isJsonObject(metadata) ? metadata.skillPath : undefined;
    if (typeof skillPath !== "string" || skillPath.startsWith("/")) {
      continue;
    }
    const [top, root] = skillPath.split("/").filter(part => part !== "" && part !== ".");
    if (top === "skills" && root !== undefined) {
      roots.add(root);
    }
  }
  return roots;
}
