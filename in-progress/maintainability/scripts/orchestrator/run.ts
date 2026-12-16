import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import node_path from "node:path";

import {
  changedBasePaths,
  extractCommit,
  type FileChange,
  readChanges,
  resolveBase,
  UsageError,
} from "./changes.ts";
import { CHANGE_RULES } from "./codes.ts";
import { loadConfig, unmatchedGlobs } from "./config.ts";
import {
  duplicateDeclarations,
  oneComponentPerFile,
  singleUseModules,
  smallModules,
} from "./declarations.ts";
import { duplicateApiCalls } from "./endpoints.ts";
import {
  type EngineFinding,
  type Facts,
  groupRecords,
  IMPORT_CODES,
  type ImportRecord,
  type SpecifierRecord,
  type ValueRecord,
} from "./engines.ts";
import { compare, findRoot, listFiles, repoPath, resolveSpecifiers } from "./files.ts";
import { layerBoundary, type LayerMap, mapLayers } from "./layers.ts";
import { countLines, languageOf, maxLines, sharedPrefix, stutter } from "./layout.ts";
import {
  type Affix,
  affix,
  bannedApi,
  classLocation,
  functionLocation,
  isShapeIgnored,
  moduleLevelOnly,
} from "./names.ts";
import { applyNoqa, FileIgnores } from "./noqa.ts";
import { runOxlint, type TypeScriptRequest } from "./oxlint.ts";
import { findLibraries, type PythonRequest, runPython } from "./python.ts";
import { orphanedExports, removedRouteAssertions, removedTextAssertions } from "./removal.ts";
import { type Finding, frameworkDocs } from "./report.ts";
import { readRuffConfig, type RuffConfig, sourceRoots, targetVersionFindings } from "./ruff.ts";
import {
  multipleRevisions,
  newTables,
  readBaseTables,
  readJsProperties,
  unusedColumns,
} from "./schema.ts";
import { isChecked, isTestExempt, isTestFile, readSettings, type Settings } from "./settings.ts";
import { duplicateShapes } from "./shapes.ts";
import { checkStyles } from "./styles.ts";

export interface CheckOptions {
  /** `--config`: a config path instead of the default lookup. */
  config?: string;
  /** `--base`: a revision, or empty for the merge-base with the default branch. */
  base?: string;
  /** `--whole-files`: with `--base`, report every finding in a changed file. */
  wholeFiles?: boolean;
  /** Files and folders to report on, relative to the working directory; none reports all. */
  paths?: readonly string[];
}

export interface Report {
  /** Framework docs the repository's dependencies call for. */
  docs: string[];
  /** Every finding, in path, line and code order. */
  findings: Finding[];
  /** Lines for stderr that do not fail the run. */
  notices: string[];
}

interface Repository {
  root: string;
  files: readonly string[];
  ruff: RuffConfig | undefined;
  settings: Settings;
  layers: LayerMap;
  configPath: string | undefined;
  /** With `--base`: the commit it resolved to and what changed since; undefined reports all. */
  compared: { base: string; changes: ReadonlyMap<string, FileChange> } | undefined;
  wholeFiles: boolean;
}

/**
 * Whether `--base` lets a finding through: its file changed, and for a finding on a
 * statement, a line of that statement changed (unless the file is new or moved, or `--whole-files`).
 * @param repository The run's repository.
 * @param file The finding's file.
 * @param span The finding's lines: the whole definition for a finding about one, else its
 *   statement; undefined for file-level findings.
 * @returns True when the finding is reported.
 */
function inScope(repository: Repository, file: string, span?: readonly [number, number]): boolean {
  const { compared, wholeFiles } = repository;
  if (compared === undefined) {
    return true;
  }
  const change = compared.changes.get(file);
  if (change === undefined) {
    return false;
  }
  if (span === undefined || wholeFiles || change.isNew || change.isMoved) {
    return true;
  }
  const [start, end] = span;
  for (let line = start; line <= end; line += 1) {
    if (change.lines.has(line)) {
      return true;
    }
  }
  return false;
}

/**
 * Codes the engines run: change rules only with `--base`.
 * @param repository The run's repository.
 * @returns The codes.
 */
function engineCodes(repository: Repository): string[] {
  const { settings, compared } = repository;
  return [...settings.codes].filter(code => compared !== undefined || !CHANGE_RULES.has(code));
}

/**
 * Name-glob prefilters for both engines (MNT303, MNT402).
 * @param repository The run's repository.
 * @returns Prefilters for banned APIs and module-level-only calls.
 */
