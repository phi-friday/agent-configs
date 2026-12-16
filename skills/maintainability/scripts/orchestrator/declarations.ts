import type { FileChange } from "./changes.ts";
import { ripgrep } from "./commands.ts";
import type { DeclarationRecord, EngineFinding, ImportRecord, ModuleRecord } from "./engines.ts";
import { byPlace } from "./files.ts";
import { isPackageMarker, languageOf } from "./layout.ts";

/** Files a React component can live in. */
const JSX_MODULE = /\.[jt]sx$/u;
/** A component's name: PascalCase with a lowercase letter, so not an UPPER_SNAKE constant. */
const COMPONENT = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/u;
/** Lint configs, oxlint's and ESLint's, that may turn on `react/no-multi-comp`. */
const LINT_CONFIGS = ["**/{oxlint,eslint}.config.*", "**/.{oxlintrc,eslintrc}*"];
/** `react/no-multi-comp` set to a severity that is not off. */
const ONE_COMPONENT = String.raw`react/no-multi-comp["']?\s*:\s*\[?\s*["']?(?:error|warn|1|2)\b`;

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
 * The files reachable along `edges` from a start file, the start included. Each start is
 * walked once and remembered.
 * @param edges The files each file leads to.
 * @returns The lookup for one start file.
 */
function reachable(
  edges: ReadonlyMap<string, ReadonlySet<string>>
): (start: string) => Set<string> {
  const known = new Map<string, Set<string>>();
  return start => {
    let seen = known.get(start);
    if (seen === undefined) {
      seen = new Set([start]);
      // A set's iterator visits what is added while it runs.
      for (const file of seen) {
        for (const next of edges.get(file) ?? []) {
          seen.add(next);
        }
      }
      known.set(start, seen);
    }
    return seen;
  };
}

/**
 * Each imported module's importers; a module importing itself does not count.
 * @param imports Resolved imports of both languages.
 * @returns Importing files by imported module.
 */
function importersByTarget(imports: readonly ImportRecord[]): Map<string, Set<string>> {
  const importers = new Map<string, Set<string>>();
  for (const { file, target } of imports) {
    if (file !== target) {
      importers.set(target, (importers.get(target) ?? new Set()).add(file));
    }
  }
  return importers;
}

/**
 * Whether two files belong to programs that never import each other. Two files are in one
 * program when both import one module, or one file imports both, directly or through other
 * modules; a file counts as importing itself. Build files that share a module therefore do not
 * join the programs they build. A file that imports no repository file and that none imports
 * is compared with every file: it may be new, or a script run on its own.
 * @param imports Resolved imports of both languages.
 * @returns The test for two files.
 */
function programsApart(imports: readonly ImportRecord[]): (file: string, other: string) => boolean {
  const importers = importersByTarget(imports);
  const targets = new Map<string, Set<string>>();
  for (const [target, files] of importers) {
    for (const file of files) {
      targets.set(file, (targets.get(file) ?? new Set()).add(target));
    }
  }
  const importsOf = reachable(targets);
  const importersOf = reachable(importers);
  const linked = (file: string): boolean => targets.has(file) || importers.has(file);
  return (file, other) =>
    linked(file) &&
    linked(other) &&
    importsOf(file).isDisjointFrom(importsOf(other)) &&
    importersOf(file).isDisjointFrom(importersOf(other));
}

/**
 * MNT301: a checked module-level name that another module of the same language also
 * declares, in any form. Two programs that never import each other, such as an app and a CLI
 * beside it, may repeat a name: neither can import the other's. One finding per name and
 * module, on its first checked declaration.
 * @param declarations Declaration facts of both languages; each language is its own namespace.
 * @param imports Resolved imports of both languages.
 * @returns The findings.
 */
export function duplicateDeclarations(
  declarations: readonly DeclarationRecord[],
  imports: readonly ImportRecord[]
): EngineFinding[] {
  const owners = new Map<string, Set<string>>();
  for (const { name, file } of declarations) {
    owners.set(namespaced(file, name), (owners.get(namespaced(file, name)) ?? new Set()).add(file));
  }
  const apart = programsApart(imports);
  const ordered = declarations.toSorted(byPlace);
  const reported = new Set<string>();
  return ordered.flatMap(({ file, line, span, extent, name, definition }) => {
    const checked = definition || UPPER_SNAKE.test(name) || PASCAL.test(name);
    const others = [...(owners.get(namespaced(file, name)) ?? [])]
      .filter(other => other !== file && !apart(file, other))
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
          "import it from one owning module, or rename it to state its distinct meaning; " +
          "search the repository for the new name first.",
      },
    ];
  });
}

/**
 * Whether a lint config in the repository turns on `react/no-multi-comp`, so every React
 * component has a file of its own and none can move into another component's file.
 * @param root Repository root.
 * @returns True when the rule is on.
 */
export async function oneComponentPerFile(root: string): Promise<boolean> {
  const stdout = await ripgrep(root, [
    "--hidden",
    "--files-with-matches",
    ...LINT_CONFIGS.flatMap(glob => ["-g", glob]),
    "--regexp",
    ONE_COMPONENT,
    ".",
  ]);
  return stdout.trim() !== "";
}

/**
 * Whether a module exports a React component: a JSX module with a PascalCase or default export.
 * @param module A module fact.
 * @returns True for component modules.
 */
function exportsComponent(module: ModuleRecord | undefined): boolean {
  return (
    module !== undefined &&
    JSX_MODULE.test(module.file) &&
    module.names.some(name => name === "default" || COMPONENT.test(name))
  );
}

/**
 * MNT104: a module added since `--base` that defines one public name
 * or none. Package markers (`__init__.py`, `index.ts`) are left out, and so are component
 * modules when the repository keeps one component per file.
 * @param modules Module facts from the engines.
 * @param changes Changes since `--base`.
 * @param oneComponent Whether `react/no-multi-comp` is on.
 * @returns One finding per such new module, on its one public name or first statement.
 */
export function smallModules(
  modules: readonly ModuleRecord[],
  changes: ReadonlyMap<string, FileChange>,
  oneComponent: boolean
): EngineFinding[] {
  return modules.flatMap(module => {
    const { file, line, span, names } = module;
    if (
      changes.get(file)?.isNew !== true ||
      isPackageMarker(file) ||
      names.length > 1 ||
      (oneComponent && exportsComponent(module))
    ) {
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
 * re-exports the module, so its real users are not known. When the repository keeps one
 * component per file, a component module whose importer is a component module cannot merge.
 * @param modules Module facts from the engines.
 * @param imports Resolved imports of both languages.
 * @param changes Changes since `--base`.
 * @param isTest Whether a file is a test.
 * @param oneComponent Whether `react/no-multi-comp` is on.
 * @returns One finding per such new module, on its first public name or first statement.
 */
export function singleUseModules(
  modules: readonly ModuleRecord[],
  imports: readonly ImportRecord[],
  changes: ReadonlyMap<string, FileChange>,
  isTest: (file: string) => boolean,
  oneComponent: boolean
): EngineFinding[] {
  const byFile = new Map(modules.map(module => [module.file, module]));
  const importers = importersByTarget(imports);
  return modules.flatMap(module => {
    const { file, line, span } = module;
    const users = [...(importers.get(file) ?? [])];
    const [user] = users;
    const isHelper = isTest(file);
    if (
      changes.get(file)?.isNew !== true ||
      isPackageMarker(file) ||
      user === undefined ||
      users.length > 1 ||
      (!isHelper && isTest(user)) ||
      isPackageMarker(user) ||
      (oneComponent && exportsComponent(module) && exportsComponent(byFile.get(user)))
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
