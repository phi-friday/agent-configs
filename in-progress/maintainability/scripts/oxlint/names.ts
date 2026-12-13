// oxlint-disable-next-line import/no-relative-parent-imports -- the orchestrator computes the affixes it passes in
import type { Affix } from "../orchestrator/names.ts";
import type { FileState, Rule } from "./plugin.ts";
import {
  extentOf,
  type FunctionNode,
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
  const binding = importBinding(variable);
  if (binding === undefined) {
    return undefined;
  }
  const [source, name] = binding;
  return name === "default" || name === "*" ? source : `${source}.${name}`;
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
 * The functions a module-level statement defines by name: a function declaration, or a
 * variable bound to a function or arrow. Overload signatures define nothing.
 * @param statement A program statement.
 * @returns Each function's name and the line it is named on.
 */
function definedFunctions(statement: Node): { name: string; line: number }[] {
  const inner =
    statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
      ? statement.declaration
      : statement;
  if (inner?.type === "FunctionDeclaration") {
    return inner.id === null ? [] : [{ name: inner.id.name, line: inner.id.loc.start.line }];
  }
  if (inner?.type === "VariableDeclaration") {
    return inner.declarations.flatMap(({ id, init }) =>
      id.type === "Identifier" && isFunction(init)
        ? [{ name: id.name, line: id.loc.start.line }]
        : []
    );
  }
  return [];
}

/**
 * MNT305 facts: each module-level function and its name. Methods and nested functions are
 * not placed.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const functionNames: Rule = (state): Visitor => {
  if (!state.enabled.has("MNT305")) {
    return {};
  }
  return {
    Program(node: NodeOf<"Program">): void {
      for (const statement of node.body) {
        for (const { name, line } of definedFunctions(statement)) {
          state.records.push({
            kind: "function",
            file: state.path,
            line,
            span: statementSpan(statement),
            extent: [statement.loc.start.line, statement.loc.end.line],
            name,
          });
        }
      }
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

/**
 * The innermost function around a node.
 * @param node Any node.
 * @returns The function, or undefined at module level and in class bodies.
 */
function enclosingFunction(node: Node): FunctionNode | undefined {
  for (let current = node.parent; current !== null; current = current.parent) {
    if (isFunction(current)) {
      return current;
    }
  }
  return undefined;
}

/**
 * A function's binding when it is declared at module level and not exported: only this file
 * can call it.
 * @param fn A function node.
 * @returns The declaring node and name, or undefined.
 */
function privateModuleFunction(fn: FunctionNode): { node: Node; name: string } | undefined {
  if (fn.type === "FunctionDeclaration") {
    return fn.parent.type === "Program" && fn.id !== null
      ? { node: fn, name: fn.id.name }
      : undefined;
  }
  const declarator = fn.parent;
  return declarator.type === "VariableDeclarator" &&
    declarator.init === fn &&
    declarator.id.type === "Identifier" &&
    declarator.parent.parent?.type === "Program"
    ? { node: declarator, name: declarator.id.name }
    : undefined;
}

/**
 * Which functions run only while the module loads: private module-level ones that only
 * module-level code, or other such functions, calls.
 * @param state The file being walked.
 * @returns A memoized test.
 */
function importOnly(state: FileState): (fn: FunctionNode) => boolean {
  const known = new Map<FunctionNode, boolean>();
  const test = (fn: FunctionNode): boolean => {
    const cached = known.get(fn);
    if (cached !== undefined) {
      return cached;
    }
    const binding = privateModuleFunction(fn);
    if (binding === undefined) {
      return false;
    }
    // While its callers are judged, a recursive call counts as import-time.
    known.set(fn, true);
    const variable = state.context.sourceCode
      .getDeclaredVariables(binding.node)
      .find(declared => declared.name === binding.name);
    const uses = (variable?.references ?? []).filter(reference => !reference.init);
    const result =
      uses.length > 0 &&
      uses.every(({ identifier }) => {
        const { parent } = identifier;
        if (parent.type !== "CallExpression" || parent.callee !== identifier) {
          return false;
        }
        const caller = enclosingFunction(parent);
        return caller === undefined || test(caller);
      });
    known.set(fn, result);
    return result;
  };
  return test;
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
  const runsAtImport = importOnly(state);
  const check = (node: NodeOf<"CallExpression" | "NewExpression">): void => {
    const name = resolve(node.callee);
    const fn = enclosingFunction(node);
    if (name === undefined || !passes(name, state.calls) || fn === undefined || runsAtImport(fn)) {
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
