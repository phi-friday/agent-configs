import type { FileState, Rule } from "./plugin.ts";
import {
  extentOf,
  type FunctionNode,
  isFunction,
  type Node,
  type NodeOf,
  spanOf,
  type Visitor,
} from "./tree.ts";

const COMPARISONS: ReadonlySet<string> = new Set([
  "==",
  "===",
  "!=",
  "!==",
  "<",
  "<=",
  ">",
  ">=",
  "in",
  "instanceof",
]);
// Two uses by reference (add, then remove) need one shared identity.
const SHARED_USES = 2;

/**
 * A name, property read, `this` or constant: nothing is computed.
 * @param node An expression.
 * @returns True for a plain operand.
 */
function isSimple(node: Node): boolean {
  switch (node.type) {
    case "Identifier":
    case "Literal":
    case "ThisExpression": {
      return true;
    }
    case "SpreadElement": {
      return isSimple(node.argument);
    }
    case "MemberExpression": {
      return !node.computed && isSimple(node.object);
    }
    default: {
      return false;
    }
  }
}

/**
 * A property read, a comparison of plain operands, or a call passing them on.
 * @param value The returned expression.
 * @returns True when the function adds nothing to it.
 */
function isPureForward(value: Node): boolean {
  switch (value.type) {
    case "MemberExpression": {
      return isSimple(value);
    }
    case "BinaryExpression": {
      return COMPARISONS.has(value.operator) && isSimple(value.left) && isSimple(value.right);
    }
    case "CallExpression": {
      return isSimple(value.callee) && value.arguments.every(argument => isSimple(argument));
    }
    default: {
      return false;
    }
  }
}

/**
 * Whether a call or property read starts at `globalThis`: the function binds the global at
 * each call, so a test or polyfill that replaces it later still takes effect (an injection
 * default).
 * @param value The returned expression.
 * @returns True for `globalThis.fetch(...)`, `globalThis.performance.now()` and the like.
 */
function readsGlobalThis(value: Node): boolean {
  let root: Node = value;
  while (root.type === "CallExpression" || root.type === "MemberExpression") {
    root = root.type === "CallExpression" ? root.callee : root.object;
  }
  return root.type === "Identifier" && root.name === "globalThis";
}

/**
 * The expression a function body only returns: an arrow's expression body, or a block that
 * is one `return <expression>`. A returned `await` counts as what it awaits.
 * @param fn A function node.
 * @returns The expression, or undefined.
 */
function returnedValue(fn: FunctionNode): Node | undefined {
  let value: Node | null | undefined = fn.body;
  if (value?.type === "BlockStatement") {
    const [only, ...rest] = value.body;
    value = rest.length === 0 && only?.type === "ReturnStatement" ? only.argument : undefined;
  }
  return value?.type === "AwaitExpression" ? value.argument : (value ?? undefined);
}

type Candidate = NodeOf<"FunctionDeclaration" | "MethodDefinition" | "VariableDeclarator">;

/**
 * The name and function of a node the rule checks.
 * @param node A function declaration, class method or variable declarator.
 * @returns Name and function; undefined when the node is not checked.
 */
function named(node: Candidate): { name: string; fn: FunctionNode } | undefined {
  switch (node.type) {
    case "FunctionDeclaration": {
      return node.id === null ? undefined : { name: node.id.name, fn: node };
    }
    case "MethodDefinition": {
      const plain = node.kind === "method" && node.decorators.length === 0;
      return plain && node.key.type === "Identifier"
        ? { name: node.key.name, fn: node.value }
        : undefined;
    }
    case "VariableDeclarator": {
      return node.id.type === "Identifier" && isFunction(node.init)
        ? { name: node.id.name, fn: node.init }
        : undefined;
    }
    default: {
      return undefined;
    }
  }
}

/**
 * Whether the file passes a local function by reference two or more times and never calls or
 * exports it: those uses need one identity (`addEventListener`, then `removeEventListener`), so
 * an inline callback at each would break the pairing.
 * @param state The file being walked.
 * @param node A candidate; a method is reached through its object, so it never is one.
 * @param name The function's name.
 * @returns True when the function is such a shared reference.
 */
function isSharedReference(state: FileState, node: Candidate, name: string): boolean {
  if (node.type !== "FunctionDeclaration" && node.type !== "VariableDeclarator") {
    return false;
  }
  const holder = node.type === "VariableDeclarator" ? node.parent.parent : node.parent;
  if (holder?.type === "ExportNamedDeclaration" || holder?.type === "ExportDefaultDeclaration") {
    return false;
  }
  const variable = state.context.sourceCode
    .getDeclaredVariables(node)
    .find(declared => declared.name === name);
  let passed = 0;
  for (const { identifier, init } of variable?.references ?? []) {
    const { parent } = identifier;
    if (init) {
      continue;
    }
    if (
      (parent.type === "CallExpression" && parent.callee === identifier) ||
      parent.type === "ExportSpecifier"
    ) {
      return false;
    }
    passed += 1;
  }
  return passed >= SHARED_USES;
}

function checkCandidate(state: FileState, node: Candidate): void {
  const found = named(node);
  // `fromX` builds a value from another kind of input: a factory, not a wrapper. A type
  // predicate (`value is T`, `asserts value is T`) narrows at the call site, which only a
  // function can do.
  const value =
    found === undefined ||
    /^from[A-Z_]/u.test(found.name) ||
    found.fn.returnType?.typeAnnotation.type === "TSTypePredicate"
      ? undefined
      : returnedValue(found.fn);
  if (found === undefined || value === undefined) {
    return;
  }
  const parameters = new Set(
    found.fn.params.flatMap(parameter => (parameter.type === "Identifier" ? [parameter.name] : []))
  );
  let what: string;
  if (value.type === "Identifier" && parameters.has(value.name)) {
    what = `${found.name}() returns its argument unchanged`;
  } else if (isPureForward(value) && !readsGlobalThis(value)) {
    const source = state.context.sourceCode.getText(value).replaceAll(/\s+/gu, " ");
    what = `${found.name}() only returns ${source.slice(0, 80)}`;
  } else {
    return;
  }
  if (isSharedReference(state, node, found.name)) {
    return;
  }
  state.records.push({
    kind: "finding",
    file: state.path,
    line: node.loc.start.line,
    span: spanOf(node),
    extent: extentOf(node),
    code: "MNT401",
    message:
      `${what}; call the target directly, or make the function add something ` +
      "(validation, a default, a narrower name)",
  });
}

/**
 * MNT401 thin-wrapper: named functions whose whole body forwards one call, reads one property
 * or compares. Callbacks passed inline, accessors, constructors, decorated methods, `fromX`
 * factories, type predicates, local functions only passed by reference (twice or more) and
 * reads through `globalThis` are not checked.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const thinWrapper: Rule = (state): Visitor => {
  // noqa: MNT104 -- one rule's visitor (MNT401); plugin.ts lists each
  if (!state.enabled.has("MNT401")) {
    return {};
  }
  return {
    FunctionDeclaration(node: NodeOf<"FunctionDeclaration">): void {
      checkCandidate(state, node);
    },
    MethodDefinition(node: NodeOf<"MethodDefinition">): void {
      checkCandidate(state, node);
    },
    VariableDeclarator(node: NodeOf<"VariableDeclarator">): void {
      checkCandidate(state, node);
    },
  };
};
