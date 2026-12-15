import { grepCommit } from "./changes.ts";
import { ripgrep } from "./commands.ts";
import type { AbsenceRecord, EngineFinding } from "./engines.ts";

/**
 * How often each text occurs in the repository's files, under its ignore rules. One `rg` pass
 * counts every text; a text inside a longer match counts for both. A pass can still miss an
 * occurrence that overlaps another match, so callers recount the texts they report.
 * @param root Repository root.
 * @param texts The texts.
 * @returns Occurrences by text.
 */
async function countAll(root: string, texts: readonly string[]): Promise<Map<string, number>> {
  // Longest first: at one position rg reports the first pattern that matches.
  const patterns = texts.toSorted((first, second) => second.length - first.length);
  const stdout = await ripgrep(
    root,
    ["--fixed-strings", "--only-matching", "--no-filename", "--no-line-number", "--file", "-", "."],
    `${patterns.join("\n")}\n`
  );
  const matched = new Map<string, number>();
  for (const line of stdout.split("\n")) {
    if (line !== "") {
      matched.set(line, (matched.get(line) ?? 0) + 1);
    }
  }
  return new Map(
    texts.map(text => [
      text,
      [...matched].reduce((sum, [match, count]) => sum + (match.includes(text) ? count : 0), 0),
    ])
  );
}

/**
 * How often one text occurs in the repository's files, overlapping matches included.
 * @param root Repository root.
 * @param text The text.
 * @returns Its occurrences.
 */
async function countOne(root: string, text: string): Promise<number> {
  const stdout = await ripgrep(root, [
    "--fixed-strings",
    "--count-matches",
    "--no-filename",
    "--regexp",
    text,
    ".",
  ]);
  return stdout
    .split("\n")
    .filter(line => line !== "")
    .reduce((sum, line) => sum + Number(line), 0);
}

/**
 * Whether a file other than a test held the text at the base commit.
 * @param root Repository root.
 * @param base A commit from `resolveBase`.
 * @param text The text.
 * @param isTest Whether a file is a test.
 * @returns True when production code or data had it.
 */
async function hadText(
  root: string,
  base: string,
  text: string,
  isTest: (file: string) => boolean
): Promise<boolean> {
  const stdout = await grepCommit(root, base, ["-l", "--fixed-strings", "-e", text]);
  return stdout
    .split("\0")
    .some(location => location !== "" && !isTest(location.slice(base.length + 1)));
}

/**
 * MNT701: an assertion in a test that a text is not shown, when production code or data held
 * the text at `--base` and the repository now holds it nowhere but in such assertions. Code
 * without the text cannot show it, so the assertion cannot fail: it is what is left of the
 * removed feature (checklist I). A text a test never found literally in the code, such as one
 * built at run time from parts, is not judged.
 * @param root Repository root.
 * @param base A commit from `resolveBase`.
 * @param absences Absence facts from the engines.
 * @param isTest Whether a file is a test.
 * @returns One finding per such assertion, on its text.
 */
export async function removedTextAssertions(
  root: string,
  base: string,
  absences: readonly AbsenceRecord[],
  isTest: (file: string) => boolean
): Promise<EngineFinding[]> {
  // noqa: MNT104, MNT105 -- one rule's judge (MNT701); run.ts calls each
  const asserted = absences.filter(({ file }) => isTest(file));
  if (asserted.length === 0) {
    return [];
  }
  const assertions = new Map<string, number>();
  for (const { text } of asserted) {
    assertions.set(text, (assertions.get(text) ?? 0) + 1);
  }
  const isAbsent = (text: string, count: number): boolean => count <= (assertions.get(text) ?? 0);
  const counted = await countAll(root, [...assertions.keys()]);
  const candidates = [...counted].filter(([text, count]) => isAbsent(text, count));
  const judged = await Promise.all(
    candidates.map(async ([text]) => {
      const count = await countOne(root, text);
      return [text, isAbsent(text, count) && (await hadText(root, base, text, isTest))] as const;
    })
  );
  const absent = new Set(judged.filter(([, removed]) => removed).map(([text]) => text));
  return asserted
    .filter(({ text }) => absent.has(text))
    .map(({ file, line, span, text }) => ({
      kind: "finding" as const,
      file,
      line,
      span,
      code: "MNT701",
      message:
        `asserts "${text}" is absent, but this change removed that text from every other file, ` +
        "so the assertion cannot fail; delete it",
    }));
}
