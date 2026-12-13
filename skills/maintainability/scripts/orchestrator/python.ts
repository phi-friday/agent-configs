import node_path from "node:path";

import { capture } from "./commands.ts";
import { type EngineRecord, parseRecords } from "./engines.ts";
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
  /** Shapes from this size up are compared (MNT304). */
  minShapeSize: number;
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
    JSON.stringify({ root, ...request })
  );
  if (exitCode !== 0) {
    throw new Error(`Python engine failed (exit ${exitCode}): ${stderr.trim()}`);
  }
  return parseRecords(stdout, "Python engine");
}
