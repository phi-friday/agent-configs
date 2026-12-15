import type { FileChange } from "./changes.ts";
import {
  type DeclarationRecord,
  type EngineFinding,
  type ImportRecord,
  MIN_SHAPE_SIZE,
  type ModuleRecord,
  type Subtree,
  type ValueRecord,
} from "./engines.ts";
import { compare } from "./files.ts";
import { isPackageMarker, languageOf } from "./layout.ts";

/** Constants and PascalCase values must have one owner, like definitions. */
const UPPER_SNAKE = /^_?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/u;
const PASCAL = /^_?[A-Z][A-Za-z0-9]*$/u;

/**
 * The key a name is compared under: Python and JS/TS modules cannot import each other's names,
 * so each language is its own namespace.
 * @param file The declaring file.
 * @param name The declared name.
 * @returns The key.
 */
function namespaced(file: string, name: string): string {
  return `${languageOf(file)}\0${name}`;
}

/**
 * MNT301: a checked module-level name that another module of the
 * same language also declares, in any form. One finding per name and module, on its first
 * checked declaration.
 * @param declarations Declaration facts of one language's files.
 * @returns The findings.
 */
export function duplicateDeclarations(declarations: readonly DeclarationRecord[]): EngineFinding[] {
  const owners = new Map<string, Set<string>>();
  for (const { name, file } of declarations) {
    owners.set(namespaced(file, name), (owners.get(namespaced(file, name)) ?? new Set()).add(file));
  }
  const ordered = declarations.toSorted(
    (first, second) => compare(first.file, second.file) || first.line - second.line
  );
  const reported = new Set<string>();
  return ordered.flatMap(({ file, line, span, extent, name, definition }) => {
    const checked = definition || UPPER_SNAKE.test(name) || PASCAL.test(name);
    const others = [...(owners.get(namespaced(file, name)) ?? [])]
      .filter(other => other !== file)
      .sort();
    const key = `${file}\0${name}`;
    if (!checked || others.length === 0 || reported.has(key)) {
      return [];
    }
    reported.add(key);
    return [
      {
        kind: "finding",
        file,
        line,
        span,
        extent,
        code: "MNT301",
        message:
          `${name} is also declared at module level in ${others.join(", ")}; ` +
          "import it from one owning module, or rename it to state its distinct meaning.",
      },
    ];
  });
}

/**
 * Where a shape's ref points, as a `file\0name` key; undefined for a package's name.
 * @param record The record whose shape holds the ref.
 * @param module The ref's module: empty for the same file, else a file or a TS specifier.
 * @param name The ref's name.
 * @param targets Repository file of each TS `file\0specifier`.
 * @returns The key.
 */
function refKey(
  record: ValueRecord,
  module: string,
  name: string,
  targets: ReadonlyMap<string, string>
): string | undefined {
  if (module === "") {
    return `${record.file}\0${name}`;
  }
  const file =
    languageOf(record.file) === "python" ? module : targets.get(`${record.file}\0${module}`);
  return file === undefined ? undefined : `${file}\0${name}`;
}

/**
 * The key other shapes reach a record by: a TS type is in the type namespace (`type:Name`).
 * @param record A record.
 * @returns The key.
 */
function ownKey(record: ValueRecord): string {
  return `${record.file}\0${record.form === "type" ? "type:" : ""}${record.name}`;
}

type ShapeSite = Pick<ValueRecord, "file" | "name" | "line">;

function shapeLocation(record: ShapeSite): string {
  return `${record.name} (${record.file}:${record.line})`;
}

function byPlace(first: ShapeSite, second: ShapeSite): number {
  return compare(first.file, second.file) || first.line - second.line;
}

/**
 * Whether one `[part, offset]` position comes before another.
 * @param first A position.
 * @param second Another.
 * @returns True when `first` is earlier.
 */
function before(first: [number, number], second: [number, number]): boolean {
  return first[0] < second[0] || (first[0] === second[0] && first[1] < second[1]);
}

/**
 * Report only the outermost match, and once per shape per statement.
 * @param record Declaration containing the candidate copies.
 * @param matches Whole declarations matching a sub-expression.
 * @returns One finding for each distinct copy.
 */
