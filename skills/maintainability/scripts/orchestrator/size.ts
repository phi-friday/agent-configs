import { ripgrep } from "./commands.ts";
import { JS_DECLARATION_GLOB, JS_GLOB } from "./layout.ts";
import type { Finding } from "./report.ts";

/** Source files MNT103 counts; declaration files are generated, not modules. */
const SOURCE_GLOBS = ["*.py", JS_GLOB, JS_DECLARATION_GLOB];

/**
 * Counts the lines of every source file with `rg --count`, under the same ignore rules as
 * `rg --files`. Empty files are left out.
 * @param root Repository root.
 * @returns Lines per file, relative to the root.
 */
export async function countLines(root: string): Promise<Map<string, number>> {
  const stdout = await ripgrep(root, [
    "--count",
    "",
    ...SOURCE_GLOBS.flatMap(glob => ["-g", glob]),
  ]);
  const counts = new Map<string, number>();
  for (const line of stdout.split("\n")) {
    const separator = line.lastIndexOf(":");
    if (separator > 0) {
      counts.set(line.slice(0, separator), Number(line.slice(separator + 1)));
    }
  }
  return counts;
}

/**
 * MNT103 (ESLint max-lines): a source file longer than the limit.
 * @param counts Lines per file, from `countLines`.
 * @param files Checked repository files.
 * @param max `[max-lines] max`.
 * @returns One finding per file over the limit.
 */
export function maxLines(
  counts: ReadonlyMap<string, number>,
  files: readonly string[],
  max: number
): Finding[] {
  return files.flatMap(file => {
    const lines = counts.get(file) ?? 0;
    return lines > max
      ? [
          {
            code: "MNT103",
            path: file,
            message: `file has ${lines} lines, more than the max of ${max}; split it by responsibility`,
          },
        ]
      : [];
  });
}
