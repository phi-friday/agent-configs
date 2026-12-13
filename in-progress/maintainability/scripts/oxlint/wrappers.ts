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
  } else if (isPureForward(value)) {
    const source = state.context.sourceCode.getText(value).replaceAll(/\s+/gu, " ");
    what = `${found.name}() only returns ${source.slice(0, 80)}`;
  } else {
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
 * factories and type predicates are not checked.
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
