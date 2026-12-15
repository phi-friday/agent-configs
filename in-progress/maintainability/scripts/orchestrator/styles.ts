/**
 * MNT306 duplicate-css-value and MNT308 sass-variable-in-custom-property: SCSS and CSS have no
 * engine, so this module reads them itself. It finds declarations and comments, not a full
 * syntax tree: enough to compare values, read custom properties and place noqa comments.
 */
import node_path from "node:path";

import type { EngineFinding, NoqaRecord } from "./engines.ts";
import { compare } from "./files.ts";
import { NOQA, noqaCodes } from "./noqa.ts";

/** Style sheets the rules read; `//` starts a comment only in SCSS. */
const STYLE = /\.(?:s?css)$/u;
/**
 * Values smaller than this are not compared, as in MNT304: a number or hex color counts two,
 * a name, variable or operator one, punctuation nothing. `scale(0.95)` and `minmax(0, 1fr)`
 * stay below it; `calc(1.25 / 0.875)` reaches it.
 */
const MIN_STYLE_SIZE = 6;
/** Functions that name a value instead of stating one. */
const NAMING_FUNCTIONS: ReadonlySet<string> = new Set(["var", "env", "url"]);
const PROPERTY = /^(?:\$[\w-]+|--[\w-]+|-?[A-Za-z][\w-]*)$/u;
const FLAGS = /\s*!(?:default|important|global)\s*$/iu;
const TOKEN =
  /\s+|#\{[^}]*\}|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|#[\da-f]{3,8}\b|\$[\w-]+|-{0,2}[A-Za-z_][\w-]*|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:%|[A-Za-z]+)?|./giu;

/** A comment in a style sheet. */
interface StyleComment {
  text: string;
  line: number;
  /** Code precedes it on its line. */
  trailing: boolean;
}

/** A `property: value` declaration. */
interface Declaration {
  property: string;
  value: string;
  span: [number, number];
}

interface Token {
  text: string;
  /** What it adds to the size of a value. */
  weight: number;
  /** A number or hex color. */
  isNumber: boolean;
  /** Whitespace came before it. */
  spaced: boolean;
}

/** One style sheet as read. */
interface Sheet {
  file: string;
  declarations: Declaration[];
  comments: StyleComment[];
}

/** One copy of a value in one declaration. */
interface Copy {
  file: string;
  span: [number, number];
  /** The `$variable` or `var(--property)` whose whole value this copy is. */
  name: string | undefined;
  /** Token range in its declaration, for covering smaller copies inside it. */
  range: [number, number];
  /** Index of its declaration among all of them. */
  declaration: number;
}

/** Reads one style sheet's declarations and comments, one character at a time. */
class Scanner {
  public readonly declarations: Declaration[] = [];
  public readonly comments: StyleComment[] = [];
  readonly #source: string;
  readonly #scss: boolean;
  #index = 0;
  #line = 1;
  #lineHasCode = false;
  #depth = 0;
  #interpolation = 0;
  #segment = "";
  /** Line of the segment's first code; 0 before any. */
  #start = 0;

  /**
   * @param source The file's text.
   * @param scss Whether `//` starts a comment.
   */
  public constructor(source: string, scss: boolean) {
    this.#source = source;
    this.#scss = scss;
  }

  /** Reads the whole sheet. */
  public run(): void {
    while (this.#index < this.#source.length) {
      if (!this.#comment() && !this.#string()) {
        this.#code(this.#source[this.#index] ?? "");
      }
    }
    this.#endSegment();
  }

  /**
   * Reads a comment at the current position.
   * @returns True when there was one.
   */
  #comment(): boolean {
    const opener = this.#source.slice(this.#index, this.#index + 2);
    const isBlock = opener === "/*";
    if (!isBlock && !(this.#scss && opener === "//" && this.#depth === 0)) {
      return false;
    }
    const found = this.#source.indexOf(isBlock ? "*/" : "\n", this.#index + 2);
    const end = found === -1 ? this.#source.length : found;
    const text = this.#source.slice(this.#index + 2, end);
    this.comments.push({ text, line: this.#line, trailing: this.#lineHasCode });
    this.#line += isBlock ? text.split("\n").length - 1 : 0;
    this.#segment += " ";
    this.#index = isBlock && found !== -1 ? end + 2 : end;
    return true;
  }

  /**
   * Reads a quoted string at the current position into the segment.
   * @returns True when there was one.
   */
  #string(): boolean {
    const quote = this.#source[this.#index];
    if (quote !== '"' && quote !== "'") {
      return false;
    }
    let end = this.#index + 1;
    while (end < this.#source.length && !`${quote}\n`.includes(this.#source[end] ?? "")) {
      end += this.#source[end] === "\\" ? 2 : 1;
    }
    // An unclosed string ends at the line break, which the next step counts.
    const stop = this.#source[end] === quote ? end + 1 : end;
    this.#segment += this.#source.slice(this.#index, stop);
    this.#sawCode();
    this.#index = stop;
    return true;
  }

  #sawCode(): void {
    this.#lineHasCode = true;
    this.#start ||= this.#line;
  }

