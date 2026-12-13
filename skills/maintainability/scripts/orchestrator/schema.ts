import node_path from "node:path";

import type { FileChange } from "./changes.ts";
import type { EngineFinding, RevisionRecord, TableRecord } from "./engines.ts";
import { compare } from "./files.ts";
import type { Settings } from "./settings.ts";

/**
 * MNT601: a table class whose module is new, or whose header or
 * `__tablename__` line changed since `--base`.
 * @param tables Table facts from the engines.
 * @param changes Changes since `--base`.
 * @returns One finding per new table, on its class header.
 */
export function newTables(
  tables: readonly TableRecord[],
  changes: ReadonlyMap<string, FileChange>
): EngineFinding[] {
  return tables.flatMap(({ file, line, span, name, table, at }) => {
    const change = changes.get(file);
    const lines = [
      at,
      ...Array.from({ length: span[1] - span[0] + 1 }, (_, index) => span[0] + index),
    ];
    if (
      change === undefined ||
      !(change.isNew || lines.some(changed => change.lines.has(changed)))
    ) {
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