function inlineCopies(
  record: ValueRecord,
  matches: (subtree: Subtree) => readonly ShapeSite[]
): EngineFinding[] {
  const subtrees = record.subtrees.toSorted(
    (first, second) =>
      (before(first.from, second.from) ? -1 : before(second.from, first.from) ? 1 : 0) ||
      (before(second.to, first.to) ? -1 : before(first.to, second.to) ? 1 : 0)
  );
  const copies: Subtree[] = [];
  const reported = new Set<string>();
  return subtrees.flatMap((subtree): EngineFinding[] => {
    if (copies.some(outer => !before(subtree.from, outer.from) && !before(outer.to, subtree.to))) {
      return [];
    }
    const others = matches(subtree)
      .filter(other => other.file !== record.file || other.name !== record.name)
      .toSorted(byPlace)
      .map(other => shapeLocation(other));
    if (others.length === 0) {
      return [];
    }
    copies.push(subtree);
    // Two copies of one shape in one statement are one finding: one noqa covers both.
    const key = `${subtree.span.join(":")}\0${others.join(", ")}`;
    if (reported.has(key)) {
      return [];
    }
    reported.add(key);
    return [
      {
        kind: "finding",
        file: record.file,
        line: subtree.line,
        span: subtree.span,
        extent: subtree.extent,
        code: "MNT304",
        message:
          subtree.conversion === undefined
            ? `${record.name} spells out the shape of ${others.join(", ")} in place; when they ` +
              "must change together, use that name; otherwise say in a noqa how they differ."
            : `${record.name} uses the same string conversion as ${others.join(", ")}; ` +
              "share the conversion if it is one policy, or say in a noqa how they differ.",
      },
    ];
  });
}

function wholeCopies(groups: ReadonlyMap<string, ValueRecord[]>): {
  paired: Set<ValueRecord>;
  pairs: EngineFinding[];
} {
  const advice =
    "when one must change with the other, keep one and import it; otherwise say in a noqa " +
    "how they differ.";
  const paired = new Set<ValueRecord>();
  const pairs = [...groups.values()].flatMap(group =>
    group.flatMap(record => {
      const others = group
        .filter(other => other.name !== record.name)
        .toSorted(byPlace)
        .map(other => shapeLocation(other));
      if (others.length > 0) {
        paired.add(record);
      }
      return others.length === 0
        ? []
        : [
            {
              kind: "finding" as const,
              file: record.file,
              line: record.line,
              span: record.span,
              extent: record.extent,
              code: "MNT304" as const,
              message: `${record.name} has the same shape as ${others.join(", ")}; ${advice}`,
            },
          ];
    })
  );
  return { paired, pairs };
}

/**
 * MNT304: module-level constants, functions and TS types whose shapes are one once every
 * constant they refer to is inlined, and sub-expressions that spell out such a shape in
 * place. Test and production shapes are compared apart: a test that builds its own
 * expectation should not import the production value. A pair that MNT301 already reports
 * (one name) is left to it.
 * @param values Shape facts of both languages.
 * @param targets Repository file of each TS `file\0specifier` the shapes import from.
 * @param isTest Whether a file is a test.
 * @param isIgnored Whether `[duplicate-shape] ignore-names` matches a name: that declaration
 *   is not compared as a whole, though its sub-expressions still are.
 * @returns The findings.
 */
