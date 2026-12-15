/**
 * oxlint's own plugin API types and what the rules share: statement spans, function and import
 * tests, and name resolution through imports.
 *
 * The types come from the published `RuleTester.run(name, rule, tests)` signature of the
 * `oxlint` package, which declares but does not name them. The import is type-only and erased
 * at run time, so the skill still runs without node_modules. In the source repository,
 * `tests/oxlint.test.ts` (not published) keeps the typed version equal to the one the engine
 * runs (versions.ts).
 */
import type { RuleTester } from "oxlint/plugins-dev";

type PluginRule = Parameters<RuleTester["run"]>[1];
type Create = NonNullable<PluginRule["create"]>;

export type Context = Parameters<Create>[0];
export type Visitor = ReturnType<Create>;
type SourceCode = Context["sourceCode"];
export type Comment = ReturnType<SourceCode["getAllComments"]>[number];
type Scope = SourceCode["scopeManager"]["scopes"][number];
export type Variable = Scope["variables"][number];
/** Any ESTree node oxlint passes to a plugin. */
export type Node = Scope["block"];
/** The nodes whose `type` can be `T` (some node interfaces share one with a TS variant). */
export type NodeOf<T extends Node["type"]> = Node extends infer Each
  ? Each extends { type: infer Type }
    ? T extends Type
      ? Each
      : never
    : never
  : never;
export type FunctionNode = NodeOf<"FunctionDeclaration" | "ArrowFunctionExpression">;

/** Statements that are not `*Statement`/`*Declaration` nodes: class and interface members. */
const MEMBERS: ReadonlySet<string> = new Set([
  "AccessorProperty",
  "MethodDefinition",
  "PropertyDefinition",
  "StaticBlock",
  "TSAbstractAccessorProperty",
  "TSAbstractMethodDefinition",
  "TSAbstractPropertyDefinition",
  "TSExportAssignment",
  "TSIndexSignature",
  "TSMethodSignature",
  "TSPropertySignature",
]);

function isStatement(node: Node): boolean {
  return (
    MEMBERS.has(node.type) ||
    (/(?:Statement|Declaration)$/u.test(node.type) && node.type !== "BlockStatement")
  );
}

/**
 * Whether a node is a function, declared or as a value.
 * @param node Any node, or nothing.
 * @returns True for function declarations and expressions, arrows and overload signatures.
 */
export function isFunction(node: Node | null | undefined): node is FunctionNode {
  return (
    node?.type === "FunctionDeclaration" ||
    node?.type === "FunctionExpression" ||
    node?.type === "ArrowFunctionExpression"
  );
}

/** Operators that test two values for equality. */
export const EQUALITY: ReadonlySet<string> = new Set(["===", "!==", "==", "!="]);
/** Methods of a text that match it against their argument: `name.startsWith("x")`. */
export const TEXT_MATCHES: ReadonlySet<string> = new Set([
  "includes",
  "startsWith",
  "endsWith",
  "match",
]);

/** Wrappers that only tell the type checker something: the value is what they wrap. */
export const TYPE_ONLY: ReadonlySet<string> = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSInstantiationExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion",
]);

/**
 * An expression without the type-only wrappers around it (`TYPE_ONLY`).
 * @param node An expression.
 * @returns What the wrappers wrap; the node itself when it has none.
 */
export function withoutTypes(node: Node): Node {
  return TYPE_ONLY.has(node.type) && "expression" in node && typeof node.expression === "object"
    ? withoutTypes(node.expression)
    : node;
}

/**
 * JSX as `isPlain` reads it: an element is a call whose attributes and children are its
 * arguments.
 * @param node An expression.
 * @returns Whether it is plain; undefined when it is not JSX.
 */
function isPlainJsx(node: Node): boolean | undefined {
  switch (node.type) {
    case "JSXElement": {
      return (
        node.openingElement.attributes.every(attribute =>
          attribute.type === "JSXSpreadAttribute"
            ? isPlain(attribute.argument)
            : isPlain(attribute.value)
        ) && node.children.every(child => isPlain(child))
      );
    }
    case "JSXFragment": {
      return node.children.every(child => isPlain(child));
    }
    case "JSXExpressionContainer": {
      return node.expression.type === "JSXEmptyExpression" || isPlain(node.expression);
    }
    case "JSXSpreadChild": {
      return isPlain(node.expression);
    }
    case "JSXText": {
      return true;
    }
    default: {
      return undefined;
    }
  }
}

