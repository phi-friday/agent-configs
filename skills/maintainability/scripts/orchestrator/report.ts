import node_path from "node:path";

import type { Code } from "./codes.ts";
import { isTable, parseToml } from "./parsed.ts";

/** One line of the report. */
export interface Finding {
  code: Code;
  path: string;
  /** Absent for findings about a whole file (its name or size) or the config. */
  line?: number;
  message: string;
}

/**
 * The framework docs to read, as a block ahead of the findings.
 * @param docs Absolute paths.
 * @returns The block and a blank line, or nothing when there are no docs.
 */
export function formatDocs(docs: readonly string[]): string {
  return docs.length === 0
    ? ""
    : `Framework docs to read:\n${docs.map(doc => `  ${doc}\n`).join("")}\n`;
}

/**
 * The human report: `path:line: CODE message` per finding (`path: CODE message` for a
 * file-level finding), then a count, as ruff prints.
 * @param findings Sorted findings.
 * @returns The text, ending in a newline.
 */
export function formatText(findings: readonly Finding[]): string {
  if (findings.length === 0) {
    return "All checks passed!\n";
  }
  const lines = findings.map(
    ({ code, path, line, message }) =>
      `${line === undefined ? path : `${path}:${line}`}: ${code} ${message}`
  );
  const count = findings.length === 1 ? "1 finding" : `${findings.length} findings`;
  return `${lines.join("\n")}\nFound ${count}.\n`;
}

/** The skill's framework docs; each is named after the package it covers (decision 28). */
const FRAMEWORKS = node_path.join(import.meta.dir, "..", "..", "references", "frameworks");

/** The name at the start of a PEP 508 requirement such as `SQLAlchemy[asyncio]==2.1`. */
const REQUIREMENT_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?/u;

/**
 * A Python package name in lowercase, as the docs are named.
 * @param requirement A requirement string.
 * @returns The name, or undefined when the string does not start with one.
 */
function pythonName(requirement: string): string | undefined {
  return REQUIREMENT_NAME.exec(requirement.trim())?.[0].toLowerCase();
}

/**
 * Package names in `[project].dependencies` and every `[dependency-groups]` list.
 * `{ include-group = … }` entries name groups, not packages.
 * @param root Repository root.
 * @returns Normalized names.
 */
async function pythonDependencies(root: string): Promise<string[]> {
  const file = Bun.file(node_path.join(root, "pyproject.toml"));
  if (!(await file.exists())) {
    return [];
  }
  const pyproject = parseToml(await file.text());
  const project = isTable(pyproject.project) ? pyproject.project.dependencies : undefined;
  const groups = isTable(pyproject["dependency-groups"])
    ? Object.values(pyproject["dependency-groups"])
    : [];
  return [project, ...groups]
    .flatMap(list => (Array.isArray(list) ? list : []))
    .flatMap(entry => (typeof entry === "string" ? (pythonName(entry) ?? []) : []));
}

/**
 * Package names in package.json `dependencies` and `devDependencies`.
 * @param root Repository root.
 * @returns The names as written.
 */
async function jsDependencies(root: string): Promise<string[]> {
  const file = Bun.file(node_path.join(root, "package.json"));
  if (!(await file.exists())) {
    return [];
  }
  const manifest: unknown = await file.json();
  if (!isTable(manifest)) {
    return [];
  }
  const { dependencies, devDependencies } = manifest;
  return [dependencies, devDependencies].flatMap(table =>
    isTable(table) ? Object.keys(table) : []
  );
}

/**
 * The framework docs to read for a repository: those named after one of its dependencies.
 * Only the root manifests are read.
 * @param root Repository root.
 * @returns Absolute paths, sorted.
 */
export async function frameworkDocs(root: string): Promise<string[]> {
  const [python, js, docs] = await Promise.all([
    pythonDependencies(root),
    jsDependencies(root),
    Array.fromAsync(new Bun.Glob("**/*.md").scan({ cwd: FRAMEWORKS })),
  ]);
  const names = new Set([...python, ...js]);
  return docs
    .filter(doc => names.has(doc.slice(0, -".md".length)))
    .map(doc => node_path.join(FRAMEWORKS, doc))
    .sort();
}
