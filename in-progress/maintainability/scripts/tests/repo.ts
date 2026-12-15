import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- runs commands as the orchestrator does
import { capture, type Output } from "../orchestrator/commands.ts";
// oxlint-disable-next-line import/no-relative-parent-imports -- the report's own finding type
import type { Finding } from "../orchestrator/report.ts";

const CHECK = node_path.join(import.meta.dir, "..", "check.ts");

export interface CheckResult {
  exitCode: number;
  findings: Finding[];
  stderr: string;
}

const created: string[] = [];

/**
 * A Python thin wrapper (MNT401) whose header is the line of `def`.
 * @param name Function name.
 * @param parameter Parameter name.
 * @returns Two lines of Python.
 */
export function pythonWrapper(name = "wrap", parameter = "value"): string {
  return `def ${name}(${parameter}: list[int]) -> int:\n    return len(${parameter})\n`;
}

/**
 * A Python module whose line 3 is an MNT501 finding (`typing.cast`).
 * @param comment Text appended to line 3.
 * @returns The module source.
 */
export function pythonCast(comment = ""): string {
  return `from typing import cast\n\nVALUE = cast(int, 1)${comment}\n`;
}

/**
 * A TypeScript module whose line 2 is an MNT501 finding (`as any`).
 * @param comment Text appended to line 2.
 * @returns The module source.
 */
export function typescriptAny(comment = ""): string {
  return `const raw: unknown = 1;\nexport const value = raw as any;${comment}\n`;
}

/**
 * Creates an empty temporary directory; `removeRepos` deletes it after the test.
 * @param prefix The directory name's start.
 * @returns Its absolute path.
 */
export async function makeTempDirectory(prefix: string): Promise<string> {
  // noqa: MNT304 -- the skill imports nothing outside its own folder
  const directory = await mkdtemp(node_path.join(tmpdir(), prefix));
  created.push(directory);
  return directory;
}

/**
 * Creates a throwaway repository; `removeRepos` deletes it after the test.
 * @param files Relative path → file content.
 * @returns The repository's absolute path.
 */
export async function makeRepo(files: Record<string, string>): Promise<string> {
  const root = await makeTempDirectory("mnt-test-");
  await writeFiles(root, files);
  return root;
}

/**
 * Runs git in a test repository, with a fixed identity and no signing or hooks.
 * @param root A directory from `makeRepo`.
 * @param args git arguments.
 */
export async function git(root: string, ...args: string[]): Promise<void> {
  const settings = [
    "user.name=test",
    "user.email=test@example.com",
    "commit.gpgsign=false",
    "core.hooksPath=/dev/null",
  ];
  const { stderr, exitCode } = await capture(
    ["git", ...settings.flatMap(setting => ["-c", setting]), ...args],
    root
  );
  if (exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${root}: ${stderr}`);
  }
}

/**
 * Makes `root` a git repository on branch main, the way real repositories are.
 * @param root A directory from `makeRepo`.
 */
export async function gitInit(root: string): Promise<void> {
  await git(root, "init", "--quiet", "--initial-branch=main");
}

/**
 * Commits everything in the working tree.
 * @param root A git repository from `gitInit`.
 */
export async function gitCommit(root: string): Promise<void> {
  await git(root, "add", "--all");
  await git(root, "commit", "--quiet", "--message", "change");
}

/**
 * Creates a repository whose files are its first commit, for `--base` tests.
 * @param files Relative path → file content of the commit.
 * @returns The repository's absolute path.
 */
export async function committedRepo(files: Record<string, string>): Promise<string> {
  const root = await makeRepo(files);
  await gitInit(root);
  await gitCommit(root);
  return root;
}

/**
 * Writes files into an existing repository, replacing any that are there.
 * @param root A directory from `makeRepo`.
 * @param files Relative path → file content.
 */
export async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
  // noqa: MNT304 -- the skill imports nothing outside its own folder
  await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      const target = node_path.join(root, path);
      await mkdir(node_path.dirname(target), { recursive: true });
      await writeFile(target, content);
    })
  );
}

/** Deletes every directory `makeTempDirectory` created, repositories included. */
export async function removeRepos(): Promise<void> {
  // noqa: MNT304 -- the skill imports nothing outside its own folder
  await Promise.all(created.splice(0).map(root => rm(root, { recursive: true, force: true })));
}

function isFinding(value: unknown): value is Finding {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof value.code === "string" &&
    "path" in value &&
    typeof value.path === "string" &&
    "message" in value &&
    typeof value.message === "string"
  );
}

/**
 * Runs check.ts without parsing its output.
 * @param cwd Directory to run in.
 * @param args Command-line arguments.
 * @param script The check.ts to run; this skill's by default.
 * @returns Exit code, stdout and stderr.
 */
export async function runCheckRaw(
  cwd: string,
  args: readonly string[],
  script: string = CHECK
): Promise<Output> {
  return await capture([process.execPath, script, ...args], cwd);
}

/**
 * Runs check.ts with --json and parses its report.
 * @param cwd Directory to run in.
 * @param args Extra command-line arguments.
 * @param script The check.ts to run; this skill's by default.
 * @returns Exit code, findings, and stderr.
 */
export async function runCheck(
  cwd: string,
  args: readonly string[] = [],
  script: string = CHECK
): Promise<CheckResult> {
  const { stdout, stderr, exitCode } = await runCheckRaw(cwd, ["--json", ...args], script);
  let report: unknown;
  try {
    report = JSON.parse(stdout);
  } catch {
    report = undefined;
  }
  const findings: unknown =
    typeof report === "object" && report !== null && "findings" in report
      ? report.findings
      : undefined;
  if (!Array.isArray(findings) || !findings.every(item => isFinding(item))) {
    throw new Error(
      `check.ts did not print a report (exit ${exitCode}).\nstdout: ${stdout}\nstderr: ${stderr}`
    );
  }
  return { exitCode, findings, stderr };
}

/**
 * Checks a new repository and keeps the findings of one code.
 * @param code The rule code.
 * @param files Repository files, by path.
 * @returns Each finding as `[path, line, message]`.
 */
export async function findingsOf(
  code: string,
  files: Record<string, string>
): Promise<[string, number | undefined, string][]> {
  const result = await runCheck(await makeRepo(files));
  return result.findings
    .filter(finding => finding.code === code)
    .map(({ path, line, message }) => [path, line, message]);
}
