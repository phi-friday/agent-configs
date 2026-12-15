/**
 * MNT304 duplicate-shape facts: each compared declaration's shape, written so that equal
 * values compare equal, and the sub-expressions inside it. Which shapes repeat across modules
 * is the orchestrator's to know.
 */
/* oxlint-disable import/no-relative-parent-imports -- the record contract both sides share */
import {
  FIXED_END,
  FIXED_START,
  KEY_REF,
  LITERAL_END,
  LITERAL_START,
  MIN_SHAPE_SIZE,
  PARAMETER_END,
  PARAMETER_START,
  type ShapeForm,
  type ValueRecord,
} from "../orchestrator/engines.ts";
/* oxlint-enable import/no-relative-parent-imports */
import type { FileState, Rule } from "./plugin.ts";
import {
  bodyExpression,
  declarationOf,
  EQUALITY,
  extentOf,
  type FunctionNode,
  importBinding,
  isFunction,
  isFunctionValue,
  isPlain,
  type Node,
  type NodeOf,
  propertyName,
  spanOf,
  statementSpan,
  staticString,
  TEXT_MATCHES,
  type Variable,
  type Visitor,
  withoutTypes,
} from "./tree.ts";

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
  /** The function the record is, whose parameters and fixed values are marked. */
  fn: FunctionNode | undefined;
  /** The name of each of `fn`'s parameters the shape marks, by its index (`ValueRecord`). */
  parameters: Record<string, string>;
  /** A node's source text. */
  source: (node: Node) => string;
}

/** One shape, written in source order (`ValueRecord`). */
type Shape = Pick<ValueRecord, "size" | "parts" | "refs" | "subtrees" | "body" | "fixed">;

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

/**
 * Whether an expression is a parameter of the function it is in, or a property of one.
 * @param node An expression.
 * @param writing How the shape is written.
 * @returns True for `state` or `state.kind` when `state` is a parameter.
 */
function readsParameter(node: Node, writing: Writing): boolean {
  let root = node;
  while (root.type === "MemberExpression" || root.type === "ChainExpression") {
    root = root.type === "MemberExpression" ? root.object : root.expression;
  }
  return (
    root.type === "Identifier" &&
    (writing.bindings.references.get(root.range[0])?.defs.some(def => def.type === "Parameter") ??
      false)
  );
}

/**
 * Whether an expression is the same at every call: a literal or a module-level name, or a
 * property or template of them (`Kind.Foo`, `${ROOT}/`).
 * @param node An expression.
 * @param writing How the shape is written.
 * @returns True for such an expression.
 */
function isFixed(node: Node, writing: Writing): boolean {
  switch (node.type) {
    case "Literal": {
      return true;
    }
    case "Identifier": {
      const variable = writing.bindings.references.get(node.range[0]);
      return variable === null || (variable !== undefined && !isLocal(variable));
    }
    case "MemberExpression": {
      return !node.computed && isFixed(node.object, writing);
    }
    case "TemplateLiteral": {
      return node.expressions.every(expression => isFixed(expression, writing));
    }
    default: {
      return false;
    }
  }
}

/**
 * Whether a test checks a parameter against a fixed value (`isFixed`): `state === "foo"`,
 * `name.endsWith(SUFFIX)`.
 * @param test A test or any other expression.
 * @param writing How the shape is written.
 * @returns True for such a check.
 */
function isCase(test: Node, writing: Writing): boolean {
  if (test.type === "CallExpression") {
    const { callee } = test;
    return (
      callee.type === "MemberExpression" &&
      TEXT_MATCHES.has(propertyName(callee) ?? "") &&
      test.arguments.some(argument => isFixed(argument, writing)) &&
      readsParameter(callee.object, writing)
    );
  }
  return (
    test.type === "BinaryExpression" &&
    EQUALITY.has(test.operator) &&
    ((isFixed(test.left, writing) && readsParameter(test.right, writing)) ||
      (isFixed(test.right, writing) && readsParameter(test.left, writing)))
  );
}

/**
 * Whether a `case` tests a parameter: `switch (state) { case "foo": ... }`.
 * @param branch A switch case.
 * @param writing How the shape is written.
 * @returns True when it has a test and the switch reads a parameter.
 */
function switchesOnParameter(branch: NodeOf<"SwitchCase">, writing: Writing): boolean {
  return (
    branch.test !== null &&
    branch.parent.type === "SwitchStatement" &&
    readsParameter(branch.parent.discriminant, writing)
  );
}

/**
 * The operand a name or text belongs to: the property read or template it sits in
 * (`Kind.Foo`, `${ROOT}/`), else itself.
 * @param node A literal, template element or name.
 * @returns The outermost such property read or template.
 */
