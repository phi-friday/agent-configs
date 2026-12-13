#!/usr/bin/env bun
/**
 * Internal: resolves JS/TS import specifiers for orchestrator/layers.ts, the way Bun does,
 * reading the repository's tsconfig `paths` and package.json `imports` (decision 29). It is
 * run as `bun --no-install`, so a package that is not installed fails at once instead of being
 * downloaded into Bun's global cache (Bun auto-installs when it finds no node_modules).
 *
 * stdin: JSON `[[directory, specifier], ...]`. stdout: JSON, a path or null for each pair.
 */

import { isStringPairs } from "./orchestrator/parsed.ts";

const pairs: unknown = await Bun.stdin.json();
if (!isStringPairs(pairs)) {
  throw new TypeError("resolve.ts expects [[directory, specifier], ...] on stdin");
}
const results = await Promise.allSettled(
  pairs.map(([directory, specifier]) => Bun.resolve(specifier, directory))
);
process.stdout.write(
  JSON.stringify(results.map(result => (result.status === "fulfilled" ? result.value : null)))
);
