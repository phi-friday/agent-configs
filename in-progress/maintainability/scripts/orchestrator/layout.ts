import node_path from "node:path";

import { pathValues, ripgrep } from "./commands.ts";
import type { Finding } from "./report.ts";
import type { SharedPrefix } from "./settings.ts";

/** Sibling units a prefix group needs when no `[[shared-prefix]]` entry matches it. */
const DEFAULT_MIN_SIBLINGS = 2;

/** The languages whose modules the skill checks. */
export type Language = "python" | "javascript";

/** A source module as the file-name rules see it. */
interface Module {
  file: string;
  directory: string;
  /** Python modules and JS/TS modules are grouped separately. */
  language: Language;
  /** Word separator in module names: snake_case for Python, kebab-case for JS/TS. */
  separator: "_" | "-";
  /** The name without extension and test marker, so a module and its test are one unit. */
  unit: string;
}

/** JS/TS source extensions; `.d.*` declaration files among them are not modules. */
const JS_EXTENSIONS = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"] as const;
const DECLARATION_EXTENSIONS = ["ts", "mts", "cts"] as const;
const JS_SOURCE = new RegExp(String.raw`\.(?:${JS_EXTENSIONS.join("|")})$`, "u");
const JS_DECLARATION = new RegExp(String.raw`\.d\.(?:${DECLARATION_EXTENSIONS.join("|")})$`, "u");
/** `rg -g` globs: JS/TS sources, and the declaration files to leave out of them. */
export const JS_GLOB: string = `*.{${JS_EXTENSIONS.join(",")}}`;
const JS_DECLARATION_GLOB: string = `!*.d.{${DECLARATION_EXTENSIONS.join(",")}}`;
/** Source files MNT103 counts; declaration files are generated, not modules. */
const SOURCE_GLOBS = ["*.py", JS_GLOB, JS_DECLARATION_GLOB];
/** A test's mark in a module name: `test_foo` and `foo_test` in Python, `foo.test` and `foo.spec` in JS. */
const TEST_MARK: Readonly<Record<Language, RegExp>> = {
  python: /^test_|_test$/u,
  javascript: /\.(?:test|spec)$/u,
};
/** First words that name an entry point or tooling file, not a responsibility. */
const PYTHON_ENTRY_HEADS = new Set(["init", "main", "conftest", "test"]);

/**
 * The language of a source module.
 * @param file A repository file.
 * @returns Its language, or undefined for other files and JS/TS declaration files.
 */
export function languageOf(file: string): Language | undefined {
  if (file.endsWith(".py")) {
    return "python";
  }
  return JS_SOURCE.test(file) && !JS_DECLARATION.test(file) ? "javascript" : undefined;
}

/**
 * Whether a file marks a package or re-exports it: `__init__.py`, `index.ts`.
 * @param file A repository file.
 * @returns True for package markers.
 */
export function isPackageMarker(file: string): boolean {
  const base = node_path.posix.basename(file);
  return (
    base === "__init__.py" ||
    (languageOf(base) === "javascript" && base.replace(JS_SOURCE, "") === "index")
  );
}

/**
 * A module's name without its extension.
 * @param base A file name.
 * @param language Its language.
 * @returns The name.
 */
function stemOf(base: string, language: Language): string {
  return language === "python" ? base.slice(0, -".py".length) : base.replace(JS_SOURCE, "");
}

/**
 * Whether a file is named as a test module: `test_*.py`, `*_test.py`, `conftest.py`,
 * `*.test.ts`, `*.spec.ts`.
 * @param file A repository file.
 * @returns True for test modules; false for helpers beside them.
 */
export function isTestModule(file: string): boolean {
  const base = node_path.posix.basename(file);
  const language = languageOf(base);
  return (
    base === "conftest.py" ||
    (language !== undefined && TEST_MARK[language].test(stemOf(base, language)))
  );
}

function moduleOf(file: string): Module | undefined {
  const directory = node_path.posix.dirname(file);
  const base = node_path.posix.basename(file);
  const language = languageOf(base);
  if (language === undefined) {
    return undefined;
  }
  // `_cache`, `test_cache` and `cache_test` are the `cache` unit.
  const unit = stemOf(base, language).replace(/^_+/u, "").replace(TEST_MARK[language], "");
  return { file, directory, language, separator: language === "python" ? "_" : "-", unit };
}