/**
 * Whether an expression is made only of names, literals and property reads, and calls,
 * templates, objects, arrays, spreads or choices (`a ? b : c`) of those. A JSX element is a
 * call (`isPlainJsx`).
 * @param written An expression, or null for an array hole.
 * @returns True when nothing in it is computed but its calls.
 */
export function isPlain(written: Node | null): boolean {
  if (written === null) {
    return true;
  }
  const node = withoutTypes(written);
  switch (node.type) {
    case "Identifier":
    case "Literal": {
      return true;
    }
    case "SpreadElement": {
      return isPlain(node.argument);
    }
    case "ChainExpression": {
      return isPlain(node.expression);
    }
    case "TemplateLiteral": {
      return node.expressions.every(expression => isPlain(expression));
    }
    case "MemberExpression": {
      return isPlain(node.object) && (!node.computed || isPlain(node.property));
    }
    case "CallExpression":
    case "NewExpression": {
      return isPlain(node.callee) && node.arguments.every(argument => isPlain(argument));
    }
    case "ArrayExpression": {
      return node.elements.every(element => isPlain(element));
    }
    case "ConditionalExpression": {
      return isPlain(node.test) && isPlain(node.consequent) && isPlain(node.alternate);
    }
    case "ObjectExpression": {
      return node.properties.every(property =>
        property.type === "SpreadElement"
          ? isPlain(property.argument)
          : property.kind === "init" &&
            !property.method &&
            (!property.computed || isPlain(property.key)) &&
            isPlain(property.value)
      );
    }
    default: {
      return isPlainJsx(node) ?? false;
    }
  }
}

/**
 * The one expression a function's whole body is, awaited or not: an arrow's expression, or a
 * block's only statement when it returns a value or is an expression.
 * @param fn A function.
 * @returns The expression, and whether the function returns it.
 */
export function bodyExpression(fn: FunctionNode): { value: Node; returns: boolean } | undefined {
  let value: Node | null | undefined = fn.body;
  let returns = true;
  if (value?.type === "BlockStatement") {
    const [only, ...rest] = value.body;
    returns = only?.type === "ReturnStatement";
    value =
      rest.length > 0
        ? undefined
        : only?.type === "ReturnStatement"
          ? only.argument
          : only?.type === "ExpressionStatement"
            ? only.expression
            : undefined;
  }
  if (value?.type === "AwaitExpression") {
    value = value.argument;
  }
  return value === null || value === undefined ? undefined : { value, returns };
}

/**
 * Whether an expression is a function, through parentheses and type assertions.
 * @param node An expression, or nothing.
 * @returns True for function expressions and arrows.
 */
export function isFunctionValue(node: Node | null | undefined): boolean {
  const value = node === null || node === undefined ? undefined : withoutTypes(node);
  return value?.type === "ArrowFunctionExpression" || value?.type === "FunctionExpression";
}

/**
 * What a module-level statement declares: the statement itself, or what its `export` wraps.
 * @param statement A program statement.
 * @returns The declaration; null for `export { a }` and re-exports.
 */
export function declarationOf(statement: Node): Node | null {
  return statement.type === "ExportNamedDeclaration" ||
    statement.type === "ExportDefaultDeclaration"
    ? statement.declaration
    : statement;
}

/**
 * A function's block body; arrows with an expression body have none.
 * @param node A node that may be a function.
 * @returns The body block, or undefined.
 */
function blockBody(node: Node | null | undefined): Node | undefined {
  const body = isFunction(node) ? node.body : undefined;
  return body?.type === "BlockStatement" ? body : undefined;
}

/**
 * The node whose first line ends a compound statement's header.
 * @param node A statement.
 * @returns The body, or undefined for a simple statement.
 */
function headerEnd(node: Node): Node | undefined {
  switch (node.type) {
    case "IfStatement": {
      return node.consequent;
    }
    case "TryStatement": {
      return node.block;
    }
    case "SwitchStatement": {
      return node.cases[0];
    }
    case "MethodDefinition":
    case "PropertyDefinition": {
      return blockBody(node.value);
    }
    case "VariableDeclaration": {
      return blockBody(node.declarations.at(-1)?.init);
    }
    case "ExportNamedDeclaration":
    case "ExportDefaultDeclaration": {
      // `export` starts the header; the declared function or class decides where it ends.
      return node.declaration === null ? undefined : headerEnd(node.declaration);
    }
    default: {
      // Functions, classes, loops, interfaces, namespaces and enums.
      return "body" in node && !Array.isArray(node.body) ? (node.body ?? undefined) : undefined;
    }
  }
}

