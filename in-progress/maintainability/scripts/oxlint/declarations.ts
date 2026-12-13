// oxlint-disable-next-line import/no-relative-parent-imports -- the record contract both sides share
import { MIN_SHAPE_SIZE, type ShapeForm, type Subtree } from "../orchestrator/engines.ts";
import type { FileState, Rule } from "./plugin.ts";
import {
  extentOf,
  importBinding,
  isFunction,
  type Node,
  type NodeOf,
  spanOf,
  statementSpan,
  staticString,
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
  // `{ name }` is `{ name: name }`.
  "shorthand",
  "start",
  "type",
  "typeAnnotation",
  "typeArguments",
  "typeParameters",
]);
/** Keys a type's shape leaves out: positions only, since its annotations are what it states. */
const NOT_TYPE_SHAPE: ReadonlySet<string> = new Set([
  "end",
  "loc",
  "parent",
  "range",
  "raw",
  "start",
  "type",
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
/** One function, whether it is declared, an expression or an arrow. */
const FUNCTIONS: ReadonlySet<string> = new Set([
  "ArrowFunctionExpression",
  "FunctionDeclaration",
  "FunctionExpression",
]);
/** Type operators whose members may come in any order. */
const UNORDERED_TYPES: ReadonlySet<string> = new Set(["TSIntersectionType", "TSUnionType"]);

/** CommonJS globals whose value is the module's own path. */
const MODULE_IDENTITY: ReadonlySet<string> = new Set(["__dirname", "__filename"]);

/** Where the identifiers of one file point, by start offset. */
interface Bindings {
  /** Each reference: the variable it reads, or null for a global. */
  references: ReadonlyMap<number, Variable | null>;
  /** Each identifier that declares a variable of a function, block or class scope. */
  locals: ReadonlyMap<number, Variable>;
}

/** How one record's shape is written. */
interface Writing {
  bindings: Bindings;
  /** A type: its annotations are what it states, and its names read the type namespace. */
  types: boolean;
  /** Each local the record names, in the order it first names them. */
  locals: Map<Variable, number>;
}

/** One shape, written in source order (`ValueRecord`). */
interface Shape {
  size: number;
  parts: string[];
  refs: [string, string][];
  subtrees: Subtree[];
}

/** One module-level declaration MNT304 compares. */
interface Compared {
  name: string;
  line: number;
  /** The node whose shape is written. */
  root: Node;
  form: ShapeForm;
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value;
}

/**
 * Whether a variable belongs to a function, block or class: its name in a shape is a
 * placeholder, so `name => name.trim()` and `value => value.trim()` read the same.
 * @param variable What an identifier declares or reads.
 * @returns True for a parameter or a local.
 */
function isLocal(variable: Variable): boolean {
  return (
    variable.defs.length > 0 && variable.scope.type !== "module" && variable.scope.type !== "global"
  );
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
 * Object properties or type members in key order when every key is a plain name or literal;
 * the order of such keys does not change what a schema, a lookup table or a type means.
 * @param properties The properties or members.
 * @returns The properties, sorted when they can be.
 */
function sortedProperties(properties: readonly Node[]): readonly Node[] {
  const keys = properties.map(property =>
    (property.type === "Property" || property.type === "TSPropertySignature") && !property.computed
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

function emptyShape(): Shape {
  return { size: 0, parts: [""], refs: [], subtrees: [] };
}

/**
 * Appends one shape to another, moving its sub-expressions with it.
 * @param shape The shape written so far.
 * @param more The shape to add at its end.
 */
function append(shape: Shape, more: Shape): void {
  const part = shape.parts.length - 1;
  const offset = shape.parts[part]?.length ?? 0;
  const moved = ([at, column]: [number, number]): [number, number] =>
    at === 0 ? [part, offset + column] : [part + at, column];
  shape.subtrees.push(
    ...more.subtrees.map(subtree => ({
      ...subtree,
      from: moved(subtree.from),
      to: moved(subtree.to),
    }))
  );
  shape.parts[part] = `${shape.parts[part] ?? ""}${more.parts[0] ?? ""}`;
  shape.parts.push(...more.parts.slice(1));
  shape.refs.push(...more.refs);
  shape.size += more.size;
}

function localName(variable: Variable, item: Node, writing: Writing): string {
  // Number each callback's parameters independently. A captured parameter must
  // still differ from the callback's own parameter at the same position.
  if (variable.defs.some(def => def.type === "Parameter")) {
    let depth = 0;
    for (
      let node = item.parent;
      node !== null && node !== variable.scope.block;
      node = node.parent
    ) {
      if (isFunction(node)) {
        depth += 1;
      }
    }
    const parameters = variable.scope.variables.filter(other =>
      other.defs.some(def => def.type === "Parameter")
    );
    return `param:${depth}:${parameters.indexOf(variable)}`;
  }
  const index = writing.locals.get(variable) ?? writing.locals.size;
  writing.locals.set(variable, index);
  return `$${index}`;
}

function leafOf(item: Node, writing: Writing): string | [string, string] | undefined {
  const typed = (pair: [string, string]): [string, string] =>
    writing.types && item.parent?.type !== "TSTypeQuery" ? [pair[0], `type:${pair[1]}`] : pair;
  switch (item.type) {
    case "Identifier": {
      const start = item.range[0];
      const resolved = writing.bindings.references.get(start);
      if (resolved === null) {
        // A global: marked, so it never equals a property key of the same spelling.
        return MODULE_IDENTITY.has(item.name) ? ["", item.name] : `ref:${item.name}`;
      }
      const variable = resolved ?? writing.bindings.locals.get(start);
      if (variable === undefined) {
        return item.name;
      }
      if (isLocal(variable)) {
        return localName(variable, item, writing);
      }
      const pair = refOf(variable);
      return pair === undefined ? `ref:${item.name}` : typed(pair);
    }
    case "Literal": {
      return literalText(item);
    }
    case "MetaProperty": {
      // `import.meta` is this file's own: one expression over it differs per file.
      return ["", `${item.meta.name}.${item.property.name}`];
    }
    case "MemberExpression":
    case "TSQualifiedName": {
      const [object, property, computed] =
        item.type === "MemberExpression"
          ? [item.object, item.property, item.computed]
          : [item.left, item.right, false];
      const resolved =
        !computed && object.type === "Identifier"
          ? writing.bindings.references.get(object.range[0])
          : undefined;
      const pair = resolved === null || resolved === undefined ? undefined : refOf(resolved);
      // `ns.Name` through `import * as ns`: the imported module's own name.
      return pair?.[1] === "*" && property.type === "Identifier"
        ? typed([pair[0], property.name])
        : undefined;
    }
    default: {
      return undefined;
    }
  }
}

/**
 * @param node A tested value or the final fallback.
 * @returns The input name or plain property read, never a call.
 */
function inputPath(node: Node): string | undefined {
  if (node.type === "Identifier") {
    return node.name;
  }
  if (
    node.type === "MemberExpression" &&
    !node.computed &&
    !node.optional &&
    node.object.type === "Identifier" &&
    node.property.type === "Identifier"
  ) {
    return `${node.object.name}.${node.property.name}`;
  }
  return undefined;
}

interface ConversionCase {
  input: string;
  from: string;
  to: string;
}

function conversionCase(test: Node, output: Node | null | undefined): ConversionCase | undefined {
  if (test.type !== "BinaryExpression" || test.operator !== "===") {
    return undefined;
  }
  const input = inputPath(test.left);
  const from = staticString(test.right);
  const to = staticString(output);
  return input === undefined || from === undefined || to === undefined
    ? undefined
    : { input, from, to };
}

function returnedString(branch: NodeOf<"IfStatement">): ConversionCase | undefined {
  const body = branch.consequent;
  const returned = body.type === "BlockStatement" && body.body.length === 1 ? body.body[0] : body;
  return returned?.type === "ReturnStatement"
    ? conversionCase(branch.test, returned.argument)
    : undefined;
}

/**
 * The tail of a function can express one string mapping with early returns, a
 * conditional expression or both. Match the mapping, not the validation before it.
 * @param block A function body.
 * @returns The first branch and the ordered mapping, if other inputs pass through.
 */
function stringConversion(
  block: NodeOf<"BlockStatement">
): { first: Node; key: string } | undefined {
  const last = block.body.at(-1);
  if (last?.type !== "ReturnStatement" || !last.argument) {
    return undefined;
  }
  const branches: (ConversionCase & { at: Node })[] = [];
  let fallback: Node = last.argument;
  while (fallback.type === "ConditionalExpression") {
    const pair = conversionCase(fallback.test, fallback.consequent);
    if (!pair) {
      return undefined;
    }
    branches.push({ ...pair, at: fallback });
    fallback = fallback.alternate;
  }
  const input = inputPath(fallback);
  if (input === undefined) {
    return undefined;
  }
  for (let i = block.body.length - 2; i >= 0; i -= 1) {
    const branch = block.body[i];
    if (branch?.type !== "IfStatement" || branch.alternate) {
      break;
    }
    const pair = returnedString(branch);
    if (!pair || pair.input !== input) {
      break;
    }
    branches.unshift({ ...pair, at: branch });
  }
  const first = branches[0];
  if (!first || branches.length < 2 || branches.some(branch => branch.input !== input)) {
    return undefined;
  }
  const pairs = new Map(branches.map(({ from, to }) => [from, to]));
  return pairs.size === branches.length
    ? { first: first.at, key: JSON.stringify([...pairs]) }
    : undefined;
}

/**
 * Writes a shape: node types, operators and literal values, with each module-level name it
 * refers to left as a ref for the orchestrator to inline and each local as a numbered
 * placeholder. A value leaves type-only syntax out; numbers are written by value
 * (`2_147_483_647` is `2147483647`); object properties and type members with plain keys are
 * written in key order, union and intersection members in a fixed order; a function is one
 * function whether declared, an expression or an arrow, and an arrow's expression body is the
 * block that returns it. Sub-expressions from `MIN_SHAPE_SIZE` up are recorded with the
 * statement each sits in.
 */
class ShapeWriter {
  private readonly shape = emptyShape();
  private readonly writing: Writing;
  private root: Node | undefined;

  public constructor(writing: Writing) {
    this.writing = writing;
  }

  public build(start: Node, whole: boolean): Shape {
    this.root = whole ? start : undefined;
    this.write(start);
    return this.shape;
  }

  private text(more: string): void {
    this.shape.parts[this.shape.parts.length - 1] += more;
  }

  private ref(pair: [string, string]): void {
    this.shape.refs.push(pair);
    this.shape.parts.push("");
  }

  private position(): [number, number] {
    return [this.shape.parts.length - 1, this.shape.parts.at(-1)?.length ?? 0];
  }

  private writeFields(item: object): void {
    const plainKey = isNode(item) && item.type === "Property" && !item.computed;
    for (const [key, field] of Object.entries(item)) {
      if ((this.writing.types ? NOT_TYPE_SHAPE : NOT_SHAPE).has(key)) {
        continue;
      }
      this.text(` ${key}=`);
      if (plainKey && key === "key" && isNode(field) && field.type === "Identifier") {
        // A key, even in `{ name }`, whose key node is also the reference it copies.
        this.shape.size += 1;
        this.text(field.name);
      } else {
        this.write(field);
      }
    }
  }

  private writeNode(item: Node): void {
    this.shape.size += item.type === "Literal" ? 2 : 1;
    const leaf = leafOf(item, this.writing);
    if (typeof leaf === "string") {
      this.text(leaf);
    } else if (leaf !== undefined) {
      this.ref(leaf);
    } else if (!this.writing.types && FUNCTIONS.has(item.type) && isFunction(item)) {
      this.text(
        `(Function async=${String(item.async)} generator=${String(item.generator)} params=`
      );
      this.write(item.params);
      this.text(" body=");
      if (item.body?.type === "BlockStatement") {
        this.write(item.body);
      } else {
        this.text("(BlockStatement body=[(ReturnStatement argument=");
        this.write(item.body);
        this.text("),])");
      }
      this.text(")");
    } else if (item.type === "TSTypeAliasDeclaration") {
      this.text("parameters=");
      this.write(item.typeParameters);
      this.write(item.typeAnnotation);
    } else if (item.type === "TSInterfaceDeclaration") {
      if (item.typeParameters) {
        this.text("parameters=");
        this.write(item.typeParameters);
      }
      // An interface without bases states what a type literal states.
      this.text(item.extends.length === 0 ? "(TSTypeLiteral" : "(TSInterfaceDeclaration extends=");
      if (item.extends.length > 0) {
        this.write(item.extends);
      }
      this.text(" members=");
      this.write(sortedProperties(item.body.body));
      this.text(")");
    } else if (UNORDERED_TYPES.has(item.type) && "types" in item) {
      const members = item.types
        .map(type => new ShapeWriter(this.writing).build(type, false))
        .toSorted((first, second) => {
          const [one, other] = [first, second].map(each => JSON.stringify([each.parts, each.refs]));
          return (one ?? "") < (other ?? "") ? -1 : (one ?? "") > (other ?? "") ? 1 : 0;
        });
      this.text(`(${item.type} types=[`);
      for (const member of members) {
        append(this.shape, member);
        this.text(",");
      }
      this.text("])");
    } else {
      this.text(`(${item.type}`);
      this.writeFields(
        item.type === "ObjectExpression"
          ? { properties: sortedProperties(item.properties) }
          : item.type === "TSTypeLiteral"
            ? { members: sortedProperties(item.members) }
            : item
      );
      this.text(")");
    }
  }

  private write(item: unknown): void {
    if (Array.isArray(item)) {
      this.text("[");
      for (const each of item) {
        this.write(each);
        this.text(",");
      }
      this.text("]");
      return;
    }
    if (typeof item !== "object" || item === null) {
      this.text(JSON.stringify(item) ?? "undefined");
      return;
    }
    if (!isNode(item)) {
      this.writeFields(item);
      return;
    }
    if (
      !this.writing.types &&
      TYPE_ONLY.has(item.type) &&
      "expression" in item &&
      isNode(item.expression)
    ) {
      if (item === this.root) {
        this.root = item.expression;
      }
      this.write(item.expression);
      return;
    }
    const from = this.position();
    const before = this.shape.size;
    this.writeNode(item);
    if (item !== this.root && this.shape.size - before >= MIN_SHAPE_SIZE) {
      const conversion =
        item.type === "BlockStatement" && isFunction(item.parent)
          ? stringConversion(item)
          : undefined;
      const start = conversion?.first ?? item;
      this.shape.subtrees.push({
        from,
        to: this.position(),
        line: start.loc.start.line,
        span: spanOf(start),
        extent: conversion ? [start.loc.start.line, item.loc.end.line] : extentOf(item),
        ...(conversion && { conversion: conversion.key }),
      });
    }
  }
}

/**
 * The declarations of a module-level statement MNT304 compares: `const` values that are not
 * classes, functions (declared or bound to a `const`), type aliases and interfaces.
 * @param statement A program statement, export wrappers included.
 * @returns The compared declarations.
 */
function compared(statement: Node): Compared[] {
  const declaration =
    statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
      ? statement.declaration
      : statement;
  switch (declaration?.type) {
    case "VariableDeclaration": {
      return declaration.kind === "const"
        ? declaration.declarations.flatMap(({ id, init }): Compared[] =>
            id.type === "Identifier" && init !== null && init.type !== "ClassExpression"
              ? [
                  {
                    name: id.name,
                    line: id.loc.start.line,
                    root: init,
                    form: isFunctionValue(init) ? "function" : "value",
                  },
                ]
              : []
          )
        : [];
    }
    case "FunctionDeclaration": {
      return declaration.id === null
        ? []
        : [
            {
              name: declaration.id.name,
              line: declaration.id.loc.start.line,
              root: declaration,
              form: "function",
            },
          ];
    }
    case "TSTypeAliasDeclaration": {
      return [
        {
          name: declaration.id.name,
          line: declaration.id.loc.start.line,
          root: declaration.typeParameters ? declaration : declaration.typeAnnotation,
          form: "type",
        },
      ];
    }
    case "TSInterfaceDeclaration": {
      return [
        {
          name: declaration.id.name,
          line: declaration.id.loc.start.line,
          root: declaration,
          form: "type",
        },
      ];
    }
    default: {
      return [];
    }
  }
}

/**
 * MNT304 facts: the shape of each module-level `const` value, function, type alias and
 * interface, with the sub-expressions it holds. The orchestrator inlines the declarations each
 * shape refers to and compares the results.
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
      const locals = new Map<number, Variable>();
      for (const scope of state.context.sourceCode.scopeManager.scopes) {
        for (const { identifier, resolved } of scope.references) {
          references.set(identifier.range[0], resolved);
        }
        if (scope.type !== "module" && scope.type !== "global") {
          for (const variable of scope.variables) {
            for (const identifier of variable.identifiers) {
              locals.set(identifier.range[0], variable);
            }
          }
        }
      }
      const bindings: Bindings = { references, locals };
      for (const statement of node.body) {
        for (const { name, line, root, form } of compared(statement)) {
          state.records.push({
            kind: "value",
            file: state.path,
            line,
            span: statementSpan(statement),
            extent: [statement.loc.start.line, statement.loc.end.line],
            name,
            form,
            ...new ShapeWriter({ bindings, types: form === "type", locals: new Map() }).build(
              root,
              true
            ),
          });
        }
      }
    },
  };
};