export function duplicateShapes(
  values: readonly ValueRecord[],
  targets: ReadonlyMap<string, string>,
  isTest: (file: string) => boolean,
  isIgnored: (name: string) => boolean
): EngineFinding[] {
  const byKey = new Map(values.map(record => [ownKey(record), record]));
  const expanded = new Map<string, string>();
  const inProgress = new Set<string>();
  // A ref's text: the shape of the declaration it names, written out, so a shape that names a
  // constant equals one that spells the constant's value in place.
  const inline = (record: ValueRecord, index: number): string => {
    const [module, name] = record.refs[index] ?? ["", ""];
    const target = refKey(record, module, name, targets);
    const value = target === undefined ? undefined : byKey.get(target);
    if (target === undefined) {
      return `${module}.${name}`;
    }
    // A call to another function (or use of a different named type) is not a
    // copy of its body. Expanding those also grows with every path in the call graph.
    return value?.form === "value" && !inProgress.has(target)
      ? expand(target, value)
      : `@${target}`;
  };
  // The text of `parts` between two positions, with every ref inside written out.
  const between = (record: ValueRecord, from: [number, number], to: [number, number]): string => {
    let text = "";
    for (let part = from[0]; part <= to[0]; part += 1) {
      const piece = record.parts[part] ?? "";
      text += piece.slice(part === from[0] ? from[1] : 0, part === to[0] ? to[1] : piece.length);
      if (part < to[0]) {
        text += inline(record, part);
      }
    }
    return text;
  };
  const expand = (key: string, record: ValueRecord): string => {
    const known = expanded.get(key);
    if (known !== undefined) {
      return known;
    }
    inProgress.add(key);
    const last = record.parts.length - 1;
    const whole = between(record, [0, 0], [last, record.parts[last]?.length ?? 0]);
    inProgress.delete(key);
    expanded.set(key, whole);
    return whole;
  };
  const groupOf = (record: ValueRecord, shape: string): string =>
    `${languageOf(record.file)}\0${isTest(record.file)}\0${Bun.hash(shape)}`;
  const groups = new Map<string, ValueRecord[]>();
  for (const [key, record] of byKey) {
    if (record.size >= MIN_SHAPE_SIZE && !isIgnored(record.name)) {
      const group = groupOf(record, expand(key, record));
      groups.set(group, [...(groups.get(group) ?? []), record]);
    }
  }
  const { paired, pairs } = wholeCopies(groups);
  // Only compare the conversion when the whole declaration wasn't already reported.
  const conversions = new Map<string, ShapeSite[]>();
  for (const record of byKey.values()) {
    if (!paired.has(record)) {
      for (const { conversion, line } of record.subtrees) {
        if (conversion !== undefined) {
          const key = groupOf(record, conversion);
          conversions.set(key, [
            ...(conversions.get(key) ?? []),
            { file: record.file, name: record.name, line },
          ]);
        }
      }
    }
  }
  // Outermost first: a copy inside a reported copy is part of it, the whole shape included.
  const inlined = [...byKey.values()].flatMap(record => {
    if (paired.has(record)) {
      return [];
    }
    return inlineCopies(record, subtree =>
      subtree.conversion === undefined
        ? (groups.get(groupOf(record, between(record, subtree.from, subtree.to))) ?? [])
        : (conversions.get(groupOf(record, subtree.conversion)) ?? [])
    );
  });
  return [...pairs, ...inlined];
}

/**
 * MNT104: a module added since `--base` that defines one public name
 * or none. Package markers (`__init__.py`, `index.ts`) are left out.
 * @param modules Module facts from the engines.
 * @param changes Changes since `--base`.
 * @returns One finding per such new module, on its one public name or first statement.
 */
export function smallModules(
  modules: readonly ModuleRecord[],
  changes: ReadonlyMap<string, FileChange>
): EngineFinding[] {
  return modules.flatMap(({ file, line, span, names }) => {
    if (changes.get(file)?.isNew !== true || isPackageMarker(file) || names.length > 1) {
      return [];
    }
    const [name] = names;
    return [
      {
        kind: "finding" as const,
        file,
        line,
        span,
        code: "MNT104",
        message:
          name === undefined
            ? "new module defines no public name; move its code into the module that owns it"
            : `new module defines one public name, ${name}; move it into the module that owns it`,
      },
    ];
  });
}

/**
 * MNT105: a module added since `--base` that exactly one module imports (checklist B). A
 * production module counts only production importers and must have no test of its own; a
 * helper in a test folder counts tests as its users. A package marker as that one importer
 * re-exports the module, so its real users are not known.
 * @param modules Module facts from the engines.
 * @param imports Resolved imports of both languages.
 * @param changes Changes since `--base`.
 * @param isTest Whether a file is a test.
 * @returns One finding per such new module, on its first public name or first statement.
 */
export function singleUseModules(
  modules: readonly ModuleRecord[],
  imports: readonly ImportRecord[],
  changes: ReadonlyMap<string, FileChange>,
  isTest: (file: string) => boolean
): EngineFinding[] {
  const importers = new Map<string, Set<string>>();
  for (const { file, target } of imports) {
    if (file !== target) {
      importers.set(target, (importers.get(target) ?? new Set()).add(file));
    }
  }
  return modules.flatMap(({ file, line, span }) => {
    const users = [...(importers.get(file) ?? [])];
    const [user] = users;
    const isHelper = isTest(file);
    if (
      changes.get(file)?.isNew !== true ||
      isPackageMarker(file) ||
      user === undefined ||
      users.length > 1 ||
      (!isHelper && isTest(user)) ||
      isPackageMarker(user)
    ) {
      return [];
    }
    return [
      {
        kind: "finding" as const,
        file,
        line,
        span,
        code: "MNT105",
        message: isHelper
          ? `new module is imported only by ${user}; move its code into ${user}`
          : `new module is imported only by ${user} and has no tests of its own; ` +
            `move its code into ${user}`,
      },
    ];
  });
}
