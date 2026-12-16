import node_path from "node:path";

import { ALWAYS_ON, isCode } from "./codes.ts";
import { isStringList, isTable, parseToml } from "./parsed.ts";
import type { Finding } from "./report.ts";

/** Config locations relative to the repository root, in lookup order. */
const CONFIG_PATHS = [".maintainability.toml", ".agents/.maintainability.toml"] as const;

/** What a key's value must be. */
type Kind = "codes" | "ignored-codes" | "layers" | "globs" | "names" | "text" | "count";

/**
 * A table with fixed keys, a table whose keys are free (globs, layer names),
 * an array of tables (`[[name]]`), or a leaf value.
 */
type Schema =
  | Kind
  | { keys: Record<string, Schema>; required?: readonly string[]; exactlyOne?: readonly string[] }
  | { anyKey: Schema }
  | { each: Schema };

const SCHEMA: Schema = {
  keys: {
    files: { keys: { include: "globs", exclude: "globs", tests: "globs" } },
    rules: { keys: { select: "codes", "extend-select": "codes", ignore: "ignored-codes" } },
    "per-file-ignores": { anyKey: "codes" },
    "max-lines": { keys: { max: "count" } },
    "duplicate-shape": { keys: { "ignore-names": "names" } },
    layers: { anyKey: { keys: { files: "globs", "can-import": "layers" }, required: ["files"] } },
    "layer-boundary": { keys: { "unlayered-can-import": "layers", "composition-roots": "globs" } },
    "class-location": {
      each: {
        keys: { extends: "names", allow: "globs", deny: "globs" },
        required: ["extends"],
        exactlyOne: ["allow", "deny"],
      },
    },
    "function-location": {
      each: {
        keys: { names: "names", allow: "globs", deny: "globs" },
        required: ["names"],
        exactlyOne: ["allow", "deny"],
      },
    },
    "banned-api": {
      each: { keys: { names: "names", allow: "globs", message: "text" }, required: ["names"] },
    },
    "module-level-only": {
      each: {
        keys: { names: "names", "allow-args": "names", message: "text" },
        required: ["names"],
      },
    },
    "shared-prefix": {
      each: {
        keys: { files: "globs", "min-siblings": "count" },
        required: ["files", "min-siblings"],
      },
    },
    alembic: { keys: { "version-locations": "globs" } },
  },
};

/** What some kinds need to know about the whole file. */
interface ConfigContext {
  layers: ReadonlySet<string>;
  /** Every well-formed glob list met during the walk, kept for the file check. */
  globs: GlobList[];
}

interface GlobList {
  at: string;
  patterns: string[];
}

function quoted(values: unknown[]): string {
  return values.map(value => JSON.stringify(value)).join(", ");
}

/**
 * Says what is wrong with one leaf value.
 * @param kind What the key requires.
 * @param value The value found in the file.
 * @param context What the kind needs to know about the whole file.
 * @returns Why `value` is not of `kind`, or undefined when it is.
 */
function valueProblem(kind: Kind, value: unknown, context: ConfigContext): string | undefined {
  if (kind === "text") {
    return typeof value === "string" ? undefined : "must be a string";
  }
  if (kind === "count") {
    return typeof value === "number" && Number.isInteger(value) && value > 0
      ? undefined
      : "must be a positive whole number";
  }
  if (!isStringList(value)) {
    return "must be a list of strings";
  }
  if (kind === "layers") {
    const unknown = value.filter(name => !context.layers.has(name));
    return unknown.length > 0 ? `undefined layer ${quoted(unknown)}` : undefined;
  }
  if (kind === "codes" || kind === "ignored-codes") {
    const unknown = value.filter(code => !isCode(code));
    if (unknown.length > 0) {
      return `unknown rule code ${quoted(unknown)}`;
    }
    const fixed = kind === "ignored-codes" ? value.filter(code => ALWAYS_ON.has(code)) : [];
    return fixed.length > 0
      ? `${quoted(fixed)} always run; drop MNT003 for single files with [per-file-ignores]`
      : undefined;
  }
  return undefined;
}

/**
 * Collects one message per mismatch between `value` and `schema`.
 * @param schema What the value must look like.
 * @param value The value found in the file.
 * @param at Dotted key path of `value`, for messages.
 * @param context What the kinds need to know about the whole file; glob lists are added to it.
 * @param out Messages collected so far.
 */
