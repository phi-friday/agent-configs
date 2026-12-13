/**
 * MNT502 error-message-comparison: a `catch` block that branches on the caught error's message.
 * The wording is written for people and can change; a branch on it then stops matching.
 */
import type { FileState, Rule } from "./plugin.ts";
import { type Node, type NodeOf, spanOf, type Visitor } from "./tree.ts";

/** Nodes that pass their value through unchanged: `?.` chains, `as`, `!`, `satisfies`. */
const PASS_THROUGH: ReadonlySet<string> = new Set([
  "ChainExpression",
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
]);
/** Calls that normalize the text before it is matched: `error.message.toLowerCase()`. */
const NORMALIZERS: ReadonlySet<string> = new Set([
  "toLowerCase",
  "toUpperCase",
  "toLocaleLowerCase",
  "toLocaleUpperCase",
  "trim",
]);
/** Methods of the text that match it: `error.message.startsWith("x")`. */
const TEXT_MATCHES: ReadonlySet<string> = new Set(["includes", "startsWith", "endsWith", "match"]);
/** Methods that take the text and match or look it up: `KNOWN.has(error.message)`. */
const LOOKUPS: ReadonlySet<string> = new Set(["has", "includes", "get", "test"]);
const EQUALITY: ReadonlySet<string> = new Set(["===", "!==", "==", "!="]);

/**
 * The outermost node that still holds the same value as `node`.
 * @param node An expression.
 * @returns `node`, or the chain, assertion or `!` around it.
 */
function valueOf(node: Node): Node {
  let current = node;
  while (current.parent !== null && PASS_THROUGH.has(current.parent.type)) {
    current = current.parent;
  }
  return current;
}

function propertyName(node: Node | null): string | undefined {
  return node?.type === "MemberExpression" && !node.computed ? node.property.name : undefined;
}

/**
 * `node.method(...)` where `node` is the object.
 * @param node An expression.
 * @param methods The method names that count.
 * @returns The call, or undefined when `node` is not the object of such a call.
 */
function calledOn(node: Node, methods: ReadonlySet<string>): Node | undefined {
  const member = node.parent;
  const call = member?.parent ?? null;
  return member?.type === "MemberExpression" &&
    member.object === node &&
    methods.has(propertyName(member) ?? "") &&
    call?.type === "CallExpression" &&
    call.callee === member
    ? call
    : undefined;
}

/**
 * The message read from a reference to the caught error: `error.message`, `error?.message`,
 * `(error as Error).message`.
 * @param identifier A reference to the catch parameter.
 * @returns The read, or undefined when the reference is used some other way.
 */
function messageOf(identifier: Node): Node | undefined {
  const value = valueOf(identifier);
  const member = value.parent;
  return member?.type === "MemberExpression" &&
    member.object === value &&
    propertyName(member) === "message"
    ? valueOf(member)
    : undefined;
}

/**
 * Whether the text's value decides a branch: compared for equality, matched with a string
 * method, looked up in a set or map, tested by a regex, or switched on.
 * @param text The message read.
 * @returns True when the text decides a branch.
 */
function decidesBranch(text: Node): boolean {
  let value = text;
  for (let call = calledOn(value, NORMALIZERS); call !== undefined;) {
    value = valueOf(call);
    call = calledOn(value, NORMALIZERS);
  }
  const { parent } = value;
  switch (parent?.type) {
    case "BinaryExpression": {
      return EQUALITY.has(parent.operator);
    }
    case "SwitchStatement": {
      return parent.discriminant === value;
    }
    case "CallExpression": {
      return (
        parent.arguments.some(argument => argument === value) &&
        LOOKUPS.has(propertyName(parent.callee) ?? "")
      );
    }
    default: {
      return calledOn(value, TEXT_MATCHES) !== undefined;
    }
  }
}

/**
 * MNT502 error-message-comparison: in a `catch` block, the caught error's `message` compared,
 * matched, looked up or switched on. Logging or rethrowing the message is not a branch.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const errorMessageComparison: Rule = (state: FileState): Visitor => {
  // noqa: MNT104 -- one rule's visitor (MNT502); plugin.ts lists each
  if (!state.enabled.has("MNT502")) {
    return {};
  }
  const { sourceCode } = state.context;
  return {
    CatchClause(node: NodeOf<"CatchClause">): void {
      for (const variable of sourceCode.getDeclaredVariables(node)) {
        for (const { identifier } of variable.references) {
          const text = messageOf(identifier);
          if (text !== undefined && decidesBranch(text)) {
            state.records.push({
              kind: "finding",
              file: state.path,
              line: text.loc.start.line,
              span: spanOf(text),
              code: "MNT502",
              message:
                `${sourceCode.getText(text)} branches on the caught error's wording; ` +
                "check its class or a code field instead",
            });
          }
        }
      }
    },
  };
};
