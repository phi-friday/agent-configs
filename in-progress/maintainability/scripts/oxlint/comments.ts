// oxlint-disable-next-line import/no-relative-parent-imports -- one noqa grammar for every engine
import { NOQA, noqaCodes } from "../orchestrator/noqa.ts";
import type { FileState, Rule } from "./plugin.ts";
import type { Comment, Visitor } from "./tree.ts";

/** A comment that is another tool's directive; our noqa may follow its description. */
const DIRECTIVE_START = /^\s*(?:oxlint-|eslint-)/u;
/** What separates a directive's rules from its description, as ESLint's grammar writes it. */
const DESCRIPTION = " -- ";
/** An oxlint or ESLint directive that turns rules off, in any of its three forms. */
const LINT_DISABLE = /^[\s*]*(?:oxlint|eslint)-disable(?:-next-line|-line)?(?:\s|$)/u;
/**
 * Another tool's directive. After our noqa it would stop that tool from reading it (`noqa.md`);
 * on the line above a disable directive it is no reason (MNT503).
 */
const DIRECTIVE = /oxlint-|eslint-|@ts-|prettier-ignore|biome-ignore|(?:istanbul|c8|v8)\s+ignore/iu;
/** Tokens oxfmt moves a trailing comment below: an opening bracket, and `=>` before an expression. */
const BREAKS_AFTER: ReadonlySet<string> = new Set(["(", "[", "{", "=>"]);

/**
 * Whether a noqa match opens its comment, or follows a directive's ` -- ` description.
 * @param value The comment text.
 * @param index Where the noqa starts.
 * @returns True when noqa.md accepts its place in the comment.
 */
function opensSegment(value: string, index: number): boolean {
  const before = value.slice(0, index);
  return before.trim() === "" || (DIRECTIVE_START.test(value) && before.includes(DESCRIPTION));
}

function read(state: FileState, comment: Comment): void {
  const line = comment.loc.start.line;
  const before = state.context.sourceCode.getTokenBefore(comment);
  const trailing = before !== null && before.loc.end.line === line;
  // oxfmt moves `{ // noqa` and `=> // noqa` to the next line; that comment belongs to the
  // line it was moved from.
  const moved =
    before !== null && BREAKS_AFTER.has(before.value) && before.loc.end.line === line - 1;
  const placed = comment.type === "Line" && (trailing || moved);
  for (const match of comment.value.matchAll(NOQA)) {
    const codes = noqaCodes(match);
    if (codes.length === 0) {
      continue;
    }
    const last = !DIRECTIVE.test(comment.value.slice(match.index + match[0].length));
    const misplaced = !(placed && opensSegment(comment.value, match.index) && last);
    state.records.push({
      kind: "noqa",
      file: state.path,
      line: !misplaced && !trailing ? line - 1 : line,
      codes,
      misplaced,
    });
  }
}

/**
 * Our noqa comments: only comment tokens, so text in strings is not
 * read, with the parser's line numbers.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const noqaComments: Rule = (state): Visitor => ({
  Program(): void {
    for (const comment of state.context.sourceCode.getAllComments()) {
      if (/noqa/iu.test(comment.value)) {
        read(state, comment);
      }
    }
  },
});

/**
 * MNT503 suppression-without-reason: an oxlint or ESLint disable directive with no
 * description. A comment ending on the line above is its reason too, unless it is a directive.
 * @param state The file being walked.
 * @returns The rule's handlers.
 */
export const suppressionWithoutReason: Rule = (state): Visitor => {
  if (!state.enabled.has("MNT503")) {
    return {};
  }
  return {
    Program(): void {
      const comments = state.context.sourceCode.getAllComments();
      const reasons = new Set(
        comments.filter(({ value }) => !DIRECTIVE.test(value)).map(({ loc }) => loc.end.line)
      );
      for (const { value, loc } of comments) {
        const line = loc.start.line;
        const at = value.indexOf(DESCRIPTION);
        const described = at !== -1 && value.slice(at + DESCRIPTION.length).trim() !== "";
        if (LINT_DISABLE.test(value) && !described && !reasons.has(line - 1)) {
          state.records.push({
            kind: "finding",
            file: state.path,
            line,
            span: [line, line],
            code: "MNT503",
            message: "a lint suppression without a reason; write why after ` -- ` in the directive",
          });
        }
      }
    },
  };
};
