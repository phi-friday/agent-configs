import type {
  ApiRecord,
  CallRecord,
  ClassRecord,
  EngineFinding,
  FunctionRecord,
} from "./engines.ts";
import type { Pattern, Placement, Settings } from "./settings.ts";

/** A name glob's literal prefix and suffix: a name without both cannot match it. */
export type Affix = readonly [prefix: string, suffix: string];

/** Characters with a meaning in `Bun.Glob`; the literal parts stop at the first and last. */
const META = /[*?[\]{}\\!]/gu;
/** Leading underscores, which config name globs do not see (`_foo` matches `foo*`). */
const PRIVATE_PREFIX = /^_+/u;

/**
 * The prefilter engines use before the orchestrator matches a name glob with `Bun.Glob`.
 * @param pattern A name glob such as `os.environ` or `*Error`.
 * @returns The literal text before the first and after the last glob character.
 */
export function affix(pattern: string): Affix {
  const metas = [...pattern.matchAll(META)].map(match => match.index);
  const first = metas.at(0);
  const last = metas.at(-1);
  return first === undefined || last === undefined
    ? [pattern, ""]
    : [pattern.slice(0, first), pattern.slice(last + 1)];
}

function matches(patterns: readonly Pattern[], text: string): boolean {
  return patterns.some(({ glob }) => glob.match(text));
}

/**
 * MNT303 (ruff TID251's name): a resolved name matching a `[[banned-api]]` glob, outside the
 * entry's `allow` files. One finding per name and line, from the first matching entry.
 * @param settings The run's settings.
 * @param apis Name facts from the engines, already narrowed by the entries' prefilters.
 * @returns The findings.
 */
export function bannedApi(settings: Settings, apis: readonly ApiRecord[]): EngineFinding[] {
  const reported = new Set<string>();
  return apis.flatMap(({ file, line, span, name }) => {
    const key = `${file}\0${line}\0${name}`;
    const ban = settings.bannedApis.find(({ names }) => matches(names, name));
    if (ban === undefined || matches(ban.allow ?? [], file) || reported.has(key)) {
      return [];
    }
    reported.add(key);
    const rule =
      ban.allow === undefined
        ? `${name} is banned`
        : `${name} may be used only in ${ban.allow.map(({ pattern }) => pattern).join(", ")}`;
    return [
      {
        kind: "finding" as const,
        file,
        line,
        span,
        code: "MNT303",
        message: ban.message === undefined ? rule : `${rule}: ${ban.message}`,
      },
    ];
  });
}

/**
 * MNT402: a call inside a function to a name matching a `[[module-level-only]]` glob, unless
 * its first string argument matches the entry's `allow-args` (case ignored).
 * @param settings The run's settings.
 * @param calls Call facts from the engines, already narrowed by the entries' prefilters.
 * @returns The findings, from the first matching entry.
 */
export function moduleLevelOnly(settings: Settings, calls: readonly CallRecord[]): EngineFinding[] {
  return calls.flatMap(({ file, line, span, name, argument }) => {
    const entry = settings.moduleLevelOnly.find(({ names }) => matches(names, name));
    const allowed =
      argument !== null && entry?.allowArgs.some(glob => glob.match(argument.toLowerCase()));
    if (entry === undefined || allowed === true) {
      return [];
    }
    const rule = `${name} must be called at module level, not inside a function`;
    return [
      {
        kind: "finding" as const,
        file,
        line,
        span,
        code: "MNT402",
        message: entry.message === undefined ? rule : `${rule}: ${entry.message}`,
      },
    ];
  });
}

/**
 * The reason a declaration a `*-location` table names is in the wrong file.
 * @param location One `[[class-location]]` or `[[function-location]]`.
 * @param file The declaration's file.
 * @returns What the message says after the match, or undefined when the file is allowed.
 */
function misplaced(location: Placement, file: string): string | undefined {
  if (location.allow !== undefined) {
    return matches(location.allow, file)
      ? undefined
      : `define it in ${location.allow.map(({ pattern }) => pattern).join(", ")}`;
  }
  const denied = location.deny?.find(({ glob }) => glob.match(file));
  return denied === undefined ? undefined : `it must not be defined in ${denied.pattern}`;
}

/**
 * MNT302: a public class whose direct base matches an `extends` pattern, outside the table's
 * `allow` globs or inside its `deny` globs. One finding per class, from the first table.
 * @param settings The run's settings.
 * @param classes Class facts from the engines.
 * @returns The findings.
 */
export function classLocation(
  settings: Settings,
  classes: readonly ClassRecord[]
): EngineFinding[] {
  return classes.flatMap(({ file, line, span, extent, name, bases }) => {
    for (const location of settings.classLocations) {
      const base = bases.find(candidate => location.extends.some(glob => glob.match(candidate)));
      const reason = base === undefined ? undefined : misplaced(location, file);
      if (base !== undefined && reason !== undefined) {
        return [
          {
            kind: "finding" as const,
            file,
            line,
            span,
            extent,
            code: "MNT302",
            message: `${name} extends ${base}; ${reason}`,
          },
        ];
      }
    }
    return [];
  });
}

/**
 * MNT305: a module-level function whose name, a leading `_` left off, matches a `names`
 * pattern, outside the table's `allow` globs or inside its `deny` globs. One finding per
 * function, from the first table.
 * @param settings The run's settings.
 * @param functions Function facts from the engines.
 * @returns The findings.
 */
export function functionLocation(
  settings: Settings,
  functions: readonly FunctionRecord[]
): EngineFinding[] {
  return functions.flatMap(({ file, line, span, extent, name }) => {
    const bare = name.replace(PRIVATE_PREFIX, "");
    for (const location of settings.functionLocations) {
      const named = location.names.find(({ glob }) => glob.match(bare));
      const reason = named === undefined ? undefined : misplaced(location, file);
      if (named !== undefined && reason !== undefined) {
        return [
          {
            kind: "finding" as const,
            file,
            line,
            span,
            extent,
            code: "MNT305",
            message: `${name} matches ${named.pattern}; ${reason}`,
          },
        ];
      }
    }
    return [];
  });
}

/**
 * Whether `[duplicate-shape] ignore-names` matches a declaration's name, a leading `_` left
 * off.
 * @param settings The run's settings.
 * @param name A module-level name.
 * @returns True when MNT304 leaves the declaration out as a whole.
 */
export function isShapeIgnored(settings: Settings, name: string): boolean {
  const bare = name.replace(PRIVATE_PREFIX, "");
  return settings.shapeIgnoreNames.some(glob => glob.match(bare));
}