  /**
   * Reads one character of code: brackets, interpolation, and the ends of declarations.
   * @param char The character.
   */
  #code(char: string): void {
    this.#index += 1;
    if (char === "\n") {
      this.#line += 1;
      this.#lineHasCode = false;
    } else if (!/\s/u.test(char)) {
      this.#sawCode();
    }
    const atTop = this.#depth === 0 && this.#interpolation === 0;
    if (char === "#" && this.#source[this.#index] === "{") {
      this.#interpolation += 1;
    } else if (char === "}" && this.#interpolation > 0) {
      this.#interpolation -= 1;
    } else if (char === "(" || char === ")") {
      this.#depth = Math.max(0, this.#depth + (char === "(" ? 1 : -1));
    } else if (atTop && (char === ";" || char === "}")) {
      this.#endSegment();
      return;
    } else if (atTop && char === "{") {
      // A selector or at-rule: its text is no declaration.
      this.#segment = "";
      this.#start = 0;
      return;
    }
    this.#segment += char;
  }

  /** Ends the segment, keeping it when it is a `property: value` declaration. */
  #endSegment(): void {
    const colon = topLevelColon(this.#segment);
    const property = this.#segment.slice(0, colon).trim();
    const value = this.#segment
      .slice(colon + 1)
      .replace(FLAGS, "")
      .trim();
    if (colon > 0 && PROPERTY.test(property) && value !== "") {
      this.declarations.push({ property, value, span: [this.#start, this.#line] });
    }
    this.#segment = "";
    this.#start = 0;
  }
}

/**
 * The first `:` outside parentheses and interpolation.
 * @param segment A declaration's text.
 * @returns Its index, or -1.
 */
function topLevelColon(segment: string): number {
  let depth = 0;
  for (let index = 0; index < segment.length; index += 1) {
    const char = segment[index];
    if (char === "(" || char === "{") {
      depth += 1;
    } else if (char === ")" || char === "}") {
      depth -= 1;
    } else if (char === ":" && depth === 0) {
      return index;
    }
  }
  return -1;
}

function tokenize(value: string): Token[] {
  const tokens: Token[] = [];
  let spaced = false;
  for (const [text] of value.matchAll(TOKEN)) {
    if (/^\s+$/u.test(text)) {
      spaced = true;
      continue;
    }
    const isNumber = /^(?:[+-]?[\d.]|#[\da-f])/iu.test(text) && !text.startsWith("#{");
    const literal = isNumber || text.startsWith('"') || text.startsWith("'");
    const weight = literal ? 2 : /^[(),]$/u.test(text) ? 0 : 1;
    tokens.push({ text, weight, isNumber, spaced });
    spaced = false;
  }
  return tokens;
}

/**
 * A token range written one way: one space between words, none inside parentheses, `, `.
 * @param tokens The value's tokens.
 * @param from First token.
 * @param to One past the last token.
 * @returns The text.
 */
function textOf(tokens: readonly Token[], from: number, to: number): string {
  let text = "";
  for (let index = from; index < to; index += 1) {
    const { text: token, spaced } = tokens[index] ?? { text: "", spaced: false };
    const previous = tokens[index - 1]?.text;
    const joined =
      index === from ||
      token === ")" ||
      token === "," ||
      previous === "(" ||
      (token === "(" && !spaced);
    text += (joined ? "" : " ") + token;
  }
  return text;
}

/**
 * Ranges worth comparing in one value: each call of a function that states a value, has a
 * number and reaches `MIN_STYLE_SIZE`, and the whole value when it holds such a call.
 * @param tokens The value's tokens.
 * @returns Token ranges, outermost first.
 */
function candidates(tokens: readonly Token[]): [number, number][] {
  const calls: [number, number][] = [];
  for (let index = 0; index + 1 < tokens.length; index += 1) {
    const name = tokens[index]?.text ?? "";
    const open = tokens[index + 1];
    if (open?.text !== "(" || open.spaced || !/^-?[A-Za-z]/u.test(name)) {
      continue;
    }
    let depth = 0;
    let end = index + 1;
    for (; end < tokens.length; end += 1) {
      const text = tokens[end]?.text;
      depth += text === "(" ? 1 : text === ")" ? -1 : 0;
      if (depth === 0) {
        break;
      }
    }
    if (!NAMING_FUNCTIONS.has(name.toLowerCase())) {
      calls.push([index, Math.min(end + 1, tokens.length)]);
    }
  }
  const isCompared = ([from, to]: [number, number]): boolean => {
    const part = tokens.slice(from, to);
    return (
      part.some(({ isNumber }) => isNumber) &&
      part.reduce((sum, { weight }) => sum + weight, 0) >= MIN_STYLE_SIZE
    );
  };
  const compared = calls.filter(range => isCompared(range));
  return compared.length > 0 ? [[0, tokens.length], ...compared] : [];
}

/**
 * Whether a value reads a custom property through `var()`.
 * @param tokens The value's tokens.
 * @returns True when it calls `var`.
 */
function readsVar(tokens: readonly Token[]): boolean {
  return tokens.some(
    (token, index) => token.text.toLowerCase() === "var" && tokens[index + 1]?.text === "("
  );
}

/**
 * How code refers to a property that holds a value. A custom property takes the `var()` in its
 * value from where it is declared, so it cannot name a value that reads one: on `:root` it
 * would ignore a token that a component scope sets again. A `$variable` can, since Sass
 * substitutes it at each use.
 * @param property A declaration's property.
 * @param reads Whether the value reads `var()`.
 * @returns `$name`, `var(--name)`, or undefined for a CSS property.
 */
function variableName(property: string, reads: boolean): string | undefined {
  if (property.startsWith("$")) {
    return property;
  }
  return property.startsWith("--") && !reads ? `var(${property})` : undefined;
}

/**
 * The MNT306 message for a value no name holds.
 * @param text The value as written.
 * @param count How many times it is written.
 * @param file The style sheet of the copy reported.
 * @returns The message.
 */
function unnamedMessage(text: string, count: number, file: string): string {
  const head = `"${text}" is written ${count} times in style files; `;
  if (!readsVar(tokenize(text))) {
    return (
      `${head}name it once, as a $variable or a custom property the style lint accepts, ` +
      "and use the name"
    );
  }
  const reason = "a custom property would take its var() from where the property is declared";
  return file.endsWith(".scss")
    ? `${head}name it once as a $variable and use the name (${reason})`
    : `${head}${reason}, so name it only when every copy is in that scope; ` +
        "otherwise say why in a noqa";
}

/**
 * Our noqa comments in a style sheet: accepted at the end of a line with code, as the first
 * thing in the comment; elsewhere they are MNT004.
 * @param file The style sheet.
 * @param comments Its comments.
 * @returns Noqa records.
 */
function noqaRecords(file: string, comments: readonly StyleComment[]): NoqaRecord[] {
  return comments.flatMap(({ text, line, trailing }) =>
    [...text.matchAll(NOQA)].flatMap((match): NoqaRecord[] => {
      const codes = noqaCodes(match);
      if (codes.length === 0) {
        return [];
      }
      const opens = text.slice(0, match.index).trim() === "";
      return [{ kind: "noqa", file, line, codes, misplaced: !(trailing && opens) }];
    })
  );
}

/**
 * MNT308: Sass copies a custom property's value as written and evaluates only `#{}` in it, so
 * a `$variable` there reaches the CSS as its own name.
 * @param sheet An SCSS sheet.
 * @returns A finding for each custom property that holds a variable outside `#{}`.
 */
function sassInCustomProperties(sheet: Sheet): EngineFinding[] {
  const { file, declarations } = sheet;
  return declarations.flatMap(({ property, value, span }): EngineFinding[] => {
    if (!property.startsWith("--")) {
      return [];
    }
    const tokens = tokenize(value);
    const names = new Set(
      tokens.flatMap(({ text, spaced }, index) => {
        if (!text.startsWith("$")) {
          return [];
        }
        const [module, dot] = [tokens[index - 2], tokens[index - 1]];
        const isMember =
          dot?.text === "." &&
          !dot.spaced &&
          !spaced &&
          /^[A-Za-z_][\w-]*$/u.test(module?.text ?? "");
        return [isMember ? `${module?.text ?? ""}.${text}` : text];
      })
    );
    if (names.size === 0) {
      return [];
    }
    const held = [...names].map(name => `"${name}"`).join(", ");
    const fixed = [...names].map(name => `#{${name}}`).join(", ");
    return [
      {
        kind: "finding",
        file,
        line: span[0],
        span,
        code: "MNT308",
        message:
          `${property} gets ${held} as text: Sass evaluates only #{} in a custom property; ` +
          `write ${fixed}`,
      },
    ];
  });
}

/**
 * MNT306: a value stated in two or more places of the repository's style sheets. When a
 * `$variable` or custom property holds it as its whole value, the other copies are told to use
 * that name; otherwise every copy is reported. A reported value covers the smaller ones
 * inside it.
 * @param sheets The style sheets.
 * @returns Findings.
 */
function duplicateCssValues(sheets: readonly Sheet[]): EngineFinding[] {
  const groups = new Map<string, Copy[]>();
  let declarationIndex = 0;
  for (const { file, declarations } of sheets) {
    for (const { property, value, span } of declarations) {
      const tokens = tokenize(value);
      const seen = new Set<string>();
      for (const range of candidates(tokens)) {
        const text = textOf(tokens, ...range);
        if (seen.has(text)) {
          continue;
        }
        seen.add(text);
        const whole = range[0] === 0 && range[1] === tokens.length;
        const name = whole ? variableName(property, readsVar(tokens)) : undefined;
        groups.set(text, [
          ...(groups.get(text) ?? []),
          { file, span, name, range, declaration: declarationIndex },
        ]);
      }
      declarationIndex += 1;
    }
  }
  const repeated = [...groups].filter(([, copies]) => copies.length > 1);
  const covering = repeated.flatMap(([, copies]) => copies);
  return repeated.flatMap(([text, copies]) => {
    const owner = copies
      .filter(({ name }) => name !== undefined)
      .toSorted(
        (first, second) => compare(first.file, second.file) || first.span[0] - second.span[0]
      )
      .at(0);
    return copies
      .filter(
        copy =>
          copy !== owner &&
          !covering.some(
            other =>
              other !== copy &&
              other.declaration === copy.declaration &&
              other.range[0] <= copy.range[0] &&
              other.range[1] >= copy.range[1] &&
              other.range[1] - other.range[0] > copy.range[1] - copy.range[0]
          )
      )
      .map(({ file, span }) => ({
        kind: "finding" as const,
        file,
        line: span[0],
        span,
        code: "MNT306" as const,
        message:
          owner?.name === undefined
            ? unnamedMessage(text, copies.length, file)
            : `"${text}" copies ${owner.name} (${owner.file}:${owner.span[0]}); use the name`,
      }));
  });
}

/**
 * Reads the repository's style sheets for MNT306 and MNT308.
 * @param root Repository root.
 * @param files Checked files that are not tests.
 * @returns Findings of both rules, and the noqa comments of the style sheets.
 */
export async function checkStyles(
  root: string,
  files: readonly string[]
): Promise<{ findings: EngineFinding[]; noqa: NoqaRecord[] }> {
  const sheets = await Promise.all(
    files
      .filter(file => STYLE.test(file))
      .map(async (file): Promise<Sheet> => {
        const scanner = new Scanner(
          await Bun.file(node_path.join(root, file)).text(),
          file.endsWith(".scss")
        );
        scanner.run();
        return { file, declarations: scanner.declarations, comments: scanner.comments };
      })
  );
  return {
    findings: [
      ...duplicateCssValues(sheets),
      ...sheets
        .filter(({ file }) => file.endsWith(".scss"))
        .flatMap(sheet => sassInCustomProperties(sheet)),
    ],
    noqa: sheets.flatMap(({ file, comments }) => noqaRecords(file, comments)),
  };
}
