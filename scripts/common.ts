import { stat } from "node:fs/promises";
import node_path from "node:path";

/** The repository these scripts belong to: the parent of `scripts/`. */
export const REPO_ROOT: string = node_path.resolve(import.meta.dir, "..");

/** A failure the script reports as one prefixed line on stderr, exiting 1. */
export class ScriptError extends Error {}

/**
 * Checks for a regular file, following symlinks.
 * @param path The path to check.
 * @returns Whether a regular file is there.
 */
export async function isFile(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isFile() === true;
}

/**
 * Makes a function that prints one prefixed line to stdout.
 * @param prefix The script's tag, e.g. `[publish-skills]`.
 * @returns The logging function.
 */
export function logger(prefix: string): (message: string) => void {
  return message => {
    console.log(`${prefix} ${message}`);
  };
}

/**
 * Runs a script's main: a `ScriptError` becomes one prefixed stderr line and exit code 1;
 * anything else propagates as a crash.
 * @param prefix The script's tag, e.g. `[publish-skills]`.
 * @param main The script's work.
 */
export async function runMain(prefix: string, main: () => Promise<void>): Promise<void> {
  try {
    await main();
  } catch (error) {
    if (!(error instanceof ScriptError)) {
      throw error;
    }
    console.error(`${prefix} ${error.message}`);
    process.exitCode = 1;
  }
}
