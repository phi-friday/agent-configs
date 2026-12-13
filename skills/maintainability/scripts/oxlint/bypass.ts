import type { FileState, Rule } from "./plugin.ts";
import { type Comment, type Node, type NodeOf, spanOf, type Visitor } from "./tree.ts";

const SUPPRESSION = /^[\s*]*@ts-(?:ignore|expect-error|nocheck)\b/u;

function finding(state: FileState, line: number, span: [number, number], message: string): void {
  state.records.push({ kind: "finding", file: state.path, line, span, code: "MNT501", message });
}

/**
 * `as any`, `<any>`, and a double assertion through `unknown`.
 * @param state The file being walked.
 * @param node An `as` or angle-bracket assertion.
 */
function assertion(state: FileState, node: NodeOf<"TSAsExpression" | "TSTypeAssertion">): void {
  const inner: Node = node.expression;
  if (node.typeAnnotation.type === "TSAnyKeyword") {
    finding(
      state,
      node.loc.start.line,
      spanOf(node),
      "`as any` turns off type checking for the value; narrow it with a check, " +
        "or fix the declared type"
    );
  } else if (
    (inner.type === "TSAsExpression" || inner.type === "TSTypeAssertion") &&
    inner.typeAnnotation.type === "TSUnknownKeyword"
  ) {
    finding(
      state,
      node.loc.start.line,
      spanOf(node),
      "`as unknown as` forces a type the checker rejected; narrow the value with a check, " +
        "or fix the declared type"
    );
  }
}

/**
 * A suppression comment belongs to the statement it covers, the one starting after it; its
 * noqa goes there (decision 35).
 * @param state The file being walked.
 * @param comment A `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck` comment.
 */
function suppression(state: FileState, comment: Comment): void {
  const { sourceCode } = state.context;
  const line = comment.loc.start.line;
  const next = sourceCode.getTokenAfter(comment);
  const covered = next === null ? null : sourceCode.getNodeByRangeIndex(next.range[0]);
  finding(
    state,
    line,
    covered === null ? [line, line] : spanOf(covered),
    "a type-suppression comment hides a type error; fix the type, or narrow the value with a check"
  );
}

/**
 * MNT501 type-bypass: `as any`, `<any>`, `as unknown as`, and `@ts-` suppression comments.
 * A double assertion through `any` is reported once, as `as any`.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const typeBypass: Rule = (state): Visitor => {
  // noqa: MNT104 -- one rule's visitor (MNT501); plugin.ts lists each
  if (!state.enabled.has("MNT501")) {
    return {};
  }
  return {
    Program(): void {
      for (const comment of state.context.sourceCode.getAllComments()) {
        if (SUPPRESSION.test(comment.value)) {
          suppression(state, comment);
        }
      }
    },
    TSAsExpression(node: NodeOf<"TSAsExpression">): void {
      assertion(state, node);
    },
    TSTypeAssertion(node: NodeOf<"TSTypeAssertion">): void {
      assertion(state, node);
    },
  };
};