function validate(
  schema: Schema,
  value: unknown,
  at: string,
  context: ConfigContext,
  out: string[]
): void {
  if (typeof schema === "string") {
    const why = valueProblem(schema, value, context);
    if (why !== undefined) {
      out.push(`"${at}": ${why}`);
    } else if (schema === "globs" && isStringList(value)) {
      context.globs.push({ at, patterns: value });
    }
    return;
  }
  if ("each" in schema) {
    if (!Array.isArray(value)) {
      out.push(`"${at}": must be an array of tables ([[${at}]])`);
      return;
    }
    for (const [index, item] of value.entries()) {
      validate(schema.each, item, `${at}[${index}]`, context, out);
    }
    return;
  }
  if (!isTable(value)) {
    out.push(`"${at}": must be a table`);
    return;
  }
  if ("keys" in schema) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) {
        out.push(`"${at}.${key}": required key is missing`);
      }
    }
    const present = (schema.exactlyOne ?? []).filter(key => key in value);
    if (schema.exactlyOne !== undefined && present.length !== 1) {
      out.push(`"${at}": needs exactly one of ${schema.exactlyOne.join(", ")}`);
    }
  }
  for (const [key, item] of Object.entries(value)) {
    const path = at === "" ? key : `${at}.${key}`;
    const child = "anyKey" in schema ? schema.anyKey : schema.keys[key];
    if (child === undefined) {
      out.push(`"${path}": unknown key`);
    } else {
      validate(child, item, path, context, out);
    }
  }
}

export interface LoadedConfig {
  /** How findings name the config file; undefined when there is none. */
  path?: string;
  findings: Finding[];
  /** Lines for stderr that do not fail the run. */
  notices: string[];
  globs: GlobList[];
  /** The parsed file; empty when there is none or it does not parse. */
  raw: Record<string, unknown>;
}

interface Located {
  /** How findings name the file. */
  path: string;
  /** Where to read it. */
  absolute: string;
}

async function locate(
  root: string,
  explicit: string | undefined
): Promise<{ found?: Located; notices: string[] }> {
  if (explicit !== undefined) {
    return { found: { path: explicit, absolute: node_path.resolve(explicit) }, notices: [] };
  }
  const present = await Promise.all(
    CONFIG_PATHS.map(path => Bun.file(node_path.join(root, path)).exists())
  );
  const [path, ...ignored] = CONFIG_PATHS.filter((_, index) => present[index]);
  const notices = ignored.map(other => `${other} ignored: ${path} takes precedence`);
  return {
    found: path === undefined ? undefined : { path, absolute: node_path.join(root, path) },
    notices,
  };
}

/**
 * Reads the config file and reports what is wrong with it.
 * @param root Repository root the default config locations are under.
 * @param explicit The --config argument; it replaces discovery under `root`.
 * @returns Findings and notices, plus the glob lists still to check against the file list.
 */
export async function loadConfig(root: string, explicit?: string): Promise<LoadedConfig> {
  const { found, notices } = await locate(root, explicit);
  if (found === undefined) {
    return { findings: [], notices, globs: [], raw: {} };
  }
  const { path } = found;
  const invalid = (message: string): Finding => ({ code: "MNT002", path, message });
  let raw: Record<string, unknown>;
  try {
    raw = parseToml(await Bun.file(found.absolute).text());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { path, findings: [invalid(message)], notices, globs: [], raw: {} };
  }
  const messages: string[] = [];
  const context: ConfigContext = {
    layers: new Set(isTable(raw.layers) ? Object.keys(raw.layers) : []),
    globs: [],
  };
  validate(SCHEMA, raw, "", context, messages);
  return {
    path,
    findings: messages.map(message => invalid(message)),
    notices,
    globs: context.globs,
    raw,
  };
}

/**
 * Reports config globs that match none of the repository's files: typos, stale paths, broken patterns.
 * @param config The loaded config.
 * @param files Every repository file, relative to the root.
 * @returns One MNT002 per glob that matches nothing.
 */
export function unmatchedGlobs(config: LoadedConfig, files: readonly string[]): Finding[] {
  const { path } = config;
  if (path === undefined) {
    return [];
  }
  return config.globs.flatMap(({ at, patterns }) =>
    patterns
      .filter(pattern => {
        const glob = new Bun.Glob(pattern);
        return !files.some(file => glob.match(file));
      })
      .map(pattern => ({ code: "MNT002", path, message: `"${at}": "${pattern}" matches no file` }))
  );
}
