// oxlint-disable-next-line import/no-relative-parent-imports -- the record contract both sides share
import { IMPORT_CODES } from "../orchestrator/engines.ts";
import type { Rule } from "./plugin.ts";
import { type Node, type NodeOf, spanOf, staticString, type Visitor } from "./tree.ts";

/**
 * Import facts (`IMPORT_CODES`): every static specifier of an import, re-export, dynamic
 * import or `import()` type, type-only ones included. Resolution needs `await`, which a rule
 * handler cannot do, so the orchestrator resolves them.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const importSpecifiers: Rule = (state): Visitor => {
  // noqa: MNT104 -- one rule's visitor (IMPORT_CODES); plugin.ts lists each
  if (!IMPORT_CODES.some(code => state.enabled.has(code))) {
    return {};
  }
  const record = (node: Node | null): void => {
    const module = staticString(node);
    if (node !== null && module !== undefined) {
      state.records.push({
        kind: "specifier",
        file: state.path,
        line: node.loc.start.line,
        span: spanOf(node),
        module,
      });
    }
  };
  return {
    ImportDeclaration(node: NodeOf<"ImportDeclaration">): void {
      record(node.source);
    },
    ExportNamedDeclaration(node: NodeOf<"ExportNamedDeclaration">): void {
      record(node.source);
    },
    ExportAllDeclaration(node: NodeOf<"ExportAllDeclaration">): void {
      record(node.source);
    },
    ImportExpression(node: NodeOf<"ImportExpression">): void {
      record(node.source);
    },
    TSImportType(node: NodeOf<"TSImportType">): void {
      record(node.source);
    },
  };
};
