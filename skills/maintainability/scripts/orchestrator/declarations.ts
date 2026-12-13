import type { FileChange } from "./changes.ts";
import type { DeclarationRecord, EngineFinding, ModuleRecord } from "./engines.ts";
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
