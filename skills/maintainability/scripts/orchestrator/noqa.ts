import { type Code, isCode } from "./codes.ts";
import type { EngineFinding, NoqaRecord } from "./engines.ts";
import type { Finding } from "./report.ts";
import type { Settings } from "./settings.ts";

/** Our noqa marker in a comment and its code list, which other tools' codes may share. */
export const NOQA: RegExp =
  /[Nn][Oo][Qq][Aa]\s*:\s*(?<codes>[A-Z]+\d+(?:\s*,\s*[A-Z]+\d+|\s+[A-Z]+\d+)*)/gu;
const CODE = /[A-Z]+\d+/gu;

/**
 * The MNT codes a `NOQA` match lists; other tools' codes may share the list.
 * @param match A match of `NOQA`.
 * @returns The MNT codes.
 */
export function noqaCodes(match: RegExpMatchArray): string[] {
  return [...(match.groups?.codes ?? "").matchAll(CODE)]
    .map(([code]) => code)
    .filter(code => code.startsWith("MNT"));
}

export interface NoqaResult {
  /** Findings no noqa suppresses. */
  kept: EngineFinding[];
  /** MNT001 for codes that suppress nothing, MNT004 for comments in the wrong place. */
  problems: EngineFinding[];
}

function commentFinding(
  comment: NoqaRecord,
  code: "MNT001" | "MNT004",
  message: string
): EngineFinding {
  return {
    kind: "finding",
    file: comment.file,
    line: comment.line,
    span: [comment.line, comment.line],
    code,
    message,
  };
}

/**
 * The innermost kept finding of `code` whose statement contains the comment: a function's
 * finding, say, whose noqa was written in its body.
 * @param kept Findings no noqa suppresses.
 * @param comment A noqa comment.
 * @param code One of its codes that suppressed nothing.
 * @returns The finding, if there is one.
 */
function enclosing(
  kept: readonly EngineFinding[],
  comment: NoqaRecord,
  code: string
): EngineFinding | undefined {
  const holders = kept.flatMap(finding => {
    const { extent } = finding;
    return finding.file === comment.file &&
      finding.code === code &&
      extent !== undefined &&
      extent[0] <= comment.line &&
      comment.line <= extent[1]
      ? [{ finding, size: extent[1] - extent[0] }]
      : [];
  });
  return holders.toSorted((first, second) => first.size - second.size)[0]?.finding;
}

/**
 * Applies noqa comments: a comment suppresses the findings it names on any line of their
 * statement span. A code that suppressed nothing is MNT001, unless its rule is `unjudged`.
 * @param findings Findings with the span of their statement.
 * @param noqa Every noqa comment the engines read.
 * @param enabled Rules turned on for this run.
 * @param unjudged Rules that did not run this time (no `--base`); their codes are not judged.
 * @returns Kept findings and the problems with the comments themselves.
 */
export function applyNoqa(
  findings: readonly EngineFinding[],
  noqa: readonly NoqaRecord[],
  enabled: ReadonlySet<string>,
  unjudged: ReadonlySet<string>
): NoqaResult {
  const placed = noqa.filter(comment => !comment.misplaced);
  const byFile = Map.groupBy(placed, comment => comment.file);
  const used = new Map<NoqaRecord, Set<string>>();
  const kept = findings.filter(finding => {
    const [start, end] = finding.span;
    const comment = (byFile.get(finding.file) ?? []).find(
      candidate =>
        candidate.line >= start && candidate.line <= end && candidate.codes.includes(finding.code)
    );
    if (comment === undefined) {
      return true;
    }
    used.set(comment, (used.get(comment) ?? new Set()).add(finding.code));
    return false;
  });
  const problems = noqa.flatMap(comment => {
    if (comment.misplaced) {
      return [
        commentFinding(
          comment,
          "MNT004",
          "noqa is ignored here: put it at the end of a line of the statement, " +
            "as the last part of the comment"
        ),
      ];
    }
    return comment.codes.flatMap(code => {
      if (!isCode(code)) {
        return [commentFinding(comment, "MNT001", `noqa names unknown rule code ${code}`)];
      }
      if (unjudged.has(code) || used.get(comment)?.has(code) === true) {
        return [];
      }
      const around = enclosing(kept, comment, code);
      if (around !== undefined) {
        const [start, end] = around.span;
        const lines = start === end ? `line ${start}` : `one of lines ${start}-${end}`;
        return [
          commentFinding(
            comment,
            "MNT001",
            `noqa: ${code} sits in the body of the statement reported on line ` +
              `${around.line}; move it to the end of ${lines}`
          ),
        ];
      }
      return [
        commentFinding(
          comment,
          "MNT001",
          enabled.has(code)
            ? `noqa: ${code} suppresses nothing on this statement; remove it`
            : `noqa: ${code} names a rule the config turns off; remove it`
        ),
      ];
    });
  });
  return { kept, problems };
}

/**
 * `[per-file-ignores]`, applied before noqa as ruff does, so a noqa for a code its file
 * ignores suppresses nothing.
 */
export class FileIgnores {
  readonly #settings: Settings;
  readonly #used = new Set<string>();

  /**
   * @param settings The run's settings.
   */
  public constructor(settings: Settings) {
    this.#settings = settings;
  }

  /**
   * Whether an entry drops a finding; every entry that does is marked used.
   * @param code The finding's rule code.
   * @param file The finding's file.
   * @returns True when the finding is ignored.
   */
  public ignores(code: Code, file: string): boolean {
    const matched = [...this.#settings.perFileIgnores.entries()].filter(
      ([, entry]) => entry.codes.includes(code) && entry.glob.match(file)
    );
    for (const [index] of matched) {
      this.#used.add(`${index}\0${code}`);
    }
    return matched.length > 0;
  }

  /**
   * MNT001 for entries that matched no file, and for codes that dropped nothing.
   * @param files Every repository file.
   * @param unjudged Codes whose rules did not run, so their entries cannot be judged.
   * @param configPath The config file the findings point at.
   * @returns The findings, in config order.
   */
  public unused(
    files: readonly string[],
    unjudged: ReadonlySet<string>,
    configPath: string
  ): Finding[] {
    return this.#settings.perFileIgnores.flatMap(({ pattern, glob, codes }, index) => {
      const at = `per-file-ignores "${pattern}"`;
      if (!files.some(file => glob.match(file))) {
        return [{ code: "MNT001", path: configPath, message: `${at} matches no file; remove it` }];
      }
      return codes
        .filter(code => !unjudged.has(code) && !this.#used.has(`${index}\0${code}`))
        .map(code => ({
          code: "MNT001",
          path: configPath,
          message: this.#settings.codes.has(code)
            ? `${at}: ${code} suppresses nothing; remove it`
            : `${at}: ${code} names a rule the config turns off; remove it`,
        }));
    });
  }
}
