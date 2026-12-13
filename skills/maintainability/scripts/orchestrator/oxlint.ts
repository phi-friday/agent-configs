import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- the plugin's options type, so a renamed field fails to compile
import type { Options } from "../oxlint/plugin.ts";
import { capture } from "./commands.ts";
import { type EngineFinding, type EngineRecord, parseRecords } from "./engines.ts";
import { repoPath } from "./files.ts";
import type { Affix } from "./names.ts";
import { OXLINT } from "./versions.ts";

const PLUGIN = node_path.join(import.meta.dir, "..", "oxlint", "plugin.ts");

/** What the TypeScript engine is asked to check. */
export interface TypeScriptRequest {
  /** JS/TS files to check, relative to the root. */
  files: readonly string[];
  /** Rule codes enabled for this run. */
  codes: readonly string[];
  /** Banned-api prefilters: names outside every `[prefix, suffix]` are not reported. */
  apis: readonly Affix[];
  /** Module-level-only prefilters, in the same form. */
  calls: readonly Affix[];
}

interface Diagnostic {
  message: string;
  filename: string;
  line: number | undefined;
}

function isDiagnostic(value: unknown): value is { message: string; filename: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof value.message === "string" &&
    "filename" in value &&
    typeof value.filename === "string"
  );
}

function diagnosticLine(value: object): number | undefined {
  const labels: unknown = "labels" in value ? value.labels : undefined;
  const [label]: unknown[] = Array.isArray(labels) ? labels : [];
  const span: unknown =
    typeof label === "object" && label !== null && "span" in label ? label.span : undefined;
  return typeof span === "object" &&
    span !== null &&
    "line" in span &&
    typeof span.line === "number"
    ? span.line
    : undefined;
}

/**
 * Reads oxlint's own diagnostics. Our rule never reports, so each one is oxlint's: a file it
 * could not parse (located), or a crash of the plugin (no location).
 * @param stdout oxlint's `--format=json` output.
 * @returns The diagnostics.
 * @throws {Error} When the output is not oxlint's JSON report.
 */
function readDiagnostics(stdout: string): Diagnostic[] {
  const report: unknown = JSON.parse(stdout);
  const diagnostics: unknown =
    typeof report === "object" && report !== null && "diagnostics" in report
      ? report.diagnostics
      : undefined;
  if (!Array.isArray(diagnostics)) {
    throw new TypeError(`oxlint printed no report: ${stdout}`);
  }
  return diagnostics.flatMap(item =>
    isDiagnostic(item)
      ? [{ message: item.message, filename: item.filename, line: diagnosticLine(item) }]
      : []
  );
}

/**
 * MNT003 for a file oxlint could not parse.
 * @param root Repository root.
 * @param directory oxlint's working directory, which diagnostics are relative to.
 * @param diagnostic A located diagnostic.
 * @returns The finding.
 */
function syntaxError(root: string, directory: string, diagnostic: Diagnostic): EngineFinding {
  const line = diagnostic.line ?? 1;
  const file = repoPath(root, node_path.resolve(directory, diagnostic.filename));
  return {
    kind: "finding",
    file,
    line,
    span: [line, line],
    code: "MNT003",
    message: `cannot parse: ${diagnostic.message}`,
  };
}

/**
 * Bytes of file arguments per oxlint process: a quarter of macOS's 1 MiB `ARG_MAX`, which the
 * environment shares. 2,600 JS/TS files with long paths take about 260 KiB.
 */
const ARGUMENT_BYTES = 256 * 1024;

/**
 * Splits absolute file paths into argument lists that fit one process each.
 * @param paths Absolute paths.
 * @returns Non-empty chunks, in order.
 */
function chunks(paths: readonly string[]): string[][] {
  const result: string[][] = [];
  let current: string[] = [];
  let bytes = 0;
  for (const path of paths) {
    const size = Buffer.byteLength(path) + 1;
    if (current.length > 0 && bytes + size > ARGUMENT_BYTES) {
      result.push(current);
      current = [];
      bytes = 0;
    }
    current.push(path);
    bytes += size;
  }
  return [...result, current];
}

interface Run {
  root: string;
  directory: string;
  request: TypeScriptRequest;
}

/**
 * Runs one oxlint process on one chunk of files, with its own config and record file.
 * @param run The repository, temporary directory and request.
 * @param paths Absolute paths of the chunk.
 * @param index The chunk's number, which names its files.
 * @returns The chunk's records, with MNT003 for files that did not parse.
 * @throws {Error} When oxlint or the plugin fails.
 */
async function runChunk(
  run: Run,
  paths: readonly string[],
  index: number
): Promise<EngineRecord[]> {
  const { root, directory, request } = run;
  const output = node_path.join(directory, `records-${index}.jsonl`);
  const config = node_path.join(directory, `oxlint-${index}.json`);
  const options: Options = {
    root,
    output,
    codes: request.codes,
    apis: request.apis,
    calls: request.calls,
  };
  await writeFile(
    config,
    JSON.stringify({
      plugins: [],
      categories: { correctness: "off" },
      // Other rules' disable comments in the repository would all be "unused" (decision 35).
      options: { reportUnusedDisableDirectives: "off" },
      jsPlugins: [PLUGIN],
      rules: { "mnt/check": ["error", options] },
    })
  );
  const { stdout, stderr, exitCode } = await capture(
    [
      "bunx",
      "--bun",
      `oxlint@${OXLINT}`,
      "-c",
      config,
      "--format=json",
      "--no-ignore",
      "--disable-nested-config",
      ...paths,
    ],
    // Run outside the repository so its bunfig.toml or package.json cannot change bunx.
    directory
  );
  if (exitCode !== 0 && exitCode !== 1) {
    throw new Error(`oxlint failed (exit ${exitCode}): ${stderr.trim()}`);
  }
  const diagnostics = readDiagnostics(stdout);
  const crash = diagnostics.find(diagnostic => diagnostic.line === undefined);
  if (crash !== undefined) {
    throw new Error(`TypeScript engine failed: ${crash.message}`);
  }
  // The plugin creates the file with its first record.
  const file = Bun.file(output);
  const records = (await file.exists()) ? await file.text() : "";
  return [
    ...parseRecords(records, "TypeScript engine"),
    ...diagnostics.map(diagnostic => syntaxError(root, directory, diagnostic)),
  ];
}

/**
 * Runs oxlint with the skill's plugin as the only rule, one process per chunk of files, all at
 * once. Configs and output live in a fresh temporary directory, removed afterwards, so nothing
 * is written to the repository or the skill (decision 33). The repository's own oxlint config,
 * nested configs and ignore files are not read: the orchestrator already chose the files.
 * @param root Repository root.
 * @param request Files and rules to check.
 * @returns The engine's records, with MNT003 for files that did not parse.
 * @throws {Error} When oxlint or the plugin fails.
 */
export async function runOxlint(root: string, request: TypeScriptRequest): Promise<EngineRecord[]> {
  if (request.files.length === 0) {
    return [];
  }
  const directory = await mkdtemp(node_path.join(tmpdir(), "maintainability-"));
  try {
    // Without node_modules Bun would download any package the plugin imports at run time;
    // the plugin may import only node builtins and its own files (decision 2).
    await writeFile(node_path.join(directory, "bunfig.toml"), '[install]\nauto = "disable"\n');
    const paths = request.files.map(file => node_path.join(root, file));
    const results = await Promise.all(
      chunks(paths).map((chunk, index) => runChunk({ root, directory, request }, chunk, index))
    );
    return results.flat();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
