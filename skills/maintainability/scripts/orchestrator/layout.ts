import node_path from "node:path";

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
export const JS_DECLARATION_GLOB: string = `!*.d.{${DECLARATION_EXTENSIONS.join(",")}}`;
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

function moduleOf(file: string): Module | undefined {
  const directory = node_path.posix.dirname(file);
  const base = node_path.posix.basename(file);
  const language = languageOf(base);
  if (language === "python") {
    // `_cache` and `test_cache` are the `cache` unit.
    const unit = base
      .slice(0, -".py".length)
      .replace(/^_+/u, "")
      .replace(/^test_/u, "");
    return { file, directory, language, separator: "_", unit };
  }
  if (language === "javascript") {
    const unit = base.replace(JS_SOURCE, "").replace(/\.test$/u, "");
    return { file, directory, language, separator: "-", unit };
  }
  return undefined;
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
  const groups = new Map<string, { prefix: string; modules: Module[] }>();
  for (const module of files.map(file => moduleOf(file))) {
    const first = module === undefined ? undefined : head(module);
    if (module === undefined || first === undefined) {
      continue;
    }
    const key = `${module.directory}\0${module.language}\0${first}`;
    const group = groups.get(key) ?? { prefix: `${first}${module.separator}`, modules: [] };
    group.modules.push(module);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ prefix, modules }) => {
    const units = [...new Set(modules.map(module => module.unit))].sort();
    return units.length < minSiblings(entries, modules)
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
