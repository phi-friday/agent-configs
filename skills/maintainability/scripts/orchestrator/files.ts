import node_path from "node:path";

import { capture, ripgrep } from "./commands.ts";
import type { ImportRecord, SpecifierRecord } from "./engines.ts";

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
 * File order, then line order.
 * @param first A record placed in a file.
 * @param second Another.
 * @returns Negative, zero or positive, as `Array.prototype.sort` expects.
 */
export function byPlace(
  first: { file: string; line: number },
  second: { file: string; line: number }
): number {
  return compare(first.file, second.file) || first.line - second.line;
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

const RESOLVER = node_path.join(import.meta.dir, "..", "resolve.ts");

function isResults(value: unknown): value is (string | null)[] {
  return Array.isArray(value) && value.every(item => item === null || typeof item === "string");
}

/**
 * Resolves TypeScript import specifiers to repository files, for the rules in `IMPORT_CODES`
 * and for the names MNT304 reads from other modules. Each distinct directory and specifier is
 * resolved once; package, built-in and missing targets are dropped.
 * @param root Repository root.
 * @param files Every repository file, relative to the root.
 * @param specifiers Specifier facts from the TypeScript engine.
 * @returns Import facts whose target is a repository file.
 * @throws {Error} When the resolver fails.
 */
export async function resolveSpecifiers(
  root: string,
  files: readonly string[],
  specifiers: readonly SpecifierRecord[]
): Promise<ImportRecord[]> {
  if (specifiers.length === 0) {
    return [];
  }
  const key = (fact: SpecifierRecord): string =>
    JSON.stringify([node_path.join(root, node_path.posix.dirname(fact.file)), fact.module]);
  const pairs = [...new Set(specifiers.map(fact => key(fact)))];
  const { stdout, stderr, exitCode } = await capture(
    [process.execPath, "--no-install", RESOLVER],
    process.cwd(),
    `[${pairs.join(",")}]`
  );
  const results: unknown = exitCode === 0 ? JSON.parse(stdout) : undefined;
  if (!isResults(results)) {
    throw new Error(`import resolver failed (exit ${exitCode}): ${stderr.trim()}`);
  }
  const repository = new Set(files);
  const targets = new Map<string, string>();
  for (const [index, pair] of pairs.entries()) {
    const resolved = results[index];
    const target =
      resolved === null || resolved === undefined ? undefined : repoPath(root, resolved);
    if (target !== undefined && repository.has(target)) {
      targets.set(pair, target);
    }
  }
  return specifiers.flatMap(fact => {
    const target = targets.get(key(fact));
    return target === undefined
      ? []
      : [
          {
            kind: "import",
            file: fact.file,
            line: fact.line,
            span: fact.span,
            module: fact.module,
            target,
            names: fact.names,
          },
        ];
  });
}