/**
 * The folders on a module's path, each as a unit of the folder that holds it: a package is a
 * sibling of the modules beside it (MNT101).
 * @param module A source module.
 * @returns One unit per folder, innermost first.
 */
function foldersOf(module: Module): Module[] {
  const folders: Module[] = [];
  for (
    let directory = module.directory;
    directory !== "." && directory !== "";
    directory = node_path.posix.dirname(directory)
  ) {
    const name = node_path.posix.basename(directory);
    folders.push({
      ...module,
      file: directory,
      directory: node_path.posix.dirname(directory),
      unit: module.language === "python" ? name.replace(/^_+/u, "") : name,
    });
  }
  return folders;
}

function head(module: Module): string | undefined {
  const first = module.unit.split(module.separator)[0] ?? "";
  if (module.language === "javascript") {
    return module.unit === "index" ? undefined : first;
  }
  return first === "" || /^\d+$/u.test(first) || PYTHON_ENTRY_HEADS.has(first) ? undefined : first;
}

/**
 * How many units a prefix group needs: the last `[[shared-prefix]]` entry that matches one of
 * its modules, else the default.
 * @param entries `[[shared-prefix]]`, in file order.
 * @param modules The group's modules.
 * @returns The group size from which it is reported.
 */
function minSiblings(entries: readonly SharedPrefix[], modules: readonly Module[]): number {
  return (
    entries.findLast(entry =>
      modules.some(module => entry.files.some(glob => glob.match(module.file)))
    )?.minSiblings ?? DEFAULT_MIN_SIBLINGS
  );
}

/**
 * MNT101: sibling modules whose first word is the same.
 * Every module of such a group is reported, so the group moves into one package.
 * @param files Checked repository files.
 * @param entries `[[shared-prefix]]`: group sizes by path.
 * @returns One finding per module in a group of at least the needed number of units.
 */
export function sharedPrefix(
  files: readonly string[],
  entries: readonly SharedPrefix[]
): Finding[] {
  const groups = new Map<string, { prefix: string; modules: Module[]; folders: Set<string> }>();
  const groupOf = (unit: Module): { modules: Module[]; folders: Set<string> } | undefined => {
    const first = head(unit);
    if (first === undefined) {
      return undefined;
    }
    const key = `${unit.directory}\0${unit.language}\0${first}`;
    const group = groups.get(key) ?? {
      prefix: `${first}${unit.separator}`,
      modules: [],
      folders: new Set<string>(),
    };
    groups.set(key, group);
    return group;
  };
  for (const module of files.map(file => moduleOf(file))) {
    if (module === undefined) {
      continue;
    }
    groupOf(module)?.modules.push(module);
    for (const folder of foldersOf(module)) {
      groupOf(folder)?.folders.add(folder.unit);
    }
  }
  return [...groups.values()].flatMap(({ prefix, modules, folders }) => {
    const named = new Set(modules.map(module => module.unit));
    // A folder named like a module of the group (`foo.ts` beside `foo/`) is that unit.
    const units = [
      ...named,
      ...[...folders].filter(folder => !named.has(folder)).map(folder => `${folder}/`),
    ].sort();
    return modules.length === 0 || units.length < minSiblings(entries, modules)
      ? []
      : modules.map(module => ({
          code: "MNT101",
          path: module.file,
          message:
            `Sibling modules ${units.join(", ")} share the prefix "${prefix}"; ` +
            "move them into a package named for their shared leading segments.",
        }));
  });
}

/**
 * MNT102: a module whose name is or starts with its directory's name.
 * @param files Checked repository files.
 * @returns One finding per such module.
 */
export function stutter(files: readonly string[]): Finding[] {
  return files.flatMap(file => {
    const module = moduleOf(file);
    const folder = module === undefined ? "" : node_path.posix.basename(module.directory);
    if (
      module === undefined ||
      (module.unit !== folder && !module.unit.startsWith(`${folder}${module.separator}`))
    ) {
      return [];
    }
    return [
      {
        code: "MNT102",
        path: file,
        message:
          `Module "${module.unit}" repeats its package name "${folder}"; ` +
          "name it by its role or responsibility inside the package.",
      },
    ];
  });
}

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
  return new Map(pathValues(stdout).map(([file, count]) => [file, Number(count)]));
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
