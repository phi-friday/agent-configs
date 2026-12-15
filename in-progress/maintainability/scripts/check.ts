#!/usr/bin/env bun
import { parseArgs } from "node:util";

import { UsageError } from "./orchestrator/changes.ts";
import { formatDocs, formatText } from "./orchestrator/report.ts";
import { check } from "./orchestrator/run.ts";

/**
 * Lets `--base` stand without a value: a bare `--base` means the default branch.
 * @param args Command-line arguments.
 * @returns The arguments with a bare `--base` written as `--base=`.
 */
function bareBase(args: readonly string[]): string[] {
  return args.map((arg, index) =>
    arg === "--base" && (args[index + 1] === undefined || args[index + 1]?.startsWith("-") === true)
      ? "--base="
      : arg
  );
}

try {
  const { values, positionals } = parseArgs({
    args: bareBase(process.argv.slice(2)),
    allowPositionals: true,
    options: {
      config: { type: "string" },
      json: { type: "boolean" },
      base: { type: "string" },
      "whole-files": { type: "boolean" },
    },
  });
  if (values["whole-files"] === true && values.base === undefined) {
    throw new UsageError("--whole-files needs --base");
  }
  const report = await check(process.cwd(), {
    config: values.config,
    base: values.base,
    wholeFiles: values["whole-files"],
    paths: positionals,
  });
  for (const notice of report.notices) {
    console.error(`maintainability: ${notice}`);
  }
  process.stdout.write(
    values.json === true
      ? `${JSON.stringify({ docs: report.docs, findings: report.findings })}\n`
      : formatDocs(report.docs) + formatText(report.findings)
  );
  process.exitCode = report.findings.length > 0 ? 1 : 0;
} catch (error) {
  // Exit 2 for anything that is not a report: bad arguments, an unknown revision, a crash.
  const usage = error instanceof UsageError || (error instanceof TypeError && "code" in error);
  console.error(usage ? `maintainability: ${error.message}` : error);
  process.exitCode = 2;
}
