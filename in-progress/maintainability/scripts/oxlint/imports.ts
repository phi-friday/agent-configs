// oxlint-disable-next-line import/no-relative-parent-imports -- the record contract both sides share
import { IMPORT_CODES } from "../orchestrator/engines.ts";
import type { Rule } from "./plugin.ts";
import {
  listedName,
  type Node,
  type NodeOf,
  propertyName,
  spanOf,
  specifierName,
  staticString,
  type Visitor,
} from "./tree.ts";

/** The calls that replace a module in a test, by object: Vitest, Jest and `bun:test`. */
const MODULE_MOCKS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["vi", new Set(["mock", "doMock"])],
  ["jest", new Set(["mock", "doMock", "unstable_mockModule"])],
  ["mock", new Set(["module"])],
]);

/**
 * Whether a call replaces a module in a test: `vi.mock("./foo")`, `jest.mock("./foo")`,
 * `mock.module("./foo", factory)`.
 * @param node A call.
 * @returns True for a module mock.
 */
function mocksModule(node: NodeOf<"CallExpression">): boolean {
  const { callee } = node;
  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    MODULE_MOCKS.get(callee.object.name)?.has(propertyName(callee) ?? "") === true
  );
}

/**
 * The names an import takes from its module (MNT702).
 * @param node An import declaration.
 * @returns The names, `default` for a default import; null for a namespace import.
 */
function importedNames(node: NodeOf<"ImportDeclaration">): string[] | null {
  const names = node.specifiers.map(specifier => specifierName(specifier));
  return names.includes("*") ? null : names;
}

/**
 * Import facts (`IMPORT_CODES`): every static specifier of an import, re-export, dynamic
 * import, `import()` type or module mock, type-only ones included, and the names each takes.
 * Resolution needs `await`, which a rule handler cannot do, so the orchestrator resolves them.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const importSpecifiers: Rule = (state): Visitor => {
  if (!IMPORT_CODES.some(code => state.enabled.has(code))) {
    return {};
  }
  const record = (node: Node | null, names: string[] | null): void => {
    const module = staticString(node);
    if (node !== null && module !== undefined) {
      state.records.push({
        kind: "specifier",
        file: state.path,
        line: node.loc.start.line,
        span: spanOf(node),
        module,
        names,
      });
    }
  };
  return {
    ImportDeclaration(node: NodeOf<"ImportDeclaration">): void {
      record(node.source, importedNames(node));
    },
    ExportNamedDeclaration(node: NodeOf<"ExportNamedDeclaration">): void {
      record(
        node.source,
        node.specifiers.map(({ local }) => listedName(local))
      );
    },
    ExportAllDeclaration(node: NodeOf<"ExportAllDeclaration">): void {
      record(node.source, null);
    },
    ImportExpression(node: NodeOf<"ImportExpression">): void {
      record(node.source, null);
    },
    TSImportType(node: NodeOf<"TSImportType">): void {
      record(node.source, null);
    },
    CallExpression(node: NodeOf<"CallExpression">): void {
      // `vi.mock("./foo")` ties the test to `./foo` as an import would. `vi.mock(import("./foo"))`
      // is recorded as its dynamic import, so record() skips the import() here.
      const [module] = node.arguments;
      if (module !== undefined && mocksModule(node)) {
        record(module, null);
      }
    },
  };
};
