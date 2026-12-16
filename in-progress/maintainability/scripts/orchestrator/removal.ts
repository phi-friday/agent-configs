import { type FileChange, grepCommit } from "./changes.ts";
import { ripgrep } from "./commands.ts";
import type {
  AbsenceRecord,
  EngineFinding,
  ExportRecord,
  ImportRecord,
  NotFoundRecord,
} from "./engines.ts";

/**
 * Every occurrence of the texts in the repository's files, under its ignore rules, in one `rg`
 * pass. At one position rg reports the first pattern that matches, so longer texts go first;
 * a text inside a longer match is reported as that match.
 * @param root Repository root.
 * @param texts The texts.
 * @returns Each match and the file it is in.
 */
async function findTexts(
  root: string,
  texts: readonly string[]
): Promise<{ file: string; text: string }[]> {
  const patterns = texts.toSorted((first, second) => second.length - first.length);
  const stdout = await ripgrep(
    root,
    [
      "--fixed-strings",
      "--only-matching",
      "--with-filename",
      "--null",
      "--no-line-number",
      "--file",
      "-",
      ".",
    ],
    `${patterns.join("\n")}\n`
  );
  return stdout.split("\n").flatMap(line => {
    const separator = line.indexOf("\0");
    return separator < 0
      ? []
      : [{ file: line.slice(0, separator).replace(/^\.\//u, ""), text: line.slice(separator + 1) }];
  });
}

/**
 * How often each text occurs in the repository's files, under its ignore rules. One `rg` pass
 * counts every text; a text inside a longer match counts for both. A pass can still miss an
 * occurrence that overlaps another match, so callers recount the texts they report.
 * @param root Repository root.
 * @param texts The texts.
 * @returns Occurrences by text.
 */
async function countAll(root: string, texts: readonly string[]): Promise<Map<string, number>> {
  const matched = new Map<string, number>();
  for (const { text } of await findTexts(root, texts)) {
    matched.set(text, (matched.get(text) ?? 0) + 1);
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
  const matches = await grepCommit(root, base, ["--fixed-strings", "-e", text]);
  return matches.some(({ file }) => !isTest(file));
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

/**
 * The files that hold each text, from `--only-matching` output: a match holds every text it
 * contains, since at one position only the longest pattern is reported.
 * @param matches Each match and its file.
 * @param texts The texts searched for.
 * @param kept Whether a file counts.
 * @returns The texts some kept file holds.
 */
function heldTexts(
  matches: readonly { file: string; text: string }[],
  texts: readonly string[],
  kept: (file: string) => boolean
): Set<string> {
  const held = new Set<string>();
  for (const { file, text } of matches) {
    if (kept(file)) {
      for (const each of texts) {
        if (text.includes(each)) {
          held.add(each);
        }
      }
    }
  }
  return held;
}

/**
 * MNT701 for Python routes: a test that asserts a 404 response and writes a path one of whose
 * literal segments (`/foo` in `/api/foo/{id}`) production code held at `--base` and holds
 * nowhere now. The change removed the route, so the request cannot reach one and the
 * assertion cannot fail (checklist I). Only code files count: docs and specs that still
 * name the path serve nothing.
 * @param root Repository root.
 * @param base A commit from `resolveBase`.
 * @param records Not-found facts from the engines.
 * @param changed The production code files the change modified or deleted, as the base names
 *   them. A file the change left alone holds the same text now, so only these can lose one.
 * @param isTest Whether a file is a test.
 * @param isProduction Whether a file is checked code and not a test.
 * @returns One finding per such path.
 */
export async function removedRouteAssertions(
  root: string,
  base: string,
  records: readonly NotFoundRecord[],
  changed: readonly string[],
  isTest: (file: string) => boolean,
  isProduction: (file: string) => boolean
): Promise<EngineFinding[]> {
  const asserted = records
    .filter(({ file }) => isTest(file))
    .map(record => ({
      record,
      texts: (record.path.split(/[?#]/u)[0] ?? "")
        .split("/")
        .filter(segment => segment !== "" && !segment.includes("{"))
        .map(segment => `/${segment}`),
    }));
  // Longest first, as for rg: git grep too may report only one pattern at a position.
  const texts = [...new Set(asserted.flatMap(({ texts: each }) => each))].toSorted(
    (first, second) => second.length - first.length
  );
  if (texts.length === 0 || changed.length === 0) {
    return [];
  }
  const held = heldTexts(
    await grepCommit(
      root,
      base,
      ["--only-matching", "--fixed-strings", ...texts.flatMap(text => ["-e", text])],
      changed
    ),
    texts,
    isProduction
  );
  const lost = texts.filter(text => held.has(text));
  if (lost.length === 0) {
    return [];
  }
  const present = heldTexts(await findTexts(root, lost), lost, isProduction);
  return asserted.flatMap(({ record: { file, line, span, path }, texts: each }) => {
    const removed = each.find(text => held.has(text) && !present.has(text));
    return removed === undefined
      ? []
      : [
          {
            kind: "finding" as const,
            file,
            line,
            span,
            code: "MNT701",
            message:
              `asserts that ${path} is not found, but this change removed "${removed}" from all ` +
              "production code, so the assertion cannot fail; delete it",
          },
        ];
  });
}

/**
 * Adds the names one import takes to those already known for its key.
 * @param map Names by key; null when an import may use any name.
 * @param key The key.
 * @param names The import's names, or null for a namespace import.
 */
function addNames(
  map: Map<string, Set<string> | null>,
  key: string,
  names: readonly string[] | null
): void {
  const known = map.get(key);
  map.set(key, names === null || known === null ? null : new Set([...(known ?? []), ...names]));
}

/**
 * MNT702: a name a production module exports that a production file imported by name at
 * `--base`, when no production file imports it now (checklist I). The change removed its last
 * production import, from a file it modified or deleted; what is left is imported by tests or
 * nothing.
 * @param compared What changed since the base.
 * @param exports Export facts from the engines.
 * @param imports Resolved imports of both languages, now.
 * @param before Resolved imports of the files the change modified or deleted, at the base.
 * @param isTest Whether a file is a test.
 * @returns One finding per such export.
 */
export function orphanedExports(
  compared: { changes: ReadonlyMap<string, FileChange> },
  exports: readonly ExportRecord[],
  imports: readonly ImportRecord[],
  before: readonly ImportRecord[],
  isTest: (file: string) => boolean
): EngineFinding[] {
  // The names imported now, by `importer\0module`, and by module for production importers;
  // null when an import may use any of them.
  const taken = new Map<string, Set<string> | null>();
  const production = new Map<string, Set<string> | null>();
  const tested = new Set<string>();
  for (const { file, target, names } of imports) {
    addNames(taken, `${file}\0${target}`, names);
    if (isTest(file)) {
      for (const name of names ?? []) {
        tested.add(`${target}\0${name}`);
      }
    } else if (file !== target) {
      addNames(production, target, names);
    }
  }
  const removed = new Map<string, Set<string>>();
  for (const { file, target, names } of before) {
    const now = taken.get(`${file}\0${target}`);
    if (isTest(file) || file === target || now === null) {
      continue;
    }
    for (const name of names ?? []) {
      if (now?.has(name) !== true) {
        const key = `${target}\0${name}`;
        removed.set(key, (removed.get(key) ?? new Set()).add(file));
      }
    }
  }
  return exports.flatMap(({ file, line, span, name }) => {
    const change = compared.changes.get(file);
    const used = production.get(file);
    const importers = [...(removed.get(`${file}\0${name}`) ?? [])].toSorted();
    const [first] = importers;
    if (
      first === undefined ||
      isTest(file) ||
      change?.isNew === true ||
      used === null ||
      used?.has(name) === true
    ) {
      return [];
    }
    const more = importers.length > 1 ? ` and ${importers.length - 1} more` : "";
    const rest = tested.has(`${file}\0${name}`)
      ? "only tests import it now; delete it with its tests, or stop exporting it and test the code that uses it"
      : "nothing imports it now; delete it, or stop exporting it when this module still uses it";
    return [
      {
        kind: "finding" as const,
        file,
        line,
        span,
        code: "MNT702",
        message: `this change removed the last production import of ${name === "default" ? "the default export" : name} (${first}${more}); ${rest}`,
      },
    ];
  });
}
