import type { ApiRecord, CallRecord, ClassRecord, EngineFinding } from "./engines.ts";
import type { ClassLocation, Pattern, Settings } from "./settings.ts";

/** A name glob's literal prefix and suffix: a name without both cannot match it. */
export type Affix = readonly [prefix: string, suffix: string];

/** Characters with a meaning in `Bun.Glob`; the literal parts stop at the first and last. */
const META = /[*?[\]{}\\!]/gu;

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
 * its first string argument matches the entry's `allow-args` (case ignored, decision 30).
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
 * The reason a class extending one of the table's bases is in the wrong file.
 * @param location One `[[class-location]]`.
 * @param file The class's file.
 * @returns What the message says after the base, or undefined when the file is allowed.
 */
function misplaced(location: ClassLocation, file: string): string | undefined {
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
