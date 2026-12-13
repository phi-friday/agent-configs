import type { OxlintConfig } from "oxlint";
import { defineConfig } from "oxlint";

const TYPESCRIPT_RECOMMENDED: string[] = [
  "typescript/ban-ts-comment",
  "typescript/no-array-constructor",
  "typescript/no-duplicate-enum-values",
  "typescript/no-empty-object-type",
  "typescript/no-explicit-any",
  "typescript/no-extra-non-null-assertion",
  "typescript/no-misused-new",
  "typescript/no-namespace",
  "typescript/no-non-null-asserted-optional-chain",
  "typescript/no-require-imports",
  "typescript/no-this-alias",
  "typescript/no-unnecessary-type-constraint",
  "typescript/no-unsafe-declaration-merging",
  "typescript/no-unsafe-function-type",
  "typescript/no-unused-expressions",
  "typescript/no-unused-vars",
  "typescript/no-wrapper-object-types",
  "typescript/prefer-as-const",
  "typescript/prefer-namespace-keyword",
  "typescript/triple-slash-reference",
];

const config: OxlintConfig = defineConfig({
  options: {
    typeAware: true,
    reportUnusedDisableDirectives: "error",
    maxWarnings: 0,
  },
  plugins: ["eslint", "unicorn", "typescript", "oxc", "import", "jsdoc", "promise", "node"],
  categories: {
    correctness: "error",
    suspicious: "error",
    pedantic: "warn",
    perf: "warn",
    style: "off",
    restriction: "warn",
  },
  globals: {},
  // Published copies (skills/) and vendored references are not ours to lint.
  ignorePatterns: ["references/**", "skills/**", "**/node_modules/**", "**/*.d.ts"],
  rules: {
    // oxc
    "oxc/no-async-await": "off",
    "oxc/no-optional-chaining": "off",
    "oxc/no-rest-spread-properties": "off",
    // import
    "import/max-dependencies": "off",
    "import/no-default-export": "off",
    "import/no-named-as-default": "off",
    "import/no-duplicates": "error",
    "import/first": "error",
    // unicorn
    "unicorn/prefer-at": "off",
    "unicorn/require-module-specifiers": "off",
    "unicorn/no-array-sort": "off",
    "unicorn/no-array-reverse": "off",
    "unicorn/no-typeof-undefined": "off",
    "unicorn/prefer-string-replace-all": "off",
    // jsdoc
    "jsdoc/require-property-description": "error",
    "jsdoc/no-defaults": "error",
    "jsdoc/require-param": "error",
    "jsdoc/require-param-description": "error",
    "jsdoc/require-returns": "error",
    "jsdoc/require-returns-description": "error",
    "jsdoc/no-bad-blocks": ["error", { preventAllMultiAsteriskBlocks: true }],
    "jsdoc/no-blank-blocks": "error",
    "jsdoc/require-template-description": "error",
    // eslint
    "eslint/no-console": "off",
    "eslint/sort-vars": "off",
    "eslint/max-lines": ["error", { max: 1000 }],
    "eslint/max-lines-per-function": [
      "error",
      {
        IIFEs: false,
        max: 100,
        skipBlankLines: true,
        skipComments: true,
      },
    ],
    "eslint/no-useless-return": "off",
    "eslint/no-inline-comments": "off",
    "eslint/no-warning-comments": "off",
    "eslint/no-param-reassign": "error",
    "eslint/no-undefined": "off",
    "eslint/no-void": "off",
    "eslint/no-use-before-define": "off",
    "eslint/no-promise-executor-return": "off",
    "eslint/no-underscore-dangle": "off",
    "eslint/no-redeclare": ["error", { ignoreDeclarationMerge: false }],
    "eslint/no-unmodified-loop-condition": ["error", { checkConditionalExpressions: true }],
    "eslint/sort-imports": ["error", { ignoreCase: true, ignoreDeclarationSort: true }],
    // typescript
    // oxlint-disable-next-line unicorn/no-useless-spread
    ...{
      ...Object.fromEntries(TYPESCRIPT_RECOMMENDED.map(rule => [rule, "error"])),
    },
    "typescript/strict-boolean-expressions": "off",
    "typescript/only-throw-error": "off",
    "typescript/switch-exhaustiveness-check": [
      "error",
      {
        considerDefaultExhaustiveForUnions: true,
      },
    ],
    "typescript/explicit-function-return-type": [
      "error",
      {
        allowIIFEs: true,
      },
    ],
    "typescript/no-deprecated": "error",
    "typescript/consistent-type-imports": [
      "error",
      {
        prefer: "type-imports",
        fixStyle: "separate-type-imports",
        disallowTypeAnnotations: false,
      },
    ],
    "typescript/no-import-type-side-effects": "error",
    "typescript/promise-function-async": "off",
    "typescript/return-await": "off",
    "typescript/prefer-nullish-coalescing": "off",
    "typescript/no-unsafe-type-assertion": "error",
    "typescript/restrict-template-expressions": "off",
    "typescript/no-unsafe-argument": "off",
    "typescript/no-unsafe-assignment": "off",
    "typescript/no-unsafe-return": "off",
    "typescript/no-unsafe-call": "off",
    "typescript/no-unsafe-member-access": "off",
    "typescript/no-misused-promises": "off",
    "typescript/no-confusing-void-expression": "off",
    "typescript/prefer-readonly-parameter-types": "off",
    "typescript/strict-void-return": "off",
    "typescript/no-unnecessary-type-arguments": "off",
    "typescript/no-floating-promises": "off",
    "typescript/prefer-promise-reject-errors": "off",
    // promise
    "promise/always-return": "off",
  },
  settings: {
    jsdoc: {
      ignorePrivate: false,
      ignoreInternal: false,
      ignoreReplacesDocs: true,
      overrideReplacesDocs: true,
      augmentsExtendsReplacesDocs: false,
      implementsReplacesDocs: false,
      exemptDestructuredRootsFromChecks: false,
    },
  },
  env: {
    builtin: true,
    node: true,
  },
  overrides: [
    {
      // Types live in TypeScript signatures; JSDoc tags carry descriptions only.
      files: ["**/*.{ts,mts}"],
      rules: {
        "jsdoc/require-param-type": "off",
        "jsdoc/require-returns-type": "off",
      },
    },
    {
      files: ["oxlint.config.*", "oxfmt.config.*"],
      rules: {
        "eslint/no-console": "off",
        "no-process-env": "off",
        "no-process-exit": "off",
        "no-default-export": "off",
      },
    },
    {
      // Skill and repository entry points run as `bun scripts/<name>.ts`, never through require(esm).
      files: ["in-progress/*/scripts/*.ts", "scripts/*.ts"],
      rules: {
        "node/no-top-level-await": "off",
      },
    },
    {
      // Repository scripts take their path overrides (REPO_ROOT, LOCK_FILE, ...) from the environment.
      files: ["scripts/*.ts"],
      rules: {
        "node/no-process-env": "off",
      },
    },
    {
      files: ["in-progress/**/*.test.{ts,mts,js,mjs}", "scripts/tests/**/*.ts"],
      rules: {
        "no-process-env": "off",
        "eslint/max-lines-per-function": "off",
        "typescript/no-non-null-assertion": "off",
        "eslint/require-await": "off",
        "eslint/max-classes-per-file": "off",
        "eslint/class-methods-use-this": "off",
        "eslint/no-loop-func": "off",
        "typescript/require-await": "off",
        "typescript/unbound-method": "off",
        "unicorn/consistent-function-scoping": "off",
      },
    },
  ],
});

export default config;
