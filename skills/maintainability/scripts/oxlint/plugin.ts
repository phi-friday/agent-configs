/**
 * The TypeScript engine: one oxlint rule, `mnt/check`, that walks each file once and writes
 * records for the orchestrator. It never calls `context.report`, so an `oxlint-disable`
 * comment in the checked repository cannot hide our findings.
 */
import { appendFileSync } from "node:fs";

// oxlint-disable-next-line import/no-relative-parent-imports -- one record type for both sides; a skill has no package.json import map
import type { EngineRecord } from "../orchestrator/engines.ts";
// oxlint-disable-next-line import/no-relative-parent-imports -- records name files as the orchestrator does
import { repoPath } from "../orchestrator/files.ts";
// oxlint-disable-next-line import/no-relative-parent-imports -- the affix type the orchestrator passes in
import type { Affix } from "../orchestrator/names.ts";
// oxlint-disable-next-line import/no-relative-parent-imports -- the shared guard for parsed values
import { isStringList, isStringPairs } from "../orchestrator/parsed.ts";
import { absenceAssertions } from "./absences.ts";
import { typeBypass } from "./bypass.ts";
import { errorMessageComparison } from "./catches.ts";
import { noqaComments, suppressionWithoutReason } from "./comments.ts";
import { declarations, exportedNames, publicNames } from "./declarations.ts";
import { apiRequests } from "./endpoints.ts";
import { importSpecifiers } from "./imports.ts";
import { apiUse, classBases, functionNames, moduleLevelCalls } from "./names.ts";
import { values } from "./shapes.ts";
import {
  type Context,
  type Node,
  referenceIndex,
  resolver,
  type Variable,
  type Visitor,
} from "./tree.ts";
import { thinWrapper } from "./wrappers.ts";

/** What the orchestrator puts in the rule's options. */
export interface Options {
  /** Repository root; records name files relative to it. */
  root: string;
  /** File the records are appended to, one JSON object per line. */
  output: string;
  /** Rule codes enabled for this run. */
  codes: readonly string[];
  /** Banned-api prefilters (MNT303). */
  apis: readonly Affix[];
  /** Module-level-only prefilters (MNT402). */
  calls: readonly Affix[];
}

/** What every rule reads and writes for the file being walked. */
export interface FileState {
  readonly path: string;
  readonly context: Context;
  readonly enabled: ReadonlySet<string>;
  readonly apis: readonly Affix[];
  readonly calls: readonly Affix[];
  readonly records: EngineRecord[];
  /** Each reference by its identifier's start: the variable it reads, or null for a global. */
  readonly references: () => ReadonlyMap<number, Variable | null>;
  /** The dotted name an identifier or property chain refers to, through the file's imports. */
  readonly resolve: (node: Node) => string | undefined;
}

export type Rule = (state: FileState) => Visitor;

const RULES: readonly Rule[] = [
  noqaComments,
  suppressionWithoutReason,
  typeBypass,
  errorMessageComparison,
  thinWrapper,
  importSpecifiers,
  declarations,
  values,
  publicNames,
  exportedNames,
  classBases,
  functionNames,
  apiUse,
  moduleLevelCalls,
  absenceAssertions,
  apiRequests,
];

function isOptions(value: unknown): value is Options {
  return (
    typeof value === "object" &&
    value !== null &&
    "root" in value &&
    typeof value.root === "string" &&
    "output" in value &&
    typeof value.output === "string" &&
    "codes" in value &&
    isStringList(value.codes) &&
    "apis" in value &&
    isStringPairs(value.apis) &&
    "calls" in value &&
    isStringPairs(value.calls)
  );
}

type Handler = (node: Node) => void;

/**
 * Joins every rule's handlers; a node type several rules handle calls them in rule order.
 * @param visitors Each rule's handlers for this file.
 * @returns One handler per node type.
 */
function merge(visitors: readonly Visitor[]): Visitor {
  const byType = new Map<string, Handler[]>();
  for (const visitor of visitors) {
    for (const type of Object.keys(visitor)) {
      // A string key reads the visitor's `(node: Node) => void` index signature.
      const handler = visitor[type];
      if (handler !== undefined) {
        byType.set(type, [...(byType.get(type) ?? []), handler]);
      }
    }
  }
  return Object.fromEntries(
    [...byType].map(([type, handlers]): [string, Handler] => [
      type,
      (node): void => {
        for (const handler of handlers) {
          handler(node);
        }
      },
    ])
  );
}

/**
 * Builds the handlers for one file.
 * @param context oxlint's rule context.
 * @returns The handlers.
 * @throws {Error} When the options are not the orchestrator's.
 */
function create(context: Context): Visitor {
  const [options] = context.options;
  if (!isOptions(options)) {
    throw new Error(`mnt/check got unexpected options: ${JSON.stringify(options)}`);
  }
  const references = referenceIndex(context);
  const state: FileState = {
    path: repoPath(options.root, context.filename),
    context,
    enabled: new Set(options.codes),
    apis: options.apis,
    calls: options.calls,
    records: [],
    references,
    resolve: resolver(references),
  };
  const exit = (): void => {
    if (state.records.length > 0) {
      appendFileSync(
        options.output,
        state.records.map(record => `${JSON.stringify(record)}\n`).join("")
      );
    }
  };
  return merge([...RULES.map(rule => rule(state)), { "Program:exit": exit }]);
}

interface Plugin {
  meta: { name: string };
  rules: Record<string, { meta: { schema: false }; create: typeof create }>;
}

const plugin: Plugin = {
  meta: { name: "mnt" },
  rules: {
    // `schema: false` lets the rule take the orchestrator's options object.
    check: { meta: { schema: false }, create },
  },
};

export default plugin;