/**
 * Lines a noqa comment may sit on for a statement. A compound statement counts
 * its header only: from its first line to the line its body opens on (`{` ends the header
 * line), so a noqa inside the body does not suppress the header's findings.
 * @param node A statement.
 * @returns First and last line.
 */
export function statementSpan(node: Node): [number, number] {
  const start = node.loc.start.line;
  const body = headerEnd(node);
  if (body === undefined) {
    return [start, node.loc.end.line];
  }
  const opens = body.loc.start.line;
  // A switch's first case starts on the line after `{`.
  return [start, Math.max(start, node.type === "SwitchStatement" ? opens - 1 : opens)];
}

/**
 * The innermost statement around a node, itself included.
 * @param node Any node.
 * @returns The statement, or undefined at program level.
 */
function statementOf(node: Node): Node | undefined {
  for (let current: Node | null = node; current !== null; current = current.parent) {
    if (isStatement(current)) {
      return current;
    }
  }
  return undefined;
}

/**
 * Every line of the innermost statement around a node, body included: `--base` reports a
 * finding about a definition when any of them changed.
 * @param node Any node.
 * @returns First and last line.
 */
export function extentOf(node: Node): [number, number] {
  const statement = statementOf(node) ?? node;
  return [statement.loc.start.line, statement.loc.end.line];
}

/**
 * The span of the innermost statement around a node.
 * @param node Any node.
 * @returns First and last line; the node's own line at program level.
 */
export function spanOf(node: Node): [number, number] {
  const statement = statementOf(node);
  return statement === undefined
    ? [node.loc.start.line, node.loc.start.line]
    : statementSpan(statement);
}

/**
 * The property a non-computed member expression reads.
 * @param node An expression.
 * @returns `name` for `object.name`; undefined for anything else.
 */
export function propertyName(node: Node | null | undefined): string | undefined {
  return node?.type === "MemberExpression" && !node.computed ? node.property.name : undefined;
}

/**
 * The text of a string literal, or of a template literal without substitutions.
 * @param node An expression.
 * @returns The text, or undefined when the value is computed.
 */
export function staticString(node: Node | null | undefined): string | undefined {
  if (node?.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? undefined;
  }
  return undefined;
}

/**
 * The specifier and name an import binding brings in.
 * @param variable A variable a reference resolved to.
 * @returns `[specifier, name]`: `name` is the imported name, `default` for a default import,
 *   `*` for a namespace import; undefined when the variable is not an import.
 */
export function importBinding(variable: Variable): [string, string] | undefined {
  const [definition] = variable.defs;
  const declaration = definition?.parent;
  if (definition?.type !== "ImportBinding" || declaration?.type !== "ImportDeclaration") {
    return undefined;
  }
  const { node } = definition;
  const name =
    node.type === "ImportSpecifier"
      ? node.imported.type === "Identifier"
        ? node.imported.name
        : node.imported.value
      : node.type === "ImportDefaultSpecifier"
        ? "default"
        : "*";
  return [declaration.source.value, name];
}

/**
 * What an imported binding refers to: `import { a } from "m"` is `m.a`; default and
 * namespace imports are the module `m` itself.
 * @param variable A variable a reference resolved to.
 * @returns The imported name, or undefined when the variable is not an import.
 */
function importedName(variable: Variable): string | undefined {
  const binding = importBinding(variable);
  if (binding === undefined) {
    return undefined;
  }
  const [source, name] = binding;
  return name === "default" || name === "*" ? source : `${source}.${name}`;
}

/**
 * Resolves names through the file's imports, reading the scope analysis once.
 * Names that are not imported stay as written.
 * @param context oxlint's rule context for the file.
 * @returns A function from an identifier or property chain to its dotted name.
 */
export function resolver(context: Context): (node: Node) => string | undefined {
  let imports: Map<number, string> | undefined;
  const importOf = (node: Node): string | undefined => {
    if (imports === undefined) {
      imports = new Map();
      for (const scope of context.sourceCode.scopeManager.scopes) {
        for (const { identifier, resolved } of scope.references) {
          const name = resolved === null ? undefined : importedName(resolved);
          if (name !== undefined) {
            imports.set(identifier.range[0], name);
          }
        }
      }
    }
    return imports.get(node.range[0]);
  };
  const resolve = (node: Node): string | undefined => {
    if (node.type === "Identifier") {
      return importOf(node) ?? node.name;
    }
    if (node.type === "MemberExpression" && !node.computed) {
      const base = resolve(node.object);
      return base === undefined ? undefined : `${base}.${node.property.name}`;
    }
    return undefined;
  };
  return resolve;
}
