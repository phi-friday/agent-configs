import type { FileState, Rule } from "./plugin.ts";
import {
  importBinding,
  type Node,
  type NodeOf,
  statementSpan,
  type Variable,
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

/** Keys that say nothing about a value at run time. */
const NOT_SHAPE: ReadonlySet<string> = new Set([
  "decorators",
  "end",
  "loc",
  "parent",
  "range",
  "raw",
  "returnType",
  "start",
  "type",
  "typeAnnotation",
  "typeArguments",
  "typeParameters",
]);
/** Wrappers that only tell the type checker something: the value is what they wrap. */
const TYPE_ONLY: ReadonlySet<string> = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSInstantiationExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

/** CommonJS globals whose value is the module's own path. */
const MODULE_IDENTITY: ReadonlySet<string> = new Set(["__dirname", "__filename"]);

/** Where an identifier that is a reference points; undefined for a non-reference (a key). */
type Resolved = Variable | null | undefined;

/** One value's shape, written in source order (`ValueRecord`). */
interface Shape {
  size: number;
  parts: string[];
  refs: [string, string][];
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value;
}

/**
 * The module-level or imported name a variable is, as a `[module, name]` ref.
 * @param variable What a reference resolved to.
 * @returns The ref; undefined for a local, a parameter, or a global.
 */
function refOf(variable: Variable): [string, string] | undefined {
  if (variable.defs.length === 0) {
    return undefined;
  }
  const scope = variable.scope.type;
  return (
    importBinding(variable) ??
    (scope === "module" || scope === "global" ? ["", variable.name] : undefined)
  );
}

/**
 * An object literal's properties in key order when every key is a plain name or literal; the
 * order of such keys does not change what a schema or a lookup table means.
 * @param properties The object's properties.
 * @returns The properties, sorted when they can be.
 */
function sortedProperties(properties: readonly Node[]): readonly Node[] {
  const keys = properties.map(property =>
    property.type === "Property" && !property.computed
      ? property.key.type === "Identifier"
        ? property.key.name
        : property.key.type === "Literal"
          ? String(property.key.value)
          : undefined
      : undefined
  );
  if (keys.some(key => key === undefined)) {
    return properties;
  }
  return properties
    .map((property, index) => ({ property, key: keys[index] ?? "" }))
    .toSorted((first, second) => (first.key < second.key ? -1 : first.key > second.key ? 1 : 0))
    .map(({ property }) => property);
}

/**
 * A literal by value: `2_147_483_647` and `2147483647` read the same.
 * @param literal A literal node.
 * @returns Its value as text.
 */
function literalText(literal: NodeOf<"Literal">): string {
  if ("regex" in literal) {
    return `/${literal.regex.pattern}/${literal.regex.flags}`;
  }
  if ("bigint" in literal) {
    return `${literal.bigint}n`;
  }
  return JSON.stringify(literal.value);
}

/**
 * How a node that ends the walk is written.
 * @param item A node of a value.
 * @param resolve Where an identifier node points.
 * @returns Its text; the `[module, name]` ref of the module-level name it is; or undefined
 *   for a node whose fields are written.
 */
function leafOf(
  item: Node,
  resolve: (identifier: Node) => Resolved
): string | [string, string] | undefined {
  switch (item.type) {
    case "Identifier": {
      const resolved = resolve(item);
      if (resolved === null && MODULE_IDENTITY.has(item.name)) {
        return ["", item.name];
      }
      // A reference that is not a module-level name (a parameter, a global) is marked, so it
      // never equals a property key of the same spelling.
      return (
        (resolved === null || resolved === undefined ? undefined : refOf(resolved)) ??
        (resolved === undefined ? item.name : `ref:${item.name}`)
      );
    }
    case "Literal": {
      return literalText(item);
    }
    case "MetaProperty": {
      // `import.meta` is this file's own: one expression over it differs per file.
      return ["", `${item.meta.name}.${item.property.name}`];
    }
    case "MemberExpression": {
      const resolved =
        !item.computed && item.object.type === "Identifier" ? resolve(item.object) : undefined;
      const pair = resolved === null || resolved === undefined ? undefined : refOf(resolved);
      // `ns.Name` through `import * as ns`: the imported module's own name.
      return pair?.[1] === "*" && item.property.type === "Identifier"
        ? [pair[0], item.property.name]
        : undefined;
    }
    default: {
      return undefined;
    }
  }
}

/**
 * Writes a value's shape: node types, operators and literal values, with each module-level
 * name it refers to left as a ref for the orchestrator to inline. Type-only syntax is left
 * out, numbers are written by value (`2_147_483_647` is `2147483647`), and object properties
 * with plain keys are written in key order.
 * @param value A module-level constant's initializer.
 * @param resolve Where an identifier node points.
 * @returns The shape.
 */
function shapeOf(value: Node, resolve: (identifier: Node) => Resolved): Shape {
  const shape: Shape = { size: 0, parts: [""], refs: [] };
  const text = (more: string): void => {
    shape.parts[shape.parts.length - 1] += more;
  };
  const ref = (pair: [string, string]): void => {
    shape.refs.push(pair);
    shape.parts.push("");
  };
  const writeFields = (item: object): void => {
    for (const [key, field] of Object.entries(item)) {
      if (!NOT_SHAPE.has(key)) {
        text(` ${key}=`);
        write(field);
      }
    }
  };
  const write = (item: unknown): void => {
    if (Array.isArray(item)) {
      text("[");
      for (const each of item) {
        write(each);
        text(",");
      }
      text("]");
      return;
    }
    if (typeof item !== "object" || item === null) {
      text(JSON.stringify(item) ?? "undefined");
      return;
    }
    if (!isNode(item)) {
      writeFields(item);
      return;
    }
    if (TYPE_ONLY.has(item.type) && "expression" in item) {
      write(item.expression);
      return;
    }
    shape.size += 1;
    const leaf = leafOf(item, resolve);
    if (typeof leaf === "string") {
      text(leaf);
      return;
    }
    if (leaf !== undefined) {
      ref(leaf);
      return;
    }
    text(`(${item.type}`);
    writeFields(
      item.type === "ObjectExpression" ? { properties: sortedProperties(item.properties) } : item
    );
    text(")");
  };
  write(value);
  return shape;
}

/**
 * MNT304 facts: the shape of each module-level `const` whose value is not a function or class.
 * The orchestrator inlines the constants each shape refers to and compares the results.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const values: Rule = (state: FileState): Visitor => {
  if (!state.enabled.has("MNT304")) {
    return {};
  }
  return {
    Program(node: NodeOf<"Program">): void {
      const references = new Map<number, Variable | null>();
      for (const scope of state.context.sourceCode.scopeManager.scopes) {
        for (const { identifier, resolved } of scope.references) {
          references.set(identifier.range[0], resolved);
        }
      }
      const resolve = (identifier: Node): Resolved => references.get(identifier.range[0]);
      for (const statement of node.body) {
        const declaration =
          statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
        if (declaration?.type !== "VariableDeclaration" || declaration.kind !== "const") {
          continue;
        }
        for (const { id, init } of declaration.declarations) {
          if (
            id.type === "Identifier" &&
            init !== null &&
            !isFunctionValue(init) &&
            init.type !== "ClassExpression"
          ) {
            state.records.push({
              kind: "value",
              file: state.path,
              line: id.loc.start.line,
              span: statementSpan(statement),
              extent: [statement.loc.start.line, statement.loc.end.line],
              name: id.name,
              ...shapeOf(init, resolve),
            });
          }
        }
      }
    },
  };
};
