/**
 * MNT301, MNT104/MNT105 and MNT702 facts: the names each module declares at module level, and
 * the names it exports.
 */
import type { FileState, Rule } from "./plugin.ts";
import {
  declarationOf,
  extentOf,
  isFunctionValue,
  listedName,
  type Node,
  type NodeOf,
  statementSpan,
  type Visitor,
} from "./tree.ts";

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
 * The names a module-level statement declares, and whether each is a definition.
 * @param statement A program statement, export wrappers included.
 * @returns The declared identifiers.
 */
function declared(statement: Node): { identifier: Node & { name: string }; definition: boolean }[] {
  const declaration = declarationOf(statement);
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

/** An entry script's entry function: every script may name its own. */
const ENTRY_FUNCTION = "main";

/**
 * Whether a file runs as a program: a `#!` line, or a top-level `if (import.meta.main)`.
 * @param state The file being walked.
 * @param program The file's program node.
 * @returns True for an entry script.
 */
function isEntryScript(state: FileState, program: NodeOf<"Program">): boolean {
  return (
    state.context.sourceCode.text.startsWith("#!") ||
    program.body.some(
      statement =>
        statement.type === "IfStatement" &&
        statement.test.type === "MemberExpression" &&
        statement.test.object.type === "MetaProperty" &&
        statement.test.property.type === "Identifier" &&
        statement.test.property.name === "main"
    )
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
      const entry = isEntryScript(state, node);
      for (const statement of node.body) {
        for (const { identifier, definition } of declared(statement)) {
          if (entry && identifier.name === ENTRY_FUNCTION) {
            continue;
          }
          state.records.push({
            kind: "declaration",
            file: state.path,
            line: identifier.loc.start.line,
            span: statementSpan(statement),
            extent: extentOf(statement),
            name: identifier.name,
            definition,
          });
        }
      }
    },
  };
};

/**
 * The names a module-level statement exports, each with the node that names it.
 * @param statement A program statement.
 * @returns The names, `default` for a default export; none for `export *`.
 */
function exportEntries(statement: Node): { name: string; at: Node }[] {
  switch (statement.type) {
    case "ExportDefaultDeclaration":
    case "TSExportAssignment": {
      return [{ name: "default", at: statement }];
    }
    case "ExportNamedDeclaration": {
      return [
        ...declared(statement).map(({ identifier }) => ({ name: identifier.name, at: identifier })),
        ...statement.specifiers.map(({ exported: name }) => ({ name: listedName(name), at: name })),
      ];
    }
    default: {
      return [];
    }
  }
}

/**
 * The names a module-level statement exports.
 * @param statement A program statement.
 * @returns The exported names; undefined for `export *`, whose names this file cannot see.
 */
function exported(statement: Node): string[] | undefined {
  return statement.type === "ExportAllDeclaration"
    ? undefined
    : exportEntries(statement).map(({ name }) => name);
}

/**
 * MNT702 facts: each name a module exports, where its `export` is: the declaration's name, the
 * specifier in an export list (a re-export too), or the `export default` statement. Entry
 * scripts are left out, since tests import them to run them.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const exportedNames: Rule = (state: FileState): Visitor => {
  if (!state.enabled.has("MNT702")) {
    return {};
  }
  return {
    Program(node: NodeOf<"Program">): void {
      if (isEntryScript(state, node)) {
        return;
      }
      for (const statement of node.body) {
        const span = statementSpan(statement);
        for (const { name, at } of exportEntries(statement)) {
          state.records.push({
            kind: "export",
            file: state.path,
            line: at.loc.start.line,
            span,
            name,
          });
        }
      }
    },
  };
};

/**
 * MNT104 and MNT105 facts: the distinct names a module exports. The record points at the
 * first statement exporting one, where its noqa goes, or at the first statement when there
 * is none. Whether the module is new is the orchestrator's to know (`--base`). Entry scripts
 * (a `#!` line or a top-level `if (import.meta.main)`), tool configs that only export
 * default, and modules with an `export *`, whose names this file cannot see, are left out.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const publicNames: Rule = (state: FileState): Visitor => {
  if (!state.enabled.has("MNT104") && !state.enabled.has("MNT105")) {
    return {};
  }
  return {
    Program(node: NodeOf<"Program">): void {
      if (isEntryScript(state, node)) {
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
