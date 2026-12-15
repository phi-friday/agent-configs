import { capture, type Output } from "./commands.ts";

/** A command-line problem: the run stops with exit 2 and no report. */
export class UsageError extends Error {
  public override name = "UsageError";
}

/** What changed in one file since the base. */
export interface FileChange {
  /** Added since the base, or untracked: every line counts as changed. */
  isNew: boolean;
  /**
   * Moved from another path since the base: every line counts as changed for the line filter,
   * since review reads a moved file again, but the module is not new.
   */
  isMoved: boolean;
  /** Lines added or modified, in the working tree's numbering. */
  lines: ReadonlySet<number>;
}

async function gitOutput(root: string, args: readonly string[]): Promise<Output> {
  return await capture(["git", "-c", "core.quotePath=false", ...args], root);
}

/**
 * Searches a commit's files with `git grep -z -I`.
 * @param root Repository root.
 * @param base The commit.
 * @param args Options and patterns; the commit and `--` follow them.
 * @returns The output: `<base>:<path>` locations, NUL-terminated as `-z` writes them.
 * @throws {Error} When git grep fails; it exits 1 for no match, above 1 for an error.
 */
export async function grepCommit(
  root: string,
  base: string,
  args: readonly string[]
): Promise<string> {
  const { stdout, stderr, exitCode } = await gitOutput(root, [
    "grep",
    "-z",
    "-I",
    ...args,
    base,
    "--",
  ]);
  if (exitCode > 1) {
    throw new Error(`git grep at ${base} failed in ${root}: ${stderr.trim()}`);
  }
  return stdout;
}

/**
 * The commit `--base` compares against.
 * @param root Repository root.
 * @param requested The `--base` value; empty means the merge-base with the default branch.
 * @returns A commit hash.
 * @throws {UsageError} When the revision or the default branch does not exist.
 */
export async function resolveBase(root: string, requested: string): Promise<string> {
  if (requested !== "") {
    const { stdout, exitCode } = await gitOutput(root, [
      "rev-parse",
      "--verify",
      "--quiet",
      "--end-of-options",
      `${requested}^{commit}`,
    ]);
    if (exitCode !== 0) {
      throw new UsageError(`unknown revision "${requested}"`);
    }
    return stdout.trim();
  }
  const bases = await Promise.all(
    ["origin/HEAD", "main"].map(branch => gitOutput(root, ["merge-base", "HEAD", branch]))
  );
  const found = bases.find(({ exitCode }) => exitCode === 0);
  if (found !== undefined) {
    return found.stdout.trim();
  }
  throw new UsageError(
    "no default branch (origin/HEAD or main) to compare with; pass --base <revision>"
  );
}

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/u;

/**
 * Reads `git diff -U0` output into changed lines per file.
 * @param diff The diff text.
 * @returns Changes per file path relative to the root.
 */
function parseDiff(diff: string): Map<string, FileChange> {
  const changes = new Map<string, { isNew: boolean; isMoved: boolean; lines: Set<number> }>();
  let current: { isNew: boolean; isMoved: boolean; lines: Set<number> } | undefined;
  let isNew = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      current = undefined;
      isNew = false;
    } else if (line.startsWith("new file mode")) {
      isNew = true;
    } else if (line.startsWith("rename to ") || line.startsWith("+++ b/")) {
      const isMoved = line.startsWith("rename to ");
      const path = isMoved ? line.slice("rename to ".length) : line.slice("+++ b/".length);
      current = changes.get(path) ?? { isNew, isMoved, lines: new Set() };
      changes.set(path, current);
    } else if (current !== undefined) {
      const match = HUNK.exec(line);
      if (match !== null) {
        const start = Number(match[1]);
        const count = match[2] === undefined ? 1 : Number(match[2]);
        for (let offset = 0; offset < count; offset += 1) {
          current.lines.add(start + offset);
        }
      }
    }
  }
  return changes;
}

/**
 * Files changed from the base commit to the working tree: committed, uncommitted and
 * untracked (decision 26).
 * @param root Repository root.
 * @param base A commit from `resolveBase`.
 * @returns Changes per file path relative to the root.
 */
export async function readChanges(root: string, base: string): Promise<Map<string, FileChange>> {
  const [diff, untracked] = await Promise.all([
    gitOutput(root, ["diff", "-U0", "--no-color", "--no-ext-diff", "--find-renames", base, "--"]),
    gitOutput(root, ["ls-files", "--others", "--exclude-standard"]),
  ]);
  const changes = parseDiff(diff.stdout);
  for (const path of untracked.stdout.split("\n")) {
    if (path !== "") {
      changes.set(path, { isNew: true, isMoved: false, lines: new Set() });
    }
  }
  return changes;
}
