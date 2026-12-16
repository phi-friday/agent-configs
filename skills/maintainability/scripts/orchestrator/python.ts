import { readdir, stat } from "node:fs/promises";
import node_path from "node:path";

import { capture } from "./commands.ts";
import { type EngineRecord, MIN_SHAPE_SIZE, parseRecords } from "./engines.ts";
import type { Affix } from "./names.ts";
import { PYTHON } from "./versions.ts";

/** The skill's `scripts` directory, which holds the `python` engine package. */
const SCRIPTS = node_path.join(import.meta.dir, "..");

/** What the Python engine is asked to check. */
export interface PythonRequest {
  /** Python files to check, relative to the root. */
  files: readonly string[];
  /** Rule codes enabled for this run. */
  codes: readonly string[];
  /** Every Python file of the repository, for import resolution. */
  modules: readonly string[];
  /** The repository's ruff `src` directories. */
  src: readonly string[];
  /** Banned-api prefilters: names outside every `[prefix, suffix]` are not reported. */
  apis: readonly Affix[];
  /** Module-level-only prefilters, in the same form. */
  calls: readonly Affix[];
  /** Each Python project folder ("" for the root) and its site-packages (MNT203). */
  libraries: readonly (readonly [string, string])[];
}

/**
 * The site-packages of the root's `.venv` and of each folder's beside a `pyproject.toml`
 * (uv's default place). Libraries installed elsewhere are not read.
 * @param root Repository root.
 * @param files Every repository file.
 * @returns Each project folder ("" for the root) and its site-packages, absolute.
 */
export async function findLibraries(
  root: string,
  files: readonly string[]
): Promise<[string, string][]> {
  const projects = new Set([
    "",
    ...files
      .filter(file => node_path.posix.basename(file) === "pyproject.toml")
      .map(file => node_path.posix.dirname(file))
      .map(folder => (folder === "." ? "" : folder)),
  ]);
  const found = await Promise.all(
    [...projects].toSorted().map(async project => {
      const venv = node_path.join(root, project, ".venv");
      // POSIX: `lib/python3.x/site-packages`; Windows: `Lib/site-packages`.
      const versions = await readdir(node_path.join(venv, "lib")).catch(() => []);
      const sites = [
        ...versions
          .filter(name => name.startsWith("python"))
          .toSorted()
          .map(name => node_path.join(venv, "lib", name, "site-packages")),
        node_path.join(venv, "Lib", "site-packages"),
      ];
      const present = await Promise.all(
        // noqa: MNT304 -- the skill imports nothing outside its own folder
        sites.map(async site => (await stat(site).catch(() => null))?.isDirectory() === true)
      );
      return sites.flatMap((site, index): [string, string][] =>
        present[index] === true ? [[project, site]] : []
      );
    })
  );
  return found.flat();
}

/**
 * Runs the Python engine on the skill's pinned free-threaded Python.
 * `--no-project --no-config` keeps uv from reading or creating anything in the checked
 * repository; `-B` keeps Python from writing bytecode into the skill folder.
 * @param root Repository root.
 * @param request Files and rules to check.
 * @returns The engine's records.
 * @throws {Error} When the engine fails.
 */
export async function runPython(root: string, request: PythonRequest): Promise<EngineRecord[]> {
  if (request.files.length === 0) {
    return [];
  }
  const version = `${PYTHON.major}.${PYTHON.minor}t`;
  const { stdout, stderr, exitCode } = await capture(
    [
      "uv",
      "run",
      "--no-project",
      "--no-config",
      "--python",
      version,
      "python",
      "-B",
      "-E",
      "-s",
      "-m",
      "python.run",
    ],
    // `-m python.run` finds the engine package from here, not from the checked repository.
    SCRIPTS,
    JSON.stringify({ root, minShapeSize: MIN_SHAPE_SIZE, ...request })
  );
  if (exitCode !== 0) {
    throw new Error(`Python engine failed (exit ${exitCode}): ${stderr.trim()}`);
  }
  return parseRecords(stdout, "Python engine");
}
