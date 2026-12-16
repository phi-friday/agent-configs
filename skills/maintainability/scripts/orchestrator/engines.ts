import { type Code, isCode } from "./codes.ts";
import { isStringList, isStringPairs, isTable } from "./parsed.ts";

/** A rule result an engine judged by itself. */
export interface EngineFinding {
  kind: "finding";
  file: string;
  line: number;
  span: [number, number];
  /** Lines of the whole definition the finding is about, for `--base`; else the span. */
  extent?: [number, number];
  code: Code;
  message: string;
}

/** A noqa comment naming MNT codes, for the orchestrator to match against findings. */
export interface NoqaRecord {
  kind: "noqa";
  file: string;
  line: number;
  codes: string[];
  /** `noqa.md` does not accept its position: it suppresses nothing and is MNT004. */
  misplaced: boolean;
}

/** The rules that read imports; the engines record imports only when one of them is on. */
export const IMPORT_CODES: readonly string[] = ["MNT105", "MNT201", "MNT301", "MNT702"];

/** An import that resolves to a repository file (`IMPORT_CODES`). */
export interface ImportRecord {
  kind: "import";
  file: string;
  line: number;
  span: [number, number];
  /** Dotted module name or specifier, as written. */
  module: string;
  /** The repository file it resolves to. */
  target: string;
  /**
   * The names it takes from the target, `default` for a default import; null when it may
   * use any (a namespace or module import, `export *`, a dynamic import).
   */
  names: string[] | null;
}

/** A static JS/TS import specifier, not yet resolved; the orchestrator resolves it. */
export interface SpecifierRecord {
  kind: "specifier";
  file: string;
  line: number;
  span: [number, number];
  /** The specifier, as written. */
  module: string;
  /** As for `ImportRecord`. */
  names: string[] | null;
}

/** A name a module exports (MNT702): TS `export`, Python `__all__` or a public name. */
export interface ExportRecord {
  kind: "export";
  file: string;
  line: number;
  span: [number, number];
  name: string;
}

/** A module-level name; MNT301 is judged from these across the files of one language. */
export interface DeclarationRecord {
  kind: "declaration";
  file: string;
  line: number;
  span: [number, number];
  /** Lines of the whole statement, body included, for `--base`. */
  extent: [number, number];
  name: string;
  /**
   * A function, class, type, interface or enum, or a binding to a function value. These, and
   * constants and PascalCase names, must have one owning module (the orchestrator decides);
   * any declaration counts as the other module's.
   */
  definition: boolean;
}

/**
 * Shapes smaller than this are not compared: a literal, a bare alias or a one-call schema
 * (`z.string().min(1)`) says too little to be a copied policy. Size counts syntax nodes as
 * written, a literal as two (its value is the policy; see `literalSize`) and a name it refers
 * to as one. Engines record the sub-expressions of a shape from this size up.
 */
export const MIN_SHAPE_SIZE = 12;

/**
 * The size one literal adds to a shape: two, and a TS regex one more for each four characters
 * of its pattern. A pattern states its policy in its text, so one of 40 characters is compared
 * on its own; a string is not, since test data repeats ids, dates and URLs under many names.
 * @param text The literal as `parts` writes it: a regex as `/pattern/flags`, a string quoted.
 * @returns Its size.
 */
export function literalSize(text: string): number {
  return text.startsWith("/") ? 2 + Math.floor((text.lastIndexOf("/") - 1) / 4) : 2;
}

/**
 * Marks around each literal value in a shape's `parts`, so MNT304 can compare two functions
 * with their literal values left out. A literal that is structure (a key, a tested case, a
 * decorator argument) is written bare. JSON and Python's `repr` escape control characters, so
 * neither mark occurs inside a literal's text. The Python engine writes the same two.
 */
export const LITERAL_START = "\u0001";
export const LITERAL_END = "\u0002";

/**
 * Marks in a compared function's shape around each read of its own parameters, and around each
 * fixed value it reads: a module-level or global name, or a property or template of them
 * (`Kind.Foo`, `${ROOT}/foo`), but not a callee (`Kind.parse` in `Kind.parse(x)`) or a key
 * (`isKey`). With these and the literal values left out, MNT304 finds a function that has
 * values where another takes parameters. Each mark wraps the text as written, so removing the
 * marks gives the shape every other comparison reads. The Python engine writes the same four.
 */
export const PARAMETER_START = "\u0003";
export const PARAMETER_END = "\u0004";
export const FIXED_START = "\u0005";
export const FIXED_END = "\u0006";