function operandOf(node: Node): Node {
  let operand = node;
  while (
    operand.parent?.type === "TemplateLiteral" ||
    (operand.parent?.type === "MemberExpression" &&
      operand.parent.object === operand &&
      !operand.parent.computed)
  ) {
    operand = operand.parent;
  }
  return operand;
}

/**
 * Whether a `return` is the result of a tested case: in an `if` on a case or a `case` of a
 * switch on a parameter.
 * @param statement A return statement.
 * @param writing How the shape is written.
 * @returns True for such a return.
 */
function returnsCase(statement: NodeOf<"ReturnStatement">, writing: Writing): boolean {
  const branch =
    statement.parent?.type === "BlockStatement" ? statement.parent.parent : statement.parent;
  return (
    (branch?.type === "IfStatement" && isCase(branch.test, writing)) ||
    (branch?.type === "SwitchCase" && switchesOnParameter(branch, writing))
  );
}

/**
 * Whether a literal, template text or module-level name is structure rather than a value, as
 * an identifier key is: a key (`{ "foo-id": id }`, `row["foo"]`), a case a parameter is
 * tested for (`state === "foo"`, `name.endsWith(SUFFIX)`, `case Kind.Foo:`), or what such a
 * case returns. Two functions with other cases or other results are two tables; a result
 * checked against a literal is still a value.
 * @param node A literal, template element or name.
 * @param writing How the shape is written.
 * @returns True for a key, a tested case or its result.
 */
function isKey(node: Node, writing: Writing): boolean {
  const operand = operandOf(node);
  const { parent } = operand;
  if (parent === null || !isFixed(operand, writing)) {
    return false;
  }
  switch (parent.type) {
    case "MemberExpression": {
      return parent.property === operand;
    }
    case "BinaryExpression":
    case "CallExpression": {
      return isCase(parent, writing);
    }
    case "ConditionalExpression": {
      return parent.test !== operand && isCase(parent.test, writing);
    }
    case "ReturnStatement": {
      return returnsCase(parent, writing);
    }
    case "SwitchCase": {
      return parent.test === operand && switchesOnParameter(parent, writing);
    }
    default: {
      return "key" in parent && parent.key === operand;
    }
  }
}

/** Expressions that call something: a JSX element calls its component. */
const CALLS: ReadonlySet<string> = new Set([
  "CallExpression",
  "JSXElement",
  "JSXFragment",
  "NewExpression",
]);

/**
 * Whether a function's whole body is one call made of plain parts (`isPlain`):
 * `click(screen.getByRole("button", { name: "Open" }))`, `<Layout title="Foo" />`.
 * @param fn A function.
 * @returns True for such a body.
 */
function forwards(fn: FunctionNode): boolean {
  const value = bodyExpression(fn)?.value;
  return value !== undefined && CALLS.has(value.type) && isPlain(value);
}

/**
 * Whether a function takes no parameters and returns one plain expression (`isPlain`): data
 * written as a function, `() => ({ name: "foo", scopes: ["read"] })`.
 * @param fn A function.
 * @returns True for such a function.
 */
function returnsData(fn: FunctionNode): boolean {
  const body = bodyExpression(fn);
  return fn.params.length === 0 && body !== undefined && body.returns && isPlain(body.value);
}

function emptyShape(): Shape {
  return { size: 0, parts: [""], refs: [], subtrees: [], body: null, fixed: [] };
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
    const index = variable.scope.variables
      .filter(other => other.defs.some(def => def.type === "Parameter"))
      .indexOf(variable);
    const name = `param:${depth}:${index}`;
    if (variable.scope.block !== writing.fn) {
      return name;
    }
    writing.parameters[index] = variable.name;
    return `${PARAMETER_START}${name}${PARAMETER_END}`;
  }
  const index = writing.locals.get(variable) ?? writing.locals.size;
  writing.locals.set(variable, index);
  return `$${index}`;
}

/**
 * Whether a node is what a call calls: `parse` in `parse(x)`, `Kind.parse` in `Kind.parse(x)`.
 * @param node An expression.
 * @returns True for a callee or a template tag.
 */
function isCallee(node: Node): boolean {
  const { parent } = node;
  return (
    ((parent?.type === "CallExpression" || parent?.type === "NewExpression") &&
      parent.callee === node) ||
    (parent?.type === "TaggedTemplateExpression" && parent.tag === node)
  );
}

