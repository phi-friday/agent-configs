// oxlint-disable-next-line import/no-relative-parent-imports -- one noqa grammar for every engine
import { NOQA, noqaCodes } from "../orchestrator/noqa.ts";
import type { FileState, Rule } from "./plugin.ts";
import type { Comment, Visitor } from "./tree.ts";

/** A comment that is another tool's directive; our noqa may follow its ` -- ` description. */
const DIRECTIVE_START = /^\s*(?:oxlint-|eslint-)/u;
/** Another tool's directive after ours would stop that tool from reading it (`noqa.md`). */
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
  return before.trim() === "" || (DIRECTIVE_START.test(value) && before.includes(" -- "));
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
  // noqa: MNT104 -- one rule's visitor (noqa comments); plugin.ts lists each
  Program(): void {
    for (const comment of state.context.sourceCode.getAllComments()) {
      if (/noqa/iu.test(comment.value)) {
        read(state, comment);
      }
    }
  },
});
