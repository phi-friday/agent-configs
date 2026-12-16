import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import node_path from "node:path";

const SCRIPTS_DIR = node_path.join(import.meta.dir, "..");

// The scripts' path overrides; a test sets the ones it means, never inherits them.
const SCRIPT_VARIABLES = new Set(["REPO_ROOT", "LOCK_FILE", "IN_PROGRESS_DIR", "SKILLS_DIR"]);

const created: string[] = [];

export interface ScriptResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface NpxCall {
  cwd: string;
  args: string[];
}

/**
 * Creates an empty temporary directory; `removeTempDirectories` deletes it after the test.
 * @returns Its absolute path.
 */
export async function newTempDirectory(): Promise<string> {
  // noqa: MNT304 -- in-progress skills are self-contained, so they cannot share this
  const directory = await mkdtemp(node_path.join(tmpdir(), "agent-configs-test-"));
  created.push(directory);
  return directory;
}

/** Deletes every directory `newTempDirectory` created. */
export async function removeTempDirectories(): Promise<void> {
  // noqa: MNT304 -- in-progress skills are self-contained, so they cannot share this
  await Promise.all(
    created.splice(0).map(directory => rm(directory, { recursive: true, force: true }))
  );
}

/**
 * Writes files under a root, creating their folders.
 * @param root The directory the paths are relative to.
 * @param files Relative path → file content.
 */
export async function writeTree(root: string, files: Record<string, string>): Promise<void> {
  // noqa: MNT304 -- in-progress skills are self-contained, so they cannot share this
  await Promise.all(
    Object.entries(files).map(async ([relative, content]) => {
      const path = node_path.join(root, relative);
      await mkdir(node_path.dirname(path), { recursive: true });
      await writeFile(path, content);
    })
  );
}

/**
 * Runs one of the scripts in `scripts/` as its own process, as a person would.
 * @param name The script's file name, e.g. `publish-skills.ts`.
 * @param env Variables set on top of this process's environment.
 * @returns Its exit code and output.
 */
export async function runScript(name: string, env: Record<string, string>): Promise<ScriptResult> {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([variable]) => !SCRIPT_VARIABLES.has(variable))
  );
  const child = Bun.spawn([process.execPath, node_path.join(SCRIPTS_DIR, name)], {
    env: { ...inherited, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stdout, stderr };
}

/**
 * Puts a fake `npx` in a new folder: it records each call in `log` and exits with `exitCode`.
 * @param exitCode The exit code every call returns.
 * @returns The folder, to use as `PATH`, and the log file `readNpxCalls` reads.
 */
export async function fakeNpx(exitCode = 0): Promise<{ bin: string; log: string }> {
  const directory = await newTempDirectory();
  const bin = node_path.join(directory, "bin");
  const log = node_path.join(directory, "npx.log");
  const script = node_path.join(bin, "npx");
  await mkdir(bin);
  await writeFile(
    script,
    `#!/bin/sh\nprintf '%s\\n' "---" "$(pwd -P)" "$@" >> '${log}'\nexit ${exitCode}\n`
  );
  await chmod(script, 0o755);
  return { bin, log };
}

/**
 * Reads the calls a fake `npx` recorded, in order.
 * @param log The log file from `fakeNpx`.
 * @returns One entry per call; empty when it was never called.
 */
export async function readNpxCalls(log: string): Promise<NpxCall[]> {
  const text = await readFile(log, "utf8").catch(() => "");
  return text
    .split("---\n")
    .slice(1)
    .map(block => {
      const [cwd = "", ...args] = block.trimEnd().split("\n");
      return { cwd, args };
    });
}

/**
 * Lists the files and symlinks under a directory.
 * @param root The directory.
 * @returns Their paths relative to `root`, with `/`, sorted.
 */
export async function listTree(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter(entry => !entry.isDirectory())
    .map(entry => node_path.relative(root, node_path.join(entry.parentPath, entry.name)))
    .map(path => path.split(node_path.sep).join("/"))
    .sort();
}

/**
 * Runs git in a directory, with a fixed identity and no signing.
 * @param directory Where git runs.
 * @param args git's arguments.
 * @returns Its trimmed stdout.
 */
export function gitIn(directory: string, ...args: string[]): string {
  const settings = ["user.name=test", "user.email=test@example.com", "commit.gpgsign=false"];
  const result = Bun.spawnSync(["git", ...settings.flatMap(s => ["-c", s]), ...args], {
    cwd: directory,
  });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`);
  }
  return result.stdout.toString().trim();
}

/**
 * Commits everything in a directory, making it a git repository first if it is not one.
 * @param directory The directory.
 * @returns The new commit's hash.
 */
export function commitAll(directory: string): string {
  gitIn(directory, "init", "--quiet");
  gitIn(directory, "add", "--all");
  gitIn(directory, "commit", "--quiet", "--message", "update");
  return gitIn(directory, "rev-parse", "HEAD");
}