/**
 * Whether a node is a fixed value of the compared function, which is marked (`FIXED_START`): a
 * module-level or global name, or a property or template of them, read whole; not a callee or a
 * key. `Kind` in `Kind.Foo` is part of a larger value; `Kind.Foo` in `Kind.Foo.trim()` is read
 * whole.
 * @param node A node of the compared function.
 * @param writing How the shape is written.
 * @returns True for such a value; false for a literal, which has its own marks.
 */
function marksFixed(node: Node, writing: Writing): boolean {
  const { parent } = node;
  if (
    parent === null ||
    node.type === "Literal" ||
    !isFixed(node, writing) ||
    isCallee(node) ||
    isKey(node, writing)
  ) {
    return false;
  }
  const extended =
    (parent.type === "MemberExpression" &&
      parent.object === node &&
      !parent.computed &&
      !isCallee(parent)) ||
    (parent.type === "TemplateLiteral" && isFixed(parent, writing));
  return !extended;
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

  /**
   * Writes a leaf: a literal between the literal marks unless it is structure (`isKey`), a
   * name that is structure as a key ref.
   * @param item The leaf node.
   * @param leaf Its text, or the ref it is.
   */
  private writeLeaf(item: Node, leaf: string | [string, string]): void {
    if (typeof leaf === "string") {
      this.text(
        item.type === "Literal" && !isKey(item, this.writing)
          ? `${LITERAL_START}${leaf}${LITERAL_END}`
          : leaf
      );
    } else {
      this.ref(
        !this.writing.types && isKey(item, this.writing) ? [leaf[0], KEY_REF + leaf[1]] : leaf
      );
    }
  }

  private writeFunction(item: FunctionNode): void {
    this.text(`(Function async=${String(item.async)} generator=${String(item.generator)} params=`);
    this.write(item.params);
    this.text(" body=");
    const from = this.position();
    if (item.body?.type === "BlockStatement") {
      this.write(item.body);
    } else {
      this.text("(BlockStatement body=[(ReturnStatement argument=");
      this.write(item.body);
      this.text("),])");
    }
    if (item === this.writing.fn) {
      this.shape.body = { from, to: this.position() };
    }
    this.text(")");
  }

  /**
   * Writes template text as a value, as a string literal is; empty text is no value.
   * @param item A template element.
   */
  private writeTemplateText(item: NodeOf<"TemplateElement">): void {
    const text = item.value.cooked ?? item.value.raw;
    if (text === "") {
      this.text("(TemplateElement)");
      return;
    }
    this.shape.size += 1;
    const quoted = JSON.stringify(text);
    this.text(isKey(item, this.writing) ? quoted : `${LITERAL_START}${quoted}${LITERAL_END}`);
  }

  private writeNode(item: Node): void {
    this.shape.size += item.type === "Literal" ? 2 : 1;
    const leaf = leafOf(item, this.writing);
    if (leaf !== undefined) {
      this.writeLeaf(item, leaf);
    } else if (!this.writing.types && isFunction(item)) {
      this.writeFunction(item);
    } else if (item.type === "TemplateElement" && !this.writing.types) {
      this.writeTemplateText(item);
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

  /**
   * Writes a node, between the fixed-value marks when it is one (`marksFixed`).
   * @param item The node.
   */
  private writeMarked(item: Node): void {
    const fixed = this.writing.fn !== undefined && marksFixed(item, this.writing);
    if (fixed) {
      this.text(FIXED_START);
      this.shape.fixed.push(this.writing.source(item));
    }
    this.writeNode(item);
    if (fixed) {
      this.text(FIXED_END);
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
    const value = withoutTypes(item);
    if (!this.writing.types && value !== item) {
      if (item === this.root) {
        this.root = value;
      }
      this.write(value);
      return;
    }
    const from = this.position();
    const before = this.shape.size;
    this.writeMarked(item);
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
  const declaration = declarationOf(statement);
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
  // noqa: MNT104, MNT105 -- one rule's visitor (MNT304); plugin.ts lists each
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
          const value = withoutTypes(root);
          const fn = form === "function" && isFunction(value) ? value : undefined;
          const writing: Writing = {
            bindings,
            types: form === "type",
            locals: new Map(),
            fn,
            parameters: {},
            source: item => state.context.sourceCode.getText(item),
          };
          state.records.push({
            kind: "value",
            file: state.path,
            line,
            span: statementSpan(statement),
            extent: extentOf(statement),
            name,
            form,
            ...new ShapeWriter(writing).build(root, true),
            parameters: writing.parameters,
            guard: fn?.returnType?.typeAnnotation.type === "TSTypePredicate",
            table: fn !== undefined && returnsData(fn),
            forwards: fn !== undefined && forwards(fn),
          });
        }
      }
    },
  };
};
