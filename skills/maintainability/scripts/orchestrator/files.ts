import node_path from "node:path";

import { capture, ripgrep } from "./commands.ts";

/**
 * Finds the repository root the config and every glob are relative to.
 * @param cwd Directory the check was started in.
 * @returns The git top level, or `cwd` outside a git repository.
 */
export async function findRoot(cwd: string): Promise<string> {
  const { stdout, exitCode } = await capture(["git", "rev-parse", "--show-toplevel"], cwd);
  return exitCode === 0 ? stdout.trim() : cwd;
}

/**
 * Lists the repository's files with `rg --files`, which honors .gitignore.
 * @param root Repository root.
 * @returns Paths relative to `root`, sorted.
 */
export async function listFiles(root: string): Promise<string[]> {
  const stdout = await ripgrep(root, ["--files"]);
  return stdout
    .split("\n")
    .filter(line => line !== "")
    .sort();
}

/**
 * Code-unit order, as `listFiles` sorts paths; the same in every locale.
 * @param first One string.
 * @param second Another string.
 * @returns Negative, zero or positive, as `Array.prototype.sort` expects.
 */
export function compare(first: string, second: string): number {
  return first < second ? -1 : Number(first > second);
}

/**
 * A path as records and findings name it: relative to the root, with `/` separators.
 * @param root Repository root.
 * @param file An absolute path.
 * @returns The repository path.
 */
export function repoPath(root: string, file: string): string {
  return node_path.relative(root, file).split(node_path.sep).join("/");
}
