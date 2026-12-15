import node_path from "node:path";

import { type FileChange, grepCommit } from "./changes.ts";
import type { EngineFinding, RevisionRecord, TableRecord } from "./engines.ts";
import { compare } from "./files.ts";
import type { Settings } from "./settings.ts";

/** A quoted table name without escapes; group 2 is the name. */
const QUOTED = String.raw`(["'])([^"'\\]+)\1`;
/** A string `__tablename__`, as the engine writes it (`ast.unparse`) or as source states it. */
const STRING_NAME = new RegExp(`^${QUOTED}$`, "u");
const BASE_NAME = new RegExp(String.raw`__tablename__\s*=\s*${QUOTED}`, "u");

/**
 * Table names the base commit's Python files declare as string `__tablename__` values.
 * @param root Repository root.
 * @param base A commit from `resolveBase`.
 * @param isChecked Whether the run checks a file, so excluded files declare no table.
 * @returns The names.
 */
export async function readBaseTables(
  root: string,
  base: string,
  isChecked: (file: string) => boolean
): Promise<Set<string>> {
  const matches = await grepCommit(root, base, ["-E", "__tablename__[[:space:]]*="]);
  const names = new Set<string>();
  for (const { file, text } of matches) {
    const name = BASE_NAME.exec(text)?.[2];
    if (name !== undefined && file.endsWith(".py") && isChecked(file)) {
      names.add(name);
    }
  }
  return names;
}

/**
 * MNT601: a table class whose string `__tablename__` the base commit does not declare. A
 * computed name falls back to the lines: the module is new, or the class header or
 * `__tablename__` line changed since `--base`.
 * @param tables Table facts from the engines.
 * @param changes Changes since `--base`.
 * @param baseTables Table names from `readBaseTables`.
 * @returns One finding per new table, on its class header.
 */
export function newTables(
  tables: readonly TableRecord[],
  changes: ReadonlyMap<string, FileChange>,
  baseTables: ReadonlySet<string>
): EngineFinding[] {
  return tables.flatMap(({ file, line, span, name, table, at }) => {
    const change = changes.get(file);
    if (change === undefined) {
      return [];
    }
    const literal = STRING_NAME.exec(table)?.[2];
    const lines = [
      at,
      ...Array.from({ length: span[1] - span[0] + 1 }, (_, index) => span[0] + index),
    ];
    const isNew =
      literal === undefined
        ? change.isNew || lines.some(changed => change.lines.has(changed))
        : !baseTables.has(literal);
    if (!isNew) {
      return [];
    }
    return [
      {
        kind: "finding" as const,
        file,
        line,
        span,
        code: "MNT601",
        message:
          `new table ${table} (${name}); explain why an existing table cannot hold this data, ` +
          "or ask the user",
      },
    ];
  });
}

/**
 * MNT603: two or more Alembic revision modules added since `--base`,
 * within `[alembic] version-locations` when it is set.
 * @param settings The run's settings.
 * @param revisions Revision facts from the engines.
 * @param changes Changes since `--base`.
 * @returns One finding per new revision, on its `revision = ...` statement.
 */
export function multipleRevisions(
  settings: Settings,
  revisions: readonly RevisionRecord[],
  changes: ReadonlyMap<string, FileChange>
): EngineFinding[] {
  const added = revisions
    .filter(
      ({ file }) =>
        changes.get(file)?.isNew === true &&
        (settings.versionLocations?.some(glob => glob.match(file)) ?? true)
    )
    .toSorted((first, second) => compare(first.file, second.file));
  if (added.length < 2) {
    return [];
  }
  const names = added.map(({ file }) => node_path.posix.basename(file)).join(", ");
  return added.map(({ file, line, span }) => ({
    kind: "finding" as const,
    file,
    line,
    span,
    code: "MNT603",
    message: `${added.length} new Alembic revisions (${names}); merge them into one, or ask the user`,
  }));
}
