import type { FileState, Rule } from "./plugin.ts";
import { type Node, type NodeOf, statementSpan, type Visitor } from "./tree.ts";

/** A tool's config file (`vite.config.ts`, `eslint.config.mjs`): the tool reads its default export. */
const TOOL_CONFIG = /(?:^|\/)[^/]+\.config\.[cm]?[jt]s$/u;
const NAMED: ReadonlySet<string> = new Set([
  "ClassDeclaration",
  "FunctionDeclaration",
  "TSDeclareFunction",
  "TSEnumDeclaration",
  "TSInterfaceDeclaration",
  "TSTypeAliasDeclaration",
]);

/**
 * Whether a variable's initializer is a function, through parentheses and type assertions.
 * @param node The initializer.
 * @returns True for function expressions and arrows.
 */
function isFunctionValue(node: Node | null): boolean {
  switch (node?.type) {
    case "ArrowFunctionExpression":
    case "FunctionExpression": {
      return true;
    }
    case "ParenthesizedExpression":
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion": {
      return isFunctionValue(node.expression);
    }
    default: {
      return false;
    }
  }
}

/**
 * The names a module-level statement declares, and whether each is a definition.
 * @param statement A program statement, export wrappers included.
 * @returns The declared identifiers.
 */
function declared(statement: Node): { identifier: Node & { name: string }; definition: boolean }[] {
  const declaration =
    statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
      ? statement.declaration
      : statement;
  if (declaration === null) {
    return [];
  }
  if (NAMED.has(declaration.type) && "id" in declaration && declaration.id?.type === "Identifier") {
    return [{ identifier: declaration.id, definition: true }];
  }
  if (declaration.type !== "VariableDeclaration") {
    return [];
  }
  return declaration.declarations.flatMap(({ id, init }) =>
    id.type === "Identifier" ? [{ identifier: id, definition: isFunctionValue(init) }] : []
  );
}

/**
 * MNT301 facts: every module-level name, and whether it is a definition (function, class,
 * type, interface, enum or function value). The orchestrator decides which names need one
 * owning module; the others are recorded so a checked name elsewhere sees them.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const declarations: Rule = (state: FileState): Visitor => {
  if (!state.enabled.has("MNT301")) {
    return {};
  }
  return {
    Program(node: NodeOf<"Program">): void {
      for (const statement of node.body) {
        for (const { identifier, definition } of declared(statement)) {
          state.records.push({
            kind: "declaration",
            file: state.path,
            line: identifier.loc.start.line,
            span: statementSpan(statement),
            extent: [statement.loc.start.line, statement.loc.end.line],
            name: identifier.name,
            definition,
          });
        }
      }
    },
  };
};

/**
 * The names a module-level statement exports.
 * @param statement A program statement.
 * @returns The exported names; undefined for `export *`, whose names this file cannot see.
 */
function exported(statement: Node): string[] | undefined {
  switch (statement.type) {
    case "ExportAllDeclaration": {
      return undefined;
    }
    case "ExportDefaultDeclaration":
    case "TSExportAssignment": {
      return ["default"];
    }
    case "ExportNamedDeclaration": {
      return [
        ...declared(statement).map(({ identifier }) => identifier.name),
        ...statement.specifiers.map(({ exported: name }) =>
          name.type === "Identifier" ? name.name : name.value
        ),
      ];
    }
    default: {
      return [];
    }
  }
}

/**
 * MNT104 facts: a module that exports at most one distinct name. The
 * record points at the first statement exporting it, where its noqa goes (decision 36), or at
 * the first statement when there is none. Whether the module is new is the orchestrator's to
 * know (`--base`). Entry scripts (a `#!` line) and tool configs that only export default are
 * not modules other code imports, so they are left out.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const smallModule: Rule = (state: FileState): Visitor => {
  if (!state.enabled.has("MNT104")) {
    return {};
  }
  return {
    Program(node: NodeOf<"Program">): void {
      if (state.context.sourceCode.text.startsWith("#!")) {
        return;
      }
      const first = new Map<string, Node>();
      for (const statement of node.body) {
        const names = exported(statement);
        if (names === undefined) {
          return;
        }
        for (const name of names) {
          first.set(name, first.get(name) ?? statement);
        }
        if (first.size > 1) {
          return;
        }
      }
      if (TOOL_CONFIG.test(state.path) && first.size === 1 && first.has("default")) {
        return;
      }
      const anchor = [...first.values()][0] ?? node.body[0];
      state.records.push({
        kind: "module",
        file: state.path,
        line: anchor?.loc.start.line ?? 1,
        span: anchor === undefined ? [1, 1] : statementSpan(anchor),
        names: [...first.keys()],
      });
    },
  };
};