function prefilters(repository: Repository): { apis: Affix[]; calls: Affix[] } {
  const { settings } = repository;
  return {
    apis: settings.codes.has("MNT303")
      ? settings.bannedApis.flatMap(ban => ban.names.map(({ pattern }) => affix(pattern)))
      : [],
    calls: settings.codes.has("MNT402")
      ? settings.moduleLevelOnly.flatMap(entry => entry.names.map(({ pattern }) => affix(pattern)))
      : [],
  };
}

async function pythonRequest(
  repository: Repository,
  checked: readonly string[]
): Promise<PythonRequest> {
  const { root, files, ruff, settings } = repository;
  const python = checked.filter(file => languageOf(file) === "python");
  return {
    files: python,
    codes: engineCodes(repository),
    modules: files.filter(file => languageOf(file) === "python"),
    src: sourceRoots(ruff, files),
    libraries:
      settings.codes.has("MNT203") && python.length > 0 ? await findLibraries(root, files) : [],
    ...prefilters(repository),
  };
}

function typeScriptRequest(repository: Repository, checked: readonly string[]): TypeScriptRequest {
  return {
    files: checked.filter(file => languageOf(file) === "javascript"),
    codes: engineCodes(repository),
    ...prefilters(repository),
  };
}

/**
 * The repository file each TS import a value refers to resolves to (MNT304).
 * @param root Repository root.
 * @param files Every repository file.
 * @param values Value facts of both languages.
 * @returns Target file by `file\0specifier`; packages are left out.
 */
async function valueTargets(
  root: string,
  files: readonly string[],
  values: readonly ValueRecord[]
): Promise<Map<string, string>> {
  const specifiers = values.flatMap(({ file, line, span, refs }): SpecifierRecord[] =>
    languageOf(file) === "javascript"
      ? refs
          .filter(([module]) => module !== "")
          .map(([module]) => ({ kind: "specifier", file, line, span, module, names: null }))
      : []
  );
  const resolved = await resolveSpecifiers(root, files, specifiers);
  return new Map(resolved.map(({ file, module, target }) => [`${file}\0${module}`, target]));
}

/**
 * MNT701 and MNT702, which compare the change with its base.
 * @param repository The checked repository.
 * @param facts Both engines' records.
 * @param imports Resolved imports of both languages, now.
 * @returns Their findings; none without `--base`.
 */
async function removalFindings(
  repository: Repository,
  facts: Facts,
  imports: Promise<ImportRecord[]>
): Promise<EngineFinding[]> {
  const { root, settings, compared } = repository;
  if (compared === undefined) {
    return [];
  }
  const removed = settings.codes.has("MNT701");
  const orphaned = settings.codes.has("MNT702");
  if (!removed && !orphaned) {
    return [];
  }
  const isTest = (file: string): boolean => isTestFile(settings, file);
  const isProduction = (file: string): boolean =>
    languageOf(file) !== undefined && isChecked(settings, file) && !isTest(file);
  const changed = (await changedBasePaths(root, compared.base)).filter(file => isProduction(file));
  const found = await Promise.all([
    removed ? removedTextAssertions(root, compared.base, facts.absences, isTest) : [],
    removed
      ? removedRouteAssertions(root, compared.base, facts.notFound, changed, isTest, isProduction)
      : [],
    orphaned
      ? Promise.all([imports, importsAtBase(repository, compared.base, changed)]).then(
          ([now, before]) => orphanedExports(compared, facts.exports, now, before, isTest)
        )
      : [],
  ]);
  return found.flat();
}

/**
 * What the production files a change modified or deleted imported at the base (MNT702),
 * resolved against the working tree.
 * @param repository The run's repository.
 * @param base A commit from `resolveBase`.
 * @param paths Those files, as the base names them.
 * @returns Their imports at the base.
 */
