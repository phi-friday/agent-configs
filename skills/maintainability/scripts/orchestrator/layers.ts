import node_path from "node:path";

import { capture } from "./commands.ts";
import type { EngineFinding, ImportRecord, SpecifierRecord } from "./engines.ts";
import { repoPath } from "./files.ts";
import type { Finding } from "./report.ts";
import type { Layer, Settings } from "./settings.ts";

/** Which layer each repository file is in (decision 11). */
export interface LayerMap {
  layerOf: ReadonlyMap<string, Layer>;
  /** MNT002 for files two layers claim. */
  findings: Finding[];
}

/**
 * Assigns every file to the layer whose `files` globs match it.
 * @param settings The run's settings.
 * @param files Every repository file, relative to the root.
 * @param configPath How findings name the config file.
 * @returns The map, and an MNT002 per file that two layers claim.
 */
export function mapLayers(
  settings: Settings,
  files: readonly string[],
  configPath: string | undefined
): LayerMap {
  const layerOf = new Map<string, Layer>();
  const findings: Finding[] = [];
  for (const file of files) {
    const matched = settings.layers.filter(layer => layer.files.some(glob => glob.match(file)));
    const [first, ...others] = matched;
    if (first === undefined) {
      continue;
    }
    layerOf.set(file, first);
    if (others.length > 0 && configPath !== undefined) {
      findings.push({
        code: "MNT002",
        path: configPath,
        message:
          `"${file}" is in layers ${matched.map(layer => layer.name).join(" and ")}; ` +
          "a file may be in one layer only",
      });
    }
  }
  return { layerOf, findings };
}

function allowed(list: readonly string[] | undefined): string {
  if (list === undefined) {
    return "any layer";
  }
  return list.length === 0 ? "only files outside every layer" : `layers ${list.join(", ")}`;
}

/**
 * MNT201: an import whose target layer the importer's layer may not import. Targets outside
 * every layer are always allowed; composition roots are not checked.
 * @param settings The run's settings.
 * @param map Each file's layer.
 * @param imports Import facts from the engines, already resolved to repository files.
 * @returns One finding per forbidden import.
 */
export function layerBoundary(
  settings: Settings,
  map: LayerMap,
  imports: readonly ImportRecord[]
): EngineFinding[] {
  return imports.flatMap(fact => {
    const target = map.layerOf.get(fact.target);
    if (target === undefined || settings.compositionRoots.some(glob => glob.match(fact.file))) {
      return [];
    }
    const importer = map.layerOf.get(fact.file);
    const canImport = importer === undefined ? settings.unlayeredCanImport : importer.canImport;
    if (canImport === undefined || canImport.includes(target.name)) {
      return [];
    }
    const who =
      importer === undefined ? "A module outside every layer" : `A ${importer.name} module`;
    return [
      {
        kind: "finding",
        file: fact.file,
        line: fact.line,
        span: fact.span,
        code: "MNT201",
        message:
          `${who} must not import the ${target.name} module "${fact.target}"; ` +
          `it may import ${allowed(canImport)}`,
      },
    ];
  });
}

const RESOLVER = node_path.join(import.meta.dir, "..", "resolve.ts");

function isResults(value: unknown): value is (string | null)[] {
  return Array.isArray(value) && value.every(item => item === null || typeof item === "string");
}

/**
 * Resolves the TypeScript engine's specifiers to repository files (MNT201). Each distinct
 * directory and specifier is resolved once; package, built-in and missing targets are dropped.
 * @param root Repository root.
 * @param files Every repository file, relative to the root.
 * @param specifiers Specifier facts from the TypeScript engine.
 * @returns Import facts whose target is a repository file.
 * @throws {Error} When the resolver fails.
 */
export async function resolveSpecifiers(
  root: string,
  files: readonly string[],
  specifiers: readonly SpecifierRecord[]
): Promise<ImportRecord[]> {
  if (specifiers.length === 0) {
    return [];
  }
  const key = (fact: SpecifierRecord): string =>
    JSON.stringify([node_path.join(root, node_path.posix.dirname(fact.file)), fact.module]);
  const pairs = [...new Set(specifiers.map(fact => key(fact)))];
  const { stdout, stderr, exitCode } = await capture(
    [process.execPath, "--no-install", RESOLVER],
    process.cwd(),
    `[${pairs.join(",")}]`
  );
  const results: unknown = exitCode === 0 ? JSON.parse(stdout) : undefined;
  if (!isResults(results)) {
    throw new Error(`import resolver failed (exit ${exitCode}): ${stderr.trim()}`);
  }
  const repository = new Set(files);
  const targets = new Map<string, string>();
  for (const [index, pair] of pairs.entries()) {
    const resolved = results[index];
    const target =
      resolved === null || resolved === undefined ? undefined : repoPath(root, resolved);
    if (target !== undefined && repository.has(target)) {
      targets.set(pair, target);
    }
  }
  return specifiers.flatMap(fact => {
    const target = targets.get(key(fact));
    return target === undefined
      ? []
      : [
          {
            kind: "import",
            file: fact.file,
            line: fact.line,
            span: fact.span,
            module: fact.module,
            target,
          },
        ];
  });
}
