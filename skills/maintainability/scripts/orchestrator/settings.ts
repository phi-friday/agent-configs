import node_path from "node:path";

import {
  type Code,
  DEFAULT_CODES,
  isCode,
  TABLE_CODES,
  TEST_EXEMPT,
  TEST_MODULES_EXEMPT,
} from "./codes.ts";
import { isTable } from "./parsed.ts";

/** Default `[max-lines] max`. */
const DEFAULT_MAX_LINES = 1000;

/** The validated config, in the shape the checks use. */
export interface Settings {
  /** Rules that run: `select` (or the defaults), plus `extend-select`, minus `ignore`. */
  codes: ReadonlySet<Code>;
  /** `[files] include`; undefined means every repository file. */
  include: readonly Bun.Glob[] | undefined;
  /** `[files] exclude`: files no rule reports on; imports into them still resolve. */
  exclude: readonly Bun.Glob[];
  /** `[files] tests`: test files, exempt from the TEST_EXEMPT rules. */
  tests: readonly Bun.Glob[];
  /** `[layers.<name>]`, in file order. */
  layers: readonly Layer[];
  /** `[layer-boundary] unlayered-can-import`; undefined means no limit. */
  unlayeredCanImport: readonly string[] | undefined;
  /** `[layer-boundary] composition-roots`: importers exempt from MNT201. */
  compositionRoots: readonly Bun.Glob[];
  /** `[[class-location]]` (MNT302), in file order. */
  classLocations: readonly ClassLocation[];
  /** `[[function-location]]` (MNT305), in file order. */
  functionLocations: readonly FunctionLocation[];
  /** `[[banned-api]]` (MNT303), in file order. */
  bannedApis: readonly BannedApi[];
  /** `[[module-level-only]]` (MNT402), in file order. */
  moduleLevelOnly: readonly ModuleLevelOnly[];
  /** `[max-lines] max` (MNT103). */
  maxLines: number;
  /**
   * `[duplicate-shape] ignore-names` (MNT304): globs over a declaration's name, a leading `_`
   * left off; a matching declaration is not compared as a whole.
   */
  shapeIgnoreNames: readonly Bun.Glob[];
  /** `[[shared-prefix]]` (MNT101), in file order. */
  sharedPrefix: readonly SharedPrefix[];
  /** `[per-file-ignores]`, in file order. */
  perFileIgnores: readonly FileIgnore[];
  /** `[alembic] version-locations` (MNT602, MNT603); undefined counts any revision module. */
  versionLocations: readonly Bun.Glob[] | undefined;
}

/** A glob as written, for messages and prefilters, and compiled, for matching. */
export interface Pattern {
  pattern: string;
  glob: Bun.Glob;
}

export interface FileIgnore extends Pattern {
  codes: readonly Code[];
}

/** One `[[module-level-only]]`. */
export interface ModuleLevelOnly {
  /** Name globs, matched against callees resolved through imports. */
  names: readonly Pattern[];
  /** Globs for the first string argument that make a call allowed, lowercased: case ignored. */
  allowArgs: readonly Bun.Glob[];
  message: string | undefined;
}

/** One `[[banned-api]]`. */
export interface BannedApi {
  /** Name globs, matched against names resolved through imports. */
  names: readonly Pattern[];
  /** Files where the names may be used; undefined bans them everywhere. */
  allow: readonly Pattern[] | undefined;
  message: string | undefined;
}

/** One `[[shared-prefix]]`: how many sibling units a prefix group in `files` needs. */
export interface SharedPrefix {
  files: readonly Bun.Glob[];
  minSiblings: number;
}

/** Where a `*-location` table's declarations may be defined. */
export interface Placement {
  /** Exactly one of `allow` and `deny` is set. */
  allow: readonly Pattern[] | undefined;
  deny: readonly Pattern[] | undefined;
}

/** One `[[class-location]]`. */
export interface ClassLocation extends Placement {
  extends: readonly Bun.Glob[];
}

/** One `[[function-location]]`. */
export interface FunctionLocation extends Placement {
  /** Globs over a module-level function's name, a leading `_` left off. */
  names: readonly Pattern[];
}

export interface Layer {
  name: string;
  files: readonly Bun.Glob[];
  /** Layers its files may import; undefined means no limit. */
  canImport: readonly string[] | undefined;
}

function table(raw: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = raw[key];
  return isTable(value) ? value : {};
}

function globs(raw: Record<string, unknown>, key: string): Bun.Glob[] {
  const value = raw[key];
  return Array.isArray(value)
    ? value.filter(item => typeof item === "string").map(pattern => new Bun.Glob(pattern))
    : [];
}

function strings(raw: Record<string, unknown>, key: string): string[] | undefined {
  const value = raw[key];
  return Array.isArray(value) ? value.filter(item => typeof item === "string") : undefined;
}

function patterns(raw: Record<string, unknown>, key: string): Pattern[] | undefined {
  return strings(raw, key)?.map(pattern => ({ pattern, glob: new Bun.Glob(pattern) }));
}

function tables(raw: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const value = raw[key];
  return Array.isArray(value) ? value.filter(item => isTable(item)) : [];
}

function count(raw: Record<string, unknown>, key: string): number | undefined {
  const value = raw[key];
  return typeof value === "number" ? value : undefined;
}

function codes(raw: Record<string, unknown>, key: string): Code[] | undefined {
  const value = raw[key];
  return Array.isArray(value)
    ? value.filter(item => typeof item === "string" && isCode(item))
    : undefined;
}