async function importsAtBase(
  repository: Repository,
  base: string,
  paths: readonly string[]
): Promise<ImportRecord[]> {
  const { root, files, ruff } = repository;
  if (paths.length === 0) {
    return [];
  }
  const directory = await mkdtemp(node_path.join(tmpdir(), "maintainability-base-"));
  try {
    await extractCommit(root, base, paths, directory);
    const python = paths.filter(path => languageOf(path) === "python");
    const engines = await Promise.all([
      runPython(directory, {
        files: python,
        codes: ["MNT702"],
        modules: [...new Set([...files.filter(file => languageOf(file) === "python"), ...python])],
        src: sourceRoots(ruff, files),
        libraries: [],
        apis: [],
        calls: [],
      }),
      runOxlint(directory, {
        files: paths.filter(path => languageOf(path) === "javascript"),
        codes: ["MNT702"],
        apis: [],
        calls: [],
      }),
    ]);
    const facts = groupRecords(engines.flat());
    return [...facts.imports, ...(await resolveSpecifiers(root, files, facts.specifiers))];
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function located({ code, file, line, message }: EngineFinding): Finding {
  return { code, path: file, line, message };
}

/** What the change rules read besides the engines' records. */
interface ChangeInputs {
  /** Table names of the base commit (MNT601). */
  baseTables: ReadonlySet<string>;
  /** Whether the repository's lint keeps one React component per file (MNT104, MNT105). */
  oneComponent: boolean;
}

/**
 * Reads what the change rules need from git and the repository's lint configs.
 * @param repository The run's repository.
 * @returns The inputs; empty without `--base`, when no change rule runs.
 */
async function readChangeInputs(repository: Repository): Promise<ChangeInputs> {
  const { root, settings, compared } = repository;
  if (compared === undefined) {
    return { baseTables: new Set(), oneComponent: false };
  }
  const [baseTables, oneComponent] = await Promise.all([
    settings.codes.has("MNT601")
      ? readBaseTables(root, compared.base, settings)
      : new Set<string>(),
    settings.codes.has("MNT104") || settings.codes.has("MNT105")
      ? oneComponentPerFile(root)
      : false,
  ]);
  return { baseTables, oneComponent };
}

/**
 * Findings of the rules that judge what a change adds (MNT104, MNT105, MNT601, MNT603).
 * @param repository The run's repository.
 * @param facts The engines' records.
 * @param imports Resolved imports of both languages.
 * @param inputs What `readChangeInputs` read.
 * @returns The findings; none without `--base`.
 */
function changeFindings(
  repository: Repository,
  facts: Facts,
  imports: readonly ImportRecord[],
  inputs: ChangeInputs
): EngineFinding[] {
  const { settings, compared } = repository;
  if (compared === undefined) {
    return [];
  }
  const { changes } = compared;
  const { baseTables, oneComponent } = inputs;
  return [
    ...(settings.codes.has("MNT104") ? smallModules(facts.modules, changes, oneComponent) : []),
    ...(settings.codes.has("MNT105")
      ? singleUseModules(
          facts.modules,
          imports,
          changes,
          file => isTestFile(settings, file),
          oneComponent
        )
      : []),
    ...newTables(facts.tables, changes, baseTables),
    ...multipleRevisions(settings, facts.revisions, changes),
  ];
}

/**
 * Runs the engines and every rule on a repository whose config is valid.
 * @param repository The repository and its settings.
 * @returns The findings that survive test exemptions, per-file-ignores and noqa.
 */
async function runRules(repository: Repository): Promise<Finding[]> {
  const { root, files, settings, layers, configPath, compared } = repository;
  const checked = files.filter(file => isChecked(settings, file));
  const [python, typescript, counts, jsReads, changeInputs, styles] = await Promise.all([
    pythonRequest(repository, checked).then(request => runPython(root, request)),
    runOxlint(root, typeScriptRequest(repository, checked)),
    settings.codes.has("MNT103") && checked.some(file => languageOf(file) !== undefined)
      ? countLines(root)
      : new Map<string, number>(),
    settings.codes.has("MNT602") && checked.some(file => languageOf(file) === "javascript")
      ? readJsProperties(root)
      : [],
    readChangeInputs(repository),
    // Always read, so a style sheet's noqa for a rule the config turns off is MNT001.
    checkStyles(
      root,
      checked.filter(file => !isTestFile(settings, file))
    ),
  ]);
  const facts = groupRecords([...python, ...typescript]);
  const codes = engineCodes(repository);
  const resolved = IMPORT_CODES.some(code => codes.includes(code))
    ? resolveSpecifiers(root, files, facts.specifiers).then(found => [...facts.imports, ...found])
    : Promise.resolve([]);
  const [imports, targets, removals] = await Promise.all([
    resolved,
    valueTargets(root, files, facts.values),
    removalFindings(repository, facts, resolved),
  ]);
  const ignores = new FileIgnores(settings);
  const fileLevel = [
    ...(settings.codes.has("MNT101") ? sharedPrefix(checked, settings.sharedPrefix) : []),
    ...(settings.codes.has("MNT102") ? stutter(checked) : []),
    ...(settings.codes.has("MNT103") ? maxLines(counts, checked, settings.maxLines) : []),
  ].filter(finding => !ignores.ignores(finding.code, finding.path));
  const judged = [
    ...facts.findings,
    ...duplicateDeclarations(facts.declarations, imports),
    ...duplicateShapes(
      facts.values,
      targets,
      file => isTestFile(settings, file),
      name => isShapeIgnored(settings, name)
    ),
    ...classLocation(settings, facts.classes),
    ...functionLocation(settings, facts.functions),
    ...bannedApi(settings, facts.apis),
    ...moduleLevelOnly(settings, facts.calls),
    ...unusedColumns(settings, facts.columns, facts.reads, jsReads),
    ...styles.findings.filter(({ code }) => settings.codes.has(code)),
    ...duplicateApiCalls(facts.requests, file => isTestExempt(settings, "MNT307", file)),
    ...removals,
    ...(settings.codes.has("MNT201") ? layerBoundary(settings, layers, imports) : []),
    ...changeFindings(repository, facts, imports, changeInputs),
  ].filter(
    finding =>
      !isTestExempt(settings, finding.code, finding.file) &&
      !ignores.ignores(finding.code, finding.file)
  );
  const unjudged = compared === undefined ? CHANGE_RULES : new Set<string>();
  const { kept, problems } = applyNoqa(
    judged,
    [...facts.noqa, ...styles.noqa],
    settings.codes,
    unjudged
  );
  const statements = [
    ...kept,
    ...problems.filter(
      problem => settings.codes.has(problem.code) && !ignores.ignores(problem.code, problem.file)
    ),
  ].filter(
    finding =>
      CHANGE_RULES.has(finding.code) ||
      inScope(repository, finding.file, finding.extent ?? finding.span)
  );
  // After every ignores() call, so the unused entries are known.
  const unused =
    configPath === undefined || !settings.codes.has("MNT001")
      ? []
      : ignores.unused(files, unjudged, configPath);
  return [
    ...[...fileLevel, ...unused].filter(finding => inScope(repository, finding.path)),
    ...statements.map(finding => located(finding)),
  ];
}

/**
 * Which repository paths the report keeps. Every file is still checked: whether a shape is
 * copied or an import crosses a layer depends on files outside the paths.
 * @param root Repository root.
 * @param cwd Where the check was started.
 * @param paths Files and folders relative to `cwd`; none keeps every path.
 * @returns Whether a repository path is kept.
 */
async function reportedPaths(
  root: string,
  cwd: string,
  paths: readonly string[]
): Promise<(path: string) => boolean> {
  if (paths.length === 0) {
    return () => true;
  }
  // The real path, as git gives the root: a temporary folder on macOS sits behind a symlink.
  const kept = await Promise.all(
    paths.map(async path => {
      const real = await realpath(node_path.resolve(cwd, path)).catch(() => {
        throw new UsageError(`${path} does not exist`);
      });
      const relative = repoPath(root, real);
      if (relative === ".." || relative.startsWith("../") || node_path.isAbsolute(relative)) {
        throw new UsageError(`${path} is outside the repository`);
      }
      return relative;
    })
  );
  return path =>
    kept.some(prefix => prefix === "" || path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * Checks the repository around a directory.
 * @param cwd Where the check was started; the repository root is found from here.
 * @param options Command-line options.
 * @returns The findings, and notices for stderr.
 */
export async function check(cwd: string, options: CheckOptions): Promise<Report> {
  const root = await findRoot(cwd);
  const [config, files, ruff, docs, reported, compared] = await Promise.all([
    loadConfig(root, options.config),
    listFiles(root),
    readRuffConfig(root),
    frameworkDocs(root),
    reportedPaths(root, cwd, options.paths ?? []),
    options.base === undefined
      ? undefined
      : resolveBase(root, options.base).then(async base => ({
          base,
          changes: await readChanges(root, base),
        })),
  ]);
  const settings = readSettings(config.raw);
  const layers = mapLayers(settings, files, config.path);
  const configFindings = [
    ...config.findings,
    ...unmatchedGlobs(config, files),
    ...targetVersionFindings(ruff),
    ...layers.findings,
  ];
  // Any MNT002 stops the run: rules on a config that does not say what it means mislead.
  const findings =
    configFindings.length > 0
      ? configFindings
      : (
          await runRules({
            root,
            files,
            ruff,
            settings,
            layers,
            configPath: config.path,
            compared,
            wholeFiles: options.wholeFiles === true,
          })
        ).filter(finding => reported(finding.path));
  findings.sort(
    (first, second) =>
      compare(first.path, second.path) ||
      (first.line ?? 0) - (second.line ?? 0) ||
      compare(first.code, second.code)
  );
  return { docs, findings, notices: config.notices };
}