/**
 * The start of a ref's name where the name is structure, as a bare literal is: a key
 * (`{ [FOO]: x }`, `row[FOO]`), a case (`state === FOO`) or what it returns, or a name a
 * Python decorator reads. Its value is written in without literal marks, so `{ [FOO]: x }`
 * reads as `{ foo: x }` when `FOO` is `"foo"`.
 */
export const KEY_REF = "key:";

/**
 * What a module-level declaration is compared as: a constant's value, a function, or a TS type
 * alias or interface. TS keeps types and values in two namespaces, so a ref from a type to
 * a name reads that name's type.
 */
export type ShapeForm = "value" | "function" | "type";

/**
 * A sub-expression of a shape, from `MIN_SHAPE_SIZE` up, and the statement it sits in: MNT304
 * reports one that spells out another declaration's shape in place.
 */
export interface Subtree {
  /** TS string-to-string branches that pass other inputs through unchanged. */
  conversion?: string;
  /** Where it starts in `parts`: `[part, offset]`. */
  from: [number, number];
  /** Where it ends in `parts`, exclusive: `[part, offset]`. */
  to: [number, number];
  line: number;
  /** The span of the innermost statement around it, where its noqa goes. */
  span: [number, number];
  /** Every line of that statement, for `--base`. */
  extent: [number, number];
}

/**
 * A module-level constant, function, or TS type; MNT304 is judged from these across the files
 * of one language, after the orchestrator inlines the declarations each shape refers to.
 */
export interface ValueRecord {
  kind: "value";
  file: string;
  line: number;
  span: [number, number];
  /** Lines of the whole statement, for `--base`. */
  extent: [number, number];
  name: string;
  form: ShapeForm;
  /** Syntax nodes in the shape as written (see `MIN_SHAPE_SIZE`). */
  size: number;
  /**
   * The shape, split at each module-level name it refers to: one more than `refs`. Literal
   * values sit between `LITERAL_START` and `LITERAL_END`.
   */
  parts: string[];
  /**
   * Each name the shape refers to, as `[module, name]`. The module is empty for a name of the
   * same file; a repository file for Python; the specifier as written for a TS import. A TS
   * type's name is written `type:Name`, a name that is structure `key:Name` (`KEY_REF`).
   */
  refs: [string, string][];
  subtrees: Subtree[];
  /** A type guard: TS `value is T` or `asserts value is T`, Python `TypeIs` or `TypeGuard`. */
  guard: boolean;
  /**
   * A function without parameters whose whole body returns one plain expression: names,
   * literals and property reads, and calls (JSX elements too), templates, objects, arrays,
   * spreads or choices of them. It is data written as a function.
   */
  table: boolean;
  /** A function whose whole body is one call of plain parts, as for `table`: `click(screen.getByRole("button"))`. */
  forwards: boolean;
  /** Where a function's body is in `parts`, its parameters left out; null for a value or type. */
  body: { from: [number, number]; to: [number, number] } | null;
  /**
   * The name of each parameter a function's shape marks, by the number its marked text ends
   * in (`PARAMETER_START`).
   */
  parameters: Record<string, string>;
  /** The source text of each fixed value (`FIXED_START`), in the order written. */
  fixed: string[];
}

/** A module-level function; MNT305 is judged from these. */
export interface FunctionRecord {
  kind: "function";
  file: string;
  line: number;
  span: [number, number];
  /** Lines of the whole function, body included, for `--base`. */
  extent: [number, number];
  name: string;
}

/** A public class and its direct bases; MNT302 is judged from these. */
export interface ClassRecord {
  kind: "class";
  file: string;
  line: number;
  span: [number, number];
  /** Lines of the whole class, body included, for `--base`. */
  extent: [number, number];
  name: string;
  /** Names the bases resolve to through imports, else as written. */
  bases: string[];
}

/** A name that may be a banned API; MNT303 matches it against the config. */
export interface ApiRecord {
  kind: "api";
  file: string;
  line: number;
  span: [number, number];
  /** What the expression resolves to through imports, else as written. */
  name: string;
}

/** A call inside a function to a name that may be module-level only (MNT402). */
export interface CallRecord {
  kind: "call";
  file: string;
  line: number;
  span: [number, number];
  /** What the callee resolves to through imports, else as written. */
  name: string;
  /** The first positional argument when it is a string literal. */
  argument: string | null;
}