/**
 * Reads the settings from a config that passed validation.
 * @param raw The parsed config file; empty when there is none.
 * @returns The settings, with defaults for what the file leaves out.
 */
export function readSettings(raw: Record<string, unknown>): Settings {
  const rules = table(raw, "rules");
  const base = codes(rules, "select") ?? [
    ...DEFAULT_CODES,
    ...[...TABLE_CODES].filter(([key]) => key in raw).map(([, code]) => code),
  ];
  const ignored = new Set(codes(rules, "ignore"));
  return {
    codes: new Set(
      [...base, ...(codes(rules, "extend-select") ?? [])].filter(code => !ignored.has(code))
    ),
    include: "include" in table(raw, "files") ? globs(table(raw, "files"), "include") : undefined,
    exclude: globs(table(raw, "files"), "exclude"),
    tests: globs(table(raw, "files"), "tests"),
    layers: Object.entries(table(raw, "layers")).map(([name, value]) => {
      const layer = isTable(value) ? value : {};
      return { name, files: globs(layer, "files"), canImport: strings(layer, "can-import") };
    }),
    unlayeredCanImport: strings(table(raw, "layer-boundary"), "unlayered-can-import"),
    compositionRoots: globs(table(raw, "layer-boundary"), "composition-roots"),
    classLocations: tables(raw, "class-location").map(entry => ({
      extends: globs(entry, "extends"),
      allow: patterns(entry, "allow"),
      deny: patterns(entry, "deny"),
    })),
    functionLocations: tables(raw, "function-location").map(entry => ({
      names: patterns(entry, "names") ?? [],
      allow: patterns(entry, "allow"),
      deny: patterns(entry, "deny"),
    })),
    bannedApis: tables(raw, "banned-api").map(entry => ({
      names: patterns(entry, "names") ?? [],
      allow: patterns(entry, "allow"),
      message: typeof entry.message === "string" ? entry.message : undefined,
    })),
    maxLines: count(table(raw, "max-lines"), "max") ?? DEFAULT_MAX_LINES,
    shapeIgnoreNames: globs(table(raw, "duplicate-shape"), "ignore-names"),
    sharedPrefix: tables(raw, "shared-prefix").map(entry => ({
      files: globs(entry, "files"),
      // Required, and a positive count: the config passed validation.
      minSiblings: Number(entry["min-siblings"]),
    })),
    versionLocations:
      "version-locations" in table(raw, "alembic")
        ? globs(table(raw, "alembic"), "version-locations")
        : undefined,
    perFileIgnores: Object.keys(table(raw, "per-file-ignores")).map(pattern => ({
      pattern,
      glob: new Bun.Glob(pattern),
      codes: codes(table(raw, "per-file-ignores"), pattern) ?? [],
    })),
    moduleLevelOnly: tables(raw, "module-level-only").map(entry => ({
      names: patterns(entry, "names") ?? [],
      allowArgs: (strings(entry, "allow-args") ?? []).map(
        pattern => new Bun.Glob(pattern.toLowerCase())
      ),
      message: typeof entry.message === "string" ? entry.message : undefined,
    })),
  };
}

/**
 * Whether a finding is one test files are exempt from, in a test file.
 * @param settings The run's settings.
 * @param code The finding's rule code.
 * @param file The finding's file, relative to the root.
 * @returns True when the finding does not apply.
 */
export function isTestExempt(settings: Settings, code: Code, file: string): boolean {
  return (
    TEST_EXEMPT.has(code) &&
    isTestFile(settings, file) &&
    (!TEST_MODULES_EXEMPT.has(code) || isTestModule(file))
  );
}

/**
 * Whether `[duplicate-shape] ignore-names` matches a declaration's name.
 * @param settings The run's settings.
 * @param name A module-level name.
 * @returns True when MNT304 leaves the declaration out as a whole.
 */
export function isShapeIgnored(settings: Settings, name: string): boolean {
  const bare = name.replace(/^_+/u, "");
  return settings.shapeIgnoreNames.some(glob => glob.match(bare));
}

/** File names of test modules and pytest's fixture module; other files in test folders are helpers. */
const TEST_MODULE = /(?:^test_.*\.py|_test\.py|^conftest\.py|\.(?:test|spec)\.[cm]?[jt]sx?)$/u;

/**
 * Whether a file is named as a test module: `test_*.py`, `*_test.py`, `conftest.py`,
 * `*.test.ts`, `*.spec.ts`.
 * @param file A repository file.
 * @returns True for test modules; false for helpers beside them.
 */
export function isTestModule(file: string): boolean {
  return TEST_MODULE.test(node_path.posix.basename(file));
}

/**
 * Whether `[files] tests` matches a file.
 * @param settings The run's settings.
 * @param file A repository file.
 * @returns True for test files.
 */
export function isTestFile(settings: Settings, file: string): boolean {
  return settings.tests.some(glob => glob.match(file));
}

/**
 * Whether rules report on a file: `[files] include` (default: all) minus `exclude`.
 * @param settings The run's settings.
 * @param file A repository file, relative to the root.
 * @returns True when the file is checked.
 */
export function isChecked(settings: Settings, file: string): boolean {
  return (
    (settings.include?.some(glob => glob.match(file)) ?? true) &&
    !settings.exclude.some(glob => glob.match(file))
  );
}
