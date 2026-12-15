/** What a finished command printed, and how it exited. */
export interface Output {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/**
 * Runs a command to completion and reads both of its outputs.
 * @param command The program and its arguments.
 * @param cwd Directory to run it in.
 * @param stdin Text to write to its standard input; none by default.
 * @returns Its outputs and exit code.
 */
export async function capture(
  command: readonly string[],
  cwd: string,
  stdin?: string
): Promise<Output> {
  const proc = Bun.spawn([...command], {
    cwd,
    stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { stdout, stderr, exitCode };
}

/**
 * Runs `rg` in the repository, under its ignore rules.
 * @param root Repository root.
 * @param args rg's arguments.
 * @param stdin Text for rg's standard input, such as patterns for `--file -`.
 * @returns rg's output; empty when nothing matched.
 * @throws {Error} When rg fails: it exits 1 for no match or no file, above 1 for an error.
 */
export async function ripgrep(
  root: string,
  args: readonly string[],
  stdin?: string
): Promise<string> {
  const { stdout, stderr, exitCode } = await capture(["rg", ...args], root, stdin);
  if (exitCode > 1) {
    throw new Error(`rg ${args.join(" ")} failed in ${root}: ${stderr.trim()}`);
  }
  return stdout;
}