/** A call that sends an HTTP request to a path written as a literal (MNT307). */
export interface RequestRecord {
  kind: "request";
  file: string;
  line: number;
  span: [number, number];
  /** The method the call is named for: `get`, `post`, `put`, `patch` or `delete`. */
  method: string;
  /** The first argument, a string that starts with `/`. */
  path: string;
}

/** A module's distinct public names; MNT104 and MNT105 judge it when the module is new. */
export interface ModuleRecord {
  kind: "module";
  file: string;
  line: number;
  span: [number, number];
  names: string[];
}

/**
 * An assertion that a text is not shown (MNT701); the orchestrator reports it in a test when
 * no other place in the repository holds the text.
 */
export interface AbsenceRecord {
  kind: "absence";
  file: string;
  line: number;
  span: [number, number];
  /** The text, as the literal's value. */
  text: string;
}

/**
 * A path a Python test writes beside an assertion of a 404 response (MNT701); the
 * orchestrator reports it in a test when the change removed the route the path names.
 */
export interface NotFoundRecord {
  kind: "not-found";
  file: string;
  line: number;
  span: [number, number];
  /** The string, or an f-string with `{}` for each substitution; it starts with `/`. */
  path: string;
}

/** A class declaring `__tablename__`; MNT601 reports it when the table is new. */
export interface TableRecord {
  kind: "table";
  file: string;
  line: number;
  span: [number, number];
  name: string;
  /** The `__tablename__` value, as written. */
  table: string;
  /** Line of the `__tablename__` statement. */
  at: number;
}

/** An Alembic revision module; MNT603 counts the new ones. */
export interface RevisionRecord {
  kind: "revision";
  file: string;
  /** The `revision = ...` statement. */
  line: number;
  span: [number, number];
}

/** A `Mapped[...]` attribute of a table class; MNT602 reports it when nothing reads it. */
export interface ColumnRecord {
  kind: "column";
  file: string;
  line: number;
  span: [number, number];
  name: string;
  /** `Class.attribute`. */
  label: string;
}

/** Attribute names one Python file reads (MNT602). */
export interface ReadsRecord {
  kind: "reads";
  file: string;
  names: string[];
  /** Reads through `self` or `cls`. */
  own: string[];
}

export type EngineRecord =
  | EngineFinding
  | NoqaRecord
  | ImportRecord
  | SpecifierRecord
  | ExportRecord
  | DeclarationRecord
  | ValueRecord
  | ClassRecord
  | FunctionRecord
  | ApiRecord
  | CallRecord
  | RequestRecord
  | ModuleRecord
  | AbsenceRecord
  | NotFoundRecord
  | TableRecord
  | RevisionRecord
  | ColumnRecord
  | ReadsRecord;

/** An engine's records, by kind. */
export interface Facts {
  findings: EngineFinding[];
  noqa: NoqaRecord[];
  imports: ImportRecord[];
  specifiers: SpecifierRecord[];
  exports: ExportRecord[];
  declarations: DeclarationRecord[];
  values: ValueRecord[];
  classes: ClassRecord[];
  functions: FunctionRecord[];
  apis: ApiRecord[];
  calls: CallRecord[];
  requests: RequestRecord[];
  modules: ModuleRecord[];
  absences: AbsenceRecord[];
  notFound: NotFoundRecord[];
  tables: TableRecord[];
  revisions: RevisionRecord[];
  columns: ColumnRecord[];
  reads: ReadsRecord[];
}

/**
 * Sorts an engine's records by kind.
 * @param records The engine's output.
 * @returns The records, by kind.
 */
export function groupRecords(records: readonly EngineRecord[]): Facts {
  const of = <Kind extends EngineRecord["kind"]>(
    kind: Kind
  ): Extract<EngineRecord, { kind: Kind }>[] =>
    records.filter(
      (record): record is Extract<EngineRecord, { kind: Kind }> => record.kind === kind
    );
  return {
    findings: of("finding"),
    noqa: of("noqa"),
    imports: of("import"),
    specifiers: of("specifier"),
    exports: of("export"),
    declarations: of("declaration"),
    values: of("value"),
    classes: of("class"),
    functions: of("function"),
    apis: of("api"),
    calls: of("call"),
    requests: of("request"),
    modules: of("module"),
    absences: of("absence"),
    notFound: of("not-found"),
    tables: of("table"),
    revisions: of("revision"),
    columns: of("column"),
    reads: of("reads"),
  };
}

type Check = (value: unknown) => boolean;

