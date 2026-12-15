/**
 * MNT307 duplicate-api-call facts: HTTP requests sent to a path written as a literal. Which
 * requests repeat across modules is the orchestrator's to know.
 */
import type { FileState, Rule } from "./plugin.ts";
import { type NodeOf, propertyName, spanOf, staticString, type Visitor } from "./tree.ts";

const METHODS: ReadonlySet<string> = new Set(["get", "post", "put", "patch", "delete"]);

export const apiRequests: Rule = (state: FileState): Visitor => {
  // noqa: MNT104, MNT105 -- one rule's visitor (MNT307); plugin.ts lists each
  if (!state.enabled.has("MNT307")) {
    return {};
  }
  return {
    CallExpression(node: NodeOf<"CallExpression">): void {
      const method = propertyName(node.callee);
      const [first, ...rest] = node.arguments;
      const path = staticString(first);
      if (
        method === undefined ||
        !METHODS.has(method) ||
        path?.startsWith("/") !== true ||
        // `app.get("/path", handler)` declares a route and `http.get(...)` mocks one.
        rest.some(
          argument =>
            argument.type === "ArrowFunctionExpression" || argument.type === "FunctionExpression"
        )
      ) {
        return;
      }
      state.records.push({
        kind: "request",
        file: state.path,
        line: node.loc.start.line,
        span: spanOf(node),
        method,
        path,
      });
    },
  };
};
