import { ripgrep } from "./commands.ts";
import type { ColumnRecord, EngineFinding, ReadsRecord } from "./engines.ts";
import { JS_GLOB } from "./layout.ts";
import { isChecked, isTestFile, type Settings } from "./settings.ts";

/** `.name` property accesses (a Zod mirror's `name: z...` is not a read). */
const PROPERTY_READ = String.raw`\.([A-Za-z_$][\w$]*)`;

/**
 * Property names that checked JS/TS files read, through `rg`.
 * @param root Repository root.
 * @returns `[file, name]` pairs.
 */
export async function readJsProperties(root: string): Promise<[string, string][]> {
  const stdout = await ripgrep(root, [
    "--only-matching",
    "--no-line-number",
    "--with-filename",
    "--replace",
    "$1",
    "-g",
    JS_GLOB,
    PROPERTY_READ,
  ]);
  return stdout.split("\n").flatMap((line): [string, string][] => {
    const separator = line.lastIndexOf(":");
    return separator > 0 ? [[line.slice(0, separator), line.slice(separator + 1)]] : [];
  });
}

/**
 * Whether a file's reads count: production code only, so not tests or revision modules.
 * @param settings The run's settings.
 * @param file A repository file.
 * @returns True when its reads count.
 */
function countsReads(settings: Settings, file: string): boolean {
  return (
    isChecked(settings, file) &&
    !isTestFile(settings, file) &&
    !(settings.versionLocations?.some(glob => glob.match(file)) ?? false)
  );
}

/**
 * MNT602: a column whose name no production code reads. In a module that
 * declares columns only `self.x`/`cls.x` reads count, since `dto.x` there reads input.
 * @param settings The run's settings.
 * @param columns Column facts from the Python engine.
 * @param reads Read facts from the Python engine.
 * @param jsReads `[file, name]` property reads of JS/TS files.
 * @returns One finding per unread column.
 */
export function unusedColumns(
  settings: Settings,
  columns: readonly ColumnRecord[],
  reads: readonly ReadsRecord[],
  jsReads: readonly (readonly [string, string])[]
): EngineFinding[] {
  const models = new Set(columns.map(({ file }) => file));
  const read = new Set([
    ...reads
      .filter(({ file }) => countsReads(settings, file))
      .flatMap(({ file, names, own }) => (models.has(file) ? own : names)),
    ...jsReads.filter(([file]) => countsReads(settings, file)).map(([, name]) => name),
  ]);
  return columns
    .filter(({ name }) => !read.has(name))
    .map(({ file, line, span, label }) => ({
      kind: "finding" as const,
      file,
      line,
      span,
      code: "MNT602",
      message:
        `${label} is never read by production code; look for indirect reads such as ` +
        "model_validate, and ask the user whether to remove a write-only column",
    }));
}
