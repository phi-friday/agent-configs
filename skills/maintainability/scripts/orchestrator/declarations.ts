import type { FileChange } from "./changes.ts";
import type { DeclarationRecord, EngineFinding, ModuleRecord, ValueRecord } from "./engines.ts";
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
 * Values smaller than this, in syntax nodes as written, are not compared: a literal, a bare
 * alias or a one-call schema (`z.string().min(1)`) says too little to be a copied policy.
 */
const MIN_SHAPE_SIZE = 12;

/**
 * Where a value's ref points, as a `file\0name` key; undefined for a package's name.
 * @param record The value whose shape holds the ref.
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
 * MNT304: module-level constants whose values have one shape once every constant they refer
 * to is inlined. Test and production values are compared apart: a test that builds its own
 * expectation should not import the production value. A pair that MNT301 already reports
 * (one name) is left to it.
 * @param values Value facts of both languages.
 * @param targets Repository file of each TS `file\0specifier` the values import from.
 * @param isTest Whether a file is a test.
 * @returns One finding per value that shares its shape.
 */
export function duplicateShapes(
  values: readonly ValueRecord[],
  targets: ReadonlyMap<string, string>,
  isTest: (file: string) => boolean
): EngineFinding[] {
  const byKey = new Map(values.map(record => [`${record.file}\0${record.name}`, record]));
  const expanded = new Map<string, string>();
  const inProgress = new Set<string>();
  // A constant's text with every constant it refers to written out, so a value that names a
  // constant equals one that spells the constant's value in place.
  const expand = (key: string, record: ValueRecord): string => {
    const known = expanded.get(key);
    if (known !== undefined) {
      return known;
    }
    inProgress.add(key);
    const text = record.refs
      .map(([module, name], index) => {
        const target = refKey(record, module, name, targets);
        const value = target === undefined ? undefined : byKey.get(target);
        const inlined =
          target === undefined
            ? `${module}.${name}`
            : value === undefined || inProgress.has(target)
              ? `@${target}`
              : expand(target, value);
        return `${inlined}${record.parts[index + 1] ?? ""}`;
      })
      .join("");
    inProgress.delete(key);
    const whole = `${record.parts[0] ?? ""}${text}`;
    expanded.set(key, whole);
    return whole;
  };
  const groups = new Map<string, ValueRecord[]>();
  for (const [key, record] of byKey) {
    if (record.size >= MIN_SHAPE_SIZE) {
      const shape = expand(key, record);
      const group = `${languageOf(record.file)}\0${isTest(record.file)}\0${Bun.hash(shape)}`;
      groups.set(group, [...(groups.get(group) ?? []), record]);
    }
  }
  return [...groups.values()].flatMap(group =>
    group.flatMap(record => {
      const others = group
        .filter(other => other.name !== record.name)
        .toSorted((first, second) => compare(first.file, second.file) || first.line - second.line)
        .map(other => `${other.name} (${other.file}:${other.line})`);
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
              message:
                `${record.name} has the same shape as ${others.join(", ")}; when one must ` +
                "change with the other, keep one and import it; otherwise say in a noqa how " +
                "they differ.",
            },
          ];
    })
  );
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
    if (changes.get(file)?.isNew !== true || isPackageMarker(file)) {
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
