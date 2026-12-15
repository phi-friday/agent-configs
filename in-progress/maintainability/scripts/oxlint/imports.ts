import type { Rule } from "./plugin.ts";
import { type Node, type NodeOf, spanOf, staticString, type Visitor } from "./tree.ts";

/**
 * MNT201 and MNT105 facts: every static specifier of an import, re-export, dynamic
 * import or `import()` type, type-only ones included. Resolution needs `await`, which a rule
 * handler cannot do, so the orchestrator resolves them (decision 14 "TS import 해석").
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const importSpecifiers: Rule = (state): Visitor => {
  // noqa: MNT104 -- one rule's visitor (MNT201, MNT105); plugin.ts lists each
  if (!state.enabled.has("MNT201") && !state.enabled.has("MNT105")) {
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
