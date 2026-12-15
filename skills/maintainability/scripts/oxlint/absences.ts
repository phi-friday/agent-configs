/**
 * MNT701 removed-text-assertion facts: an assertion that a text is not shown. Whether any other
 * file holds the text, and whether the file is a test, is the orchestrator's to know.
 */
import type { FileState, Rule } from "./plugin.ts";
import {
  type Node,
  type NodeOf,
  propertyName,
  spanOf,
  staticString,
  type Visitor,
} from "./tree.ts";

/** Testing Library and Playwright queries that find an element by what it shows. */
const QUERY =
  /^(?:query|get)(?:All)?By(?:Text|Role|Label(?:Text)?|Placeholder(?:Text)?|DisplayValue|AltText|Title|TestId)$/u;
/** Matchers that pass only when the query found nothing: after `.not`, and without it. */
const ABSENT_WITH_NOT: ReadonlySet<string> = new Set([
  "toBeInTheDocument",
  "toBeVisible",
  "toBeAttached",
]);
const ABSENT: ReadonlySet<string> = new Set(["toBeNull", "toBeHidden"]);
/** Matchers that pass when the count is their argument: `toHaveCount(0)`. */
const COUNTS: ReadonlySet<string> = new Set(["toHaveCount", "toHaveLength"]);
/** Matchers whose string argument the element must not show, after `.not`. */
const TEXT_WITH_NOT: ReadonlySet<string> = new Set([
  "toHaveTextContent",
  "toHaveText",
  "toContainText",
]);

function calleeName(node: NodeOf<"CallExpression">): string | undefined {
  return node.callee.type === "Identifier" ? node.callee.name : propertyName(node.callee);
}

/**
 * The text a query looks for: its first argument, or a role query's `name` option.
 * @param node The subject of an `expect`.
 * @returns The text node, or undefined when the subject is no query or the text is computed.
 */
function queriedText(node: Node | undefined): Node | undefined {
  if (node?.type !== "CallExpression" || !QUERY.test(calleeName(node) ?? "")) {
    return undefined;
  }
  const [first, options] = node.arguments;
  if (!(calleeName(node) ?? "").endsWith("ByRole")) {
    return first;
  }
  if (options?.type !== "ObjectExpression") {
    return undefined;
  }
  for (const property of options.properties) {
    if (
      property.type === "Property" &&
      !property.computed &&
      property.key.type === "Identifier" &&
      property.key.name === "name"
    ) {
      return property.value;
    }
  }
  return undefined;
}

/**
 * `expect(subject)[.not].matcher(...)`.
 * @param node A call.
 * @returns The subject, whether `.not` is there, and the matcher; undefined for other calls.
 */
function expectation(
  node: NodeOf<"CallExpression">
): { subject: Node | undefined; negated: boolean; matcher: string } | undefined {
  const matcher = propertyName(node.callee);
  if (matcher === undefined || node.callee.type !== "MemberExpression") {
    return undefined;
  }
  let target = node.callee.object;
  const negated = propertyName(target) === "not";
  if (negated && target.type === "MemberExpression") {
    target = target.object;
  }
  if (
    target.type !== "CallExpression" ||
    !(
      (target.callee.type === "Identifier" && target.callee.name === "expect") ||
      (target.callee.type === "MemberExpression" &&
        target.callee.object.type === "Identifier" &&
        target.callee.object.name === "expect")
    )
  ) {
    return undefined;
  }
  return { subject: target.arguments[0], negated, matcher };
}

/**
 * The text node an absence assertion names.
 * @param node A call.
 * @returns The node of the text the assertion says is not shown, or undefined.
 */
function absentText(node: NodeOf<"CallExpression">): Node | undefined {
  const found = expectation(node);
  if (found === undefined) {
    return undefined;
  }
  const { subject, negated, matcher } = found;
  if (negated && TEXT_WITH_NOT.has(matcher)) {
    return node.arguments[0];
  }
  const [count] = node.arguments;
  const absent = negated
    ? ABSENT_WITH_NOT.has(matcher)
    : ABSENT.has(matcher) ||
      (COUNTS.has(matcher) && count?.type === "Literal" && count.value === 0);
  return absent ? queriedText(subject) : undefined;
}

export const absenceAssertions: Rule = (state: FileState): Visitor => {
  // noqa: MNT104, MNT105 -- one rule's visitor (MNT701); plugin.ts lists each
  if (!state.enabled.has("MNT701")) {
    return {};
  }
  return {
    CallExpression(node: NodeOf<"CallExpression">): void {
      const text = absentText(node);
      const value = staticString(text);
      if (
        text !== undefined &&
        value !== undefined &&
        value.trim() !== "" &&
        !value.includes("\n")
      ) {
        state.records.push({
          kind: "absence",
          file: state.path,
          line: text.loc.start.line,
          span: spanOf(text),
          text: value,
        });
      }
    },
  };
};