const isString: Check = value => typeof value === "string";
const isNumber: Check = value => typeof value === "number";
const isSpan: Check = value =>
  Array.isArray(value) && value.length === 2 && value.every(item => isNumber(item));
const isBoolean: Check = value => typeof value === "boolean";
const isNullableString: Check = value => value === null || isString(value);
const isNullableStringList: Check = value => value === null || isStringList(value);
const isOptionalSpan: Check = value => value === undefined || isSpan(value);
const LOCATED = { file: isString, line: isNumber };
const isForm: Check = value => value === "value" || value === "function" || value === "type";
const isSubtree: Check = value =>
  isTable(value) &&
  (value.conversion === undefined || isString(value.conversion)) &&
  isSpan(value.from) &&
  isSpan(value.to) &&
  isNumber(value.line) &&
  isSpan(value.span) &&
  isSpan(value.extent);
const isSubtrees: Check = value => Array.isArray(value) && value.every(item => isSubtree(item));
const isBody: Check = value =>
  value === null || (isTable(value) && isSpan(value.from) && isSpan(value.to));
const isNames: Check = value =>
  isTable(value) && Object.values(value).every(item => isString(item));

const isCodeValue: Check = value => typeof value === "string" && isCode(value);

type RecordKind = EngineRecord["kind"];

/** A check for every field of every record kind, optional ones included. */
type Fields = {
  readonly [K in RecordKind]: Readonly<
    Record<Exclude<keyof Extract<EngineRecord, { kind: K }>, "kind">, Check>
  >;
};

/** The fields each record kind must carry; extra fields are ignored. */
const FIELDS: Fields = {
  finding: {
    ...LOCATED,
    span: isSpan,
    extent: isOptionalSpan,
    code: isCodeValue,
    message: isString,
  },
  noqa: { ...LOCATED, codes: isStringList, misplaced: isBoolean },
  import: {
    ...LOCATED,
    span: isSpan,
    module: isString,
    target: isString,
    names: isNullableStringList,
  },
  specifier: { ...LOCATED, span: isSpan, module: isString, names: isNullableStringList },
  export: { ...LOCATED, span: isSpan, name: isString },
  declaration: { ...LOCATED, span: isSpan, extent: isSpan, name: isString, definition: isBoolean },
  value: {
    ...LOCATED,
    span: isSpan,
    extent: isSpan,
    name: isString,
    form: isForm,
    size: isNumber,
    parts: isStringList,
    refs: isStringPairs,
    subtrees: isSubtrees,
    guard: isBoolean,
    table: isBoolean,
    forwards: isBoolean,
    body: isBody,
    parameters: isNames,
    fixed: isStringList,
  },
  class: { ...LOCATED, span: isSpan, extent: isSpan, name: isString, bases: isStringList },
  function: { ...LOCATED, span: isSpan, extent: isSpan, name: isString },
  api: { ...LOCATED, span: isSpan, name: isString },
  call: { ...LOCATED, span: isSpan, name: isString, argument: isNullableString },
  request: { ...LOCATED, span: isSpan, method: isString, path: isString },
  module: { ...LOCATED, span: isSpan, names: isStringList },
  absence: { ...LOCATED, span: isSpan, text: isString },
  "not-found": { ...LOCATED, span: isSpan, path: isString },
  table: { ...LOCATED, span: isSpan, name: isString, table: isString, at: isNumber },
  revision: { ...LOCATED, span: isSpan },
  column: { ...LOCATED, span: isSpan, name: isString, label: isString },
  reads: { file: isString, names: isStringList, own: isStringList },
};

function isKind(value: unknown): value is RecordKind {
  return typeof value === "string" && Object.hasOwn(FIELDS, value);
}

function isRecord(value: unknown): value is EngineRecord {
  if (!isTable(value)) {
    return false;
  }
  const { kind } = value;
  return isKind(kind) && Object.entries(FIELDS[kind]).every(([name, check]) => check(value[name]));
}

/**
 * Parses an engine's JSON Lines output.
 * @param text Engine output, one record per line.
 * @param engine Engine name, for errors.
 * @returns The records.
 * @throws {Error} When a line is not a record this orchestrator understands.
 */
export function parseRecords(text: string, engine: string): EngineRecord[] {
  return text
    .split("\n")
    .filter(line => line !== "")
    .map(line => {
      const value: unknown = JSON.parse(line);
      if (!isRecord(value)) {
        throw new Error(`${engine} printed an unknown record: ${line}`);
      }
      return value;
    });
}
