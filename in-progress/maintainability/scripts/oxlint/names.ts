// oxlint-disable-next-line import/no-relative-parent-imports -- the orchestrator computes the affixes it passes in
import type { Affix } from "../orchestrator/names.ts";
import type { FileState, Rule } from "./plugin.ts";
import {
  extentOf,
  isFunction,
  type Node,
  type NodeOf,
  spanOf,
  staticString,
  type Variable,
  type Visitor,
} from "./tree.ts";

function passes(name: string, affixes: readonly Affix[]): boolean {
  return affixes.some(([prefix, suffix]) => name.startsWith(prefix) && name.endsWith(suffix));
}

/**
 * What an imported binding refers to: `import { a } from "m"` is `m.a`; default and
 * namespace imports are the module `m` itself.
 * @param variable A variable a reference resolved to.
 * @returns The imported name, or undefined when the variable is not an import.
 */
function importedName(variable: Variable): string | undefined {
  const [definition] = variable.defs;
  const declaration = definition?.parent;
  if (definition?.type !== "ImportBinding" || declaration?.type !== "ImportDeclaration") {
    return undefined;
  }
  const source = declaration.source.value;
  const { node } = definition;
  if (node.type !== "ImportSpecifier") {
    return source;
  }
  const imported = node.imported.type === "Identifier" ? node.imported.name : node.imported.value;
  return `${source}.${imported}`;
}

/**
 * Resolves names through the file's imports (decision 30), reading the scope analysis once.
 * Names that are not imported stay as written.
 * @param state The file being walked.
 * @returns A function from an identifier or property chain to its dotted name.
 */
function resolver(state: FileState): (node: Node) => string | undefined {
  let imports: Map<number, string> | undefined;
  const importOf = (node: Node): string | undefined => {
    if (imports === undefined) {
      imports = new Map();
      for (const scope of state.context.sourceCode.scopeManager.scopes) {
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

/**
 * MNT302 facts: each public class and the direct base it extends, resolved. A private class
 * (`_Name`) is not placed (decision 30); a base that is not a name, such as a call, is left out.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const classBases: Rule = (state): Visitor => {
  if (!state.enabled.has("MNT302")) {
    return {};
  }
  const resolve = resolver(state);
  return {
    ClassDeclaration(node: NodeOf<"ClassDeclaration">): void {
      const base = node.superClass === null ? undefined : resolve(node.superClass);
      if (node.id === null || node.id.name.startsWith("_") || base === undefined) {
        return;
      }
      state.records.push({
        kind: "class",
        file: state.path,
        line: node.loc.start.line,
        span: spanOf(node),
        extent: extentOf(node),
        name: node.id.name,
        bases: [base],
      });
    },
  };
};

/**
 * MNT303 facts: every reference, and each property chain read from it, whose resolved name
 * passes a banned-api prefilter. `process.env.HOME` yields `process`, `process.env` and
 * `process.env.HOME`; the orchestrator's glob match keeps the ones the config names.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const apiUse: Rule = (state): Visitor => {
  if (!state.enabled.has("MNT303") || state.apis.length === 0) {
    return {};
  }
  const resolve = resolver(state);
  const record = (node: Node): void => {
    const name = resolve(node);
    if (name !== undefined && passes(name, state.apis)) {
      state.records.push({
        kind: "api",
        file: state.path,
        line: node.loc.start.line,
        span: spanOf(node),
        name,
      });
    }
  };
  return {
    Program(): void {
      for (const scope of state.context.sourceCode.scopeManager.scopes) {
        for (const { identifier } of scope.references) {
          let node: Node = identifier;
          record(node);
          while (node.parent?.type === "MemberExpression" && node.parent.object === node) {
            node = node.parent;
            record(node);
          }
        }
      }
    },
  };
};

function insideFunction(node: Node): boolean {
  for (let current = node.parent; current !== null; current = current.parent) {
    if (isFunction(current)) {
      return true;
    }
  }
  return false;
}

/**
 * MNT402 facts: each call or `new` inside a function whose callee passes a module-level-only
 * prefilter. Class bodies are not functions, but their methods are.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const moduleLevelCalls: Rule = (state): Visitor => {
  if (!state.enabled.has("MNT402") || state.calls.length === 0) {
    return {};
  }
  const resolve = resolver(state);
  const check = (node: NodeOf<"CallExpression" | "NewExpression">): void => {
    const name = resolve(node.callee);
    if (name === undefined || !passes(name, state.calls) || !insideFunction(node)) {
      return;
    }
    state.records.push({
      kind: "call",
      file: state.path,
      line: node.loc.start.line,
      span: spanOf(node),
      name,
      argument: staticString(node.arguments[0]) ?? null,
    });
  };
  return { CallExpression: check, NewExpression: check };
};
