import node_path from "node:path";

import { isTable, parseToml } from "./parsed.ts";
import type { Finding } from "./report.ts";
import { PYTHON } from "./versions.ts";

/** The repository's ruff settings the skill reuses. */
export interface RuffConfig {
  path: string;
  targetVersion?: string;
  /** `src` as written: directories relative to the root, globs allowed. */
  src?: string[];
}

/** ruff's default `src`. */
const DEFAULT_SRC = [".", "src"];

/** ruff's own precedence for config files in one directory; pyproject.toml counts only with [tool.ruff]. */
const RUFF_FILES = [".ruff.toml", "ruff.toml", "pyproject.toml"] as const;

async function readRuffFile(
  root: string,
  path: (typeof RUFF_FILES)[number]
): Promise<Record<string, unknown> | undefined> {
  const file = Bun.file(node_path.join(root, path));
  if (!(await file.exists())) {
    return undefined;
  }
  const raw = parseToml(await file.text());
  if (path !== "pyproject.toml") {
    return raw;
  }
  const ruff = isTable(raw.tool) ? raw.tool.ruff : undefined;
  return isTable(ruff) ? ruff : undefined;
}

/**
 * Reads the repository's root ruff config. Subdirectory configs and `extend` are not followed.
 * @param root Repository root.
 * @returns The settings the skill reuses, or undefined when the root has no ruff config.
 */
export async function readRuffConfig(root: string): Promise<RuffConfig | undefined> {
  const candidates = await Promise.all(
    RUFF_FILES.map(async path => ({ path, settings: await readRuffFile(root, path) }))
  );
  const found = candidates.find(candidate => candidate.settings !== undefined);
  if (found === undefined) {
    return undefined;
  }
  const target = found.settings?.["target-version"];
  const src = found.settings?.src;
  return {
    path: found.path,
    targetVersion: typeof target === "string" ? target : undefined,
    src: Array.isArray(src) ? src.filter(item => typeof item === "string") : undefined,
  };
}

/**
 * Reads a ruff target-version.
 * @param target A value such as `"py315"`.
 * @returns `[3, 15]`, or undefined for values ruff itself would reject.
 */
function parseTarget(target: string): [number, number] | undefined {
  const match = /^py(\d)(\d+)$/u.exec(target);
  return match === null ? undefined : [Number(match[1]), Number(match[2])];
}

/**
 * Fails when the repository targets a newer Python than the one the skill parses with.
 * @param ruff The repository's ruff settings.
 * @returns One MNT002 on the ruff config, or nothing.
 */
export function targetVersionFindings(ruff: RuffConfig | undefined): Finding[] {
  const target = ruff?.targetVersion === undefined ? undefined : parseTarget(ruff.targetVersion);
  if (ruff === undefined || target === undefined) {
    return [];
  }
  const [major, minor] = target;
  if (major < PYTHON.major || (major === PYTHON.major && minor <= PYTHON.minor)) {
    return [];
  }
  return [
    {
      code: "MNT002",
      path: ruff.path,
      message:
        `target-version "${ruff.targetVersion}" is newer than the skill's Python ` +
        `${PYTHON.major}.${PYTHON.minor}; raise the skill's pinned Python to parse this repository`,
    },
  ];
}

/**
 * The directories ruff's `src` names, globs expanded against the repository's directories.
 * @param ruff The repository's ruff settings.
 * @param files Every repository file, relative to the root.
 * @returns Directories relative to the root; "." is the root.
 */
export function sourceRoots(ruff: RuffConfig | undefined, files: readonly string[]): string[] {
  const directories = new Set(
    files.flatMap(file => {
      const parts = file.split("/").slice(0, -1);
      return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
    })
  );
  return (ruff?.src ?? DEFAULT_SRC).flatMap(entry => {
    if (!/[*?[{]/u.test(entry)) {
      return [entry];
    }
    const glob = new Bun.Glob(entry);
    return [...directories].filter(directory => glob.match(directory)).sort();
  });
}
