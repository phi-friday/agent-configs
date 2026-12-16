/** What the run does with one rule code. */
interface CodeSpec {
  /** The established name. */
  readonly name: string;
  /**
   * When the rule runs without `[rules] select`: `always` (`[rules] ignore` cannot drop it),
   * `default`, or once the named config table is present. Absent: only when selected.
   */
  readonly on?:
    | "always"
    | "default"
    | "layers"
    | "class-location"
    | "function-location"
    | "banned-api"
    | "module-level-only";
  /**
   * Test files are exempt: they may reach across layers, wrap, and set up inside functions.
   * `test-modules`: only files named as tests (`test_*.py`, `*_test.py`, `conftest.py`,
   * `*.test.*`, `*.spec.*`) are;
   * helper modules in test folders are checked like any other.
   */
  readonly testExempt?: true | "test-modules";
  /** Judges what a change adds, so it runs only with `--base`. */
  readonly changeOnly?: true;
}

/** Every rule code the skill reports; `references/codes.md` lists the same names. */
export const CODE_SPECS = {
  MNT001: { name: "unused-noqa", on: "default" },
  // MNT002 and MNT003 say part of the repository was not checked.
  MNT002: { name: "invalid-config", on: "always" },
  MNT003: { name: "syntax-error", on: "always" },
  MNT004: { name: "misplaced-noqa", on: "default" },
  MNT101: { name: "shared-prefix", on: "default" },
  MNT102: { name: "stutter", on: "default" },
  MNT103: { name: "max-lines", on: "default" },
  MNT104: { name: "small-module", on: "default", testExempt: "test-modules", changeOnly: true },
  MNT105: {
    name: "single-use-module",
    on: "default",
    testExempt: "test-modules",
    changeOnly: true,
  },
  MNT201: { name: "layer-boundary", on: "layers", testExempt: true },
  MNT202: { name: "import-private-name", on: "default" },
  MNT203: { name: "copied-library-value", on: "default", testExempt: true },
  MNT301: { name: "duplicate-declaration", on: "default" },
  MNT302: { name: "class-location", on: "class-location", testExempt: true },
  MNT303: { name: "banned-api", on: "banned-api" },
  MNT304: { name: "duplicate-shape", on: "default" },
  MNT305: { name: "function-location", on: "function-location", testExempt: true },
  MNT306: { name: "duplicate-css-value", on: "default" },
  MNT307: { name: "duplicate-api-call", on: "default", testExempt: "test-modules" },
  MNT308: { name: "sass-variable-in-custom-property", on: "default" },
  MNT401: { name: "thin-wrapper", on: "default", testExempt: true },
  MNT402: { name: "module-level-only", on: "module-level-only", testExempt: true },
  MNT501: { name: "type-bypass", on: "default" },
  MNT502: { name: "error-message-comparison", on: "default", testExempt: true },
  MNT503: { name: "suppression-without-reason", on: "default" },
  MNT601: { name: "new-table", changeOnly: true },
  MNT602: { name: "unused-column" },
  MNT603: { name: "multiple-revisions", changeOnly: true },
  MNT701: { name: "removed-text-assertion", on: "default", changeOnly: true },
  MNT702: { name: "orphaned-export", on: "default", changeOnly: true },
} as const;

export type Code = keyof typeof CODE_SPECS;

export function isCode(value: string): value is Code {
  return Object.hasOwn(CODE_SPECS, value);
}

/** The table as `CodeSpec`s; the assignment checks every entry's shape. */
const BY_CODE: Readonly<Record<Code, CodeSpec>> = CODE_SPECS;

function codesWhere(test: (rule: CodeSpec) => boolean): Code[] {
  return Object.keys(CODE_SPECS).filter(
    (code): code is Code => isCode(code) && test(BY_CODE[code])
  );
}

/** Codes that say part of the repository was not checked; `[rules] ignore` cannot drop them. */
export const ALWAYS_ON: ReadonlySet<string> = new Set(codesWhere(({ on }) => on === "always"));

/** Rules that run without any table in the config. */
export const DEFAULT_CODES: readonly Code[] = codesWhere(
  ({ on }) => on === "always" || on === "default"
);

/** Rules that are on by default once their table is in the config. */
export const TABLE_CODES: ReadonlyMap<string, Code> = new Map(
  codesWhere(() => true).flatMap(code => {
    const { on } = BY_CODE[code];
    return on === undefined || on === "always" || on === "default" ? [] : [[on, code] as const];
  })
);

/** Rules test files are exempt from. */
export const TEST_EXEMPT: ReadonlySet<string> = new Set(
  codesWhere(rule => rule.testExempt !== undefined)
);

/** Of those, rules that still check helper modules in test folders. */
export const TEST_MODULES_EXEMPT: ReadonlySet<string> = new Set(
  codesWhere(rule => rule.testExempt === "test-modules")
);

/**
 * Rules that judge what a change adds: they run only with `--base`, and the changed-line
 * filter does not apply to them. Without `--base` their noqa and per-file-ignores codes are
 * not judged.
 */
export const CHANGE_RULES: ReadonlySet<string> = new Set(
  codesWhere(rule => rule.changeOnly === true)
);
