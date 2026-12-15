import type { EngineFinding, ImportRecord } from "./engines.ts";
import type { Finding } from "./report.ts";
import type { Layer, Settings } from "./settings.ts";

/** Which layer each repository file is in. */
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
