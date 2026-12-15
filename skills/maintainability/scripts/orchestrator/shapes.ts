import {
  type EngineFinding,
  FIXED_END,
  FIXED_START,
  KEY_REF,
  LITERAL_END,
  LITERAL_START,
  MIN_SHAPE_SIZE,
  PARAMETER_END,
  PARAMETER_START,
  type Subtree,
  type ValueRecord,
} from "./engines.ts";
import { byPlace } from "./files.ts";
import { languageOf } from "./layout.ts";
import { isTestModule } from "./settings.ts";

/**
 * Where a shape's ref points, as a `file\0name` key; undefined for a package's name.
 * @param record The record whose shape holds the ref.
 * @param module The ref's module: empty for the same file, else a file or a TS specifier.
 * @param name The ref's name.
 * @param targets Repository file of each TS `file\0specifier`.
 * @returns The key.
 */
function refKey(
  record: ValueRecord,
  module: string,
  name: string,
  targets: ReadonlyMap<string, string>
): string | undefined {
  if (module === "") {
    return `${record.file}\0${name}`;
  }
  const file =
    languageOf(record.file) === "python" ? module : targets.get(`${record.file}\0${module}`);
  return file === undefined ? undefined : `${file}\0${name}`;
}

/**
 * The key other shapes reach a record by: a TS type is in the type namespace (`type:Name`).
 * @param record A record.
 * @returns The key.
 */
function ownKey(record: ValueRecord): string {
  return `${record.file}\0${record.form === "type" ? "type:" : ""}${record.name}`;
}

type ShapeSite = Pick<ValueRecord, "file" | "name" | "line">;

/** One literal value in a shape, marks included. */
const LITERAL = new RegExp(`${LITERAL_START}[^${LITERAL_END}]*${LITERAL_END}`, "gu");
/** A literal value that is text: JSON and Python `repr` quote strings, and `repr` bytes too. */
const TEXT = /^b?["']/u;
/** Marks only `fixedParameters` reads; every other comparison drops them. */
const FIXED_PARAMETER_MARKS = new RegExp(
  `[${PARAMETER_START}${PARAMETER_END}${FIXED_START}${FIXED_END}]`,
  "gu"
);
/** A parameter read, a fixed value or a literal value, each with its marks. */
const HOLE = new RegExp(
  `${PARAMETER_START}([^${PARAMETER_END}]*)${PARAMETER_END}|` +
    `${FIXED_START}([^${FIXED_END}]*)${FIXED_END}|` +
    `${LITERAL_START}([^${LITERAL_END}]*)${LITERAL_END}`,
  "gu"
);
/** What `HOLE` leaves in place of each hole. */
const HOLE_TEXT = "\u0007";

function shapeLocation(record: ShapeSite): string {
  return `${record.name} (${record.file}:${record.line})`;
}

/**
 * Whether one `[part, offset]` position comes before another.
 * @param first A position.
 * @param second Another.
 * @returns True when `first` is earlier.
 */
function before(first: [number, number], second: [number, number]): boolean {
  return first[0] < second[0] || (first[0] === second[0] && first[1] < second[1]);
}

/**
 * Report only the outermost match, and once per shape per statement.
 * @param record Declaration containing the candidate copies.
 * @param matches Whole declarations matching a sub-expression.
 * @returns One finding for each distinct copy.
 */
function inlineCopies(
  record: ValueRecord,
  matches: (subtree: Subtree) => readonly ShapeSite[]
): EngineFinding[] {
  const subtrees = record.subtrees.toSorted(
    (first, second) =>
      (before(first.from, second.from) ? -1 : before(second.from, first.from) ? 1 : 0) ||
      (before(second.to, first.to) ? -1 : before(first.to, second.to) ? 1 : 0)
  );
  const copies: Subtree[] = [];
  const reported = new Set<string>();
  return subtrees.flatMap((subtree): EngineFinding[] => {
    if (copies.some(outer => !before(subtree.from, outer.from) && !before(outer.to, subtree.to))) {
      return [];
    }
    const others = matches(subtree)
      .filter(other => other.file !== record.file || other.name !== record.name)
      .toSorted(byPlace)
      .map(other => shapeLocation(other));
    if (others.length === 0) {
      return [];
    }
    copies.push(subtree);
    // Two copies of one shape in one statement are one finding: one noqa covers both.
    const key = `${subtree.span.join(":")}\0${others.join(", ")}`;
    if (reported.has(key)) {
      return [];
    }
    reported.add(key);
    return [
      {
        kind: "finding",
        file: record.file,
        line: subtree.line,
        span: subtree.span,
        extent: subtree.extent,
        code: "MNT304",
        message:
          subtree.conversion === undefined
            ? `${record.name} spells out the shape of ${others.join(", ")} in place; when they ` +
              "must change together, use that name; otherwise say in a noqa how they differ."
            : `${record.name} uses the same string conversion as ${others.join(", ")}; ` +
              "share the conversion if it is one policy, or say in a noqa how they differ.",
      },
    ];
  });
}

function wholeCopies(groups: ReadonlyMap<string, ValueRecord[]>): {
  paired: Set<ValueRecord>;
  pairs: EngineFinding[];
} {
  const advice =
    "when one must change with the other, keep one and import it; otherwise say in a noqa " +
    "how they differ.";
  const paired = new Set<ValueRecord>();
  const pairs = [...groups.values()].flatMap(group =>
    group.flatMap(record => {
      const others = group
        .filter(other => other.name !== record.name)
        .toSorted(byPlace)
        .map(other => shapeLocation(other));
      if (others.length > 0) {
        paired.add(record);
      }
      return others.length === 0
        ? []
        : [
            {
              kind: "finding" as const,
              file: record.file,
              line: record.line,
              span: record.span,
              extent: record.extent,
              code: "MNT304" as const,
              message: `${record.name} has the same shape as ${others.join(", ")}; ${advice}`,
            },
          ];
    })
  );
  return { paired, pairs };
}

/**
 * The size of a shape without its literal values, each of which counts two in `size`. A
 * function compared without its literal values must reach `MIN_SHAPE_SIZE` on what is left:
 * `["foo", "bar"].includes(value)` and a chain of string mappings are mostly their values.
 * @param record A record.
 * @returns The size of its structure.
 */
function structureSize(record: ValueRecord): number {
  const literals = record.parts.reduce(
    (count, part) => count + (part.match(LITERAL)?.length ?? 0),
    0
  );
  return record.size - 2 * literals;
}

/**
 * Functions that match once their literal values, the ones they read from constants included,
 * are left out, but not as written: one function could take those values as parameters.
 * Constants and types are not compared this way, since one table per mode or environment is
 * normal, and neither are the functions of test modules, whose cases differ in their inputs on
 * purpose (as for MNT104, MNT105 and MNT307); fixtures and helpers beside them are compared.
 * @param functions Each compared function and its shape, every ref inlined.
 * @param groupOf The group key of a shape: same language, both tests or neither.
 * @param paired Records already reported as whole copies; they are not reported again.
 * @returns The findings, and the records they report.
 */
function literalVariants(
  functions: readonly { record: ValueRecord; shape: string }[],
  groupOf: (record: ValueRecord, shape: string) => string,
  paired: ReadonlySet<ValueRecord>
): { variants: Set<ValueRecord>; findings: EngineFinding[] } {
  const groups = new Map<string, { record: ValueRecord; values: string[] }[]>();
  for (const { record, shape } of functions) {
    const key = groupOf(record, shape.replaceAll(LITERAL, LITERAL_START + LITERAL_END));
    const values = [...shape.matchAll(LITERAL)].map(([text]) => text.slice(1, -1));
    groups.set(key, [...(groups.get(key) ?? []), { record, values }]);
  }
  const advice =
    "when one must change with the other, keep one function and pass the values in; " +
    "otherwise say in a noqa how they differ.";
  const variants = new Set<ValueRecord>();
  const findings = [...groups.values()].flatMap(group =>
    group.flatMap(({ record, values }): EngineFinding[] => {
      if (paired.has(record)) {
        return [];
      }
      const differences = (other: string[]): number[] =>
        other.flatMap((value, index) => (value === values[index] ? [] : [index]));
      // Two functions that each make one call are two uses of what they call, not a copy, when
      // they share no value or pass different text (another address, label or message).
      const separateUses = (other: string[], differ: readonly number[]): boolean =>
        differ.length === values.length ||
        differ.some(index => TEXT.test(values[index] ?? "") || TEXT.test(other[index] ?? ""));
      const others = group
        .filter(other => {
          const differ = differences(other.values);
          return (
            other.record.name !== record.name &&
            differ.length > 0 &&
            !(record.forwards && other.record.forwards && separateUses(other.values, differ))
          );
        })
        .toSorted((first, second) => byPlace(first.record, second.record))
        .map(other => {
          const differ = differences(other.values);
          const theirs = differ.map(index => other.values[index]).join(", ");
          const mine = differ.map(index => values[index]).join(", ");
          return `${shapeLocation(other.record)} with ${theirs} instead of ${mine}`;
        });
      if (others.length === 0) {
        return [];
      }
      variants.add(record);
      return [
        {
          kind: "finding",
          file: record.file,
          line: record.line,
          span: record.span,
          extent: record.extent,
          code: "MNT304",
          message: `${record.name} matches ${others.join(" and ")}; ${advice}`,
        },
      ];
    })
  );
  return { variants, findings };
}

/**
 * Where each TS string conversion (`Subtree.conversion`) sits, by group. A declaration already
 * reported whole is left out.
 * @param records Every compared record.
 * @param paired Records already reported.
 * @param groupOf The group key of a conversion.
 * @returns The places of each conversion.
 */
function conversionSites(
  records: Iterable<ValueRecord>,
  paired: ReadonlySet<ValueRecord>,
  groupOf: (record: ValueRecord, shape: string) => string
): Map<string, ShapeSite[]> {
  const conversions = new Map<string, ShapeSite[]>();
  for (const record of records) {
    if (!paired.has(record)) {
      for (const { conversion, line } of record.subtrees) {
        if (conversion !== undefined) {
          const key = groupOf(record, conversion);
          conversions.set(key, [
            ...(conversions.get(key) ?? []),
            { file: record.file, name: record.name, line },
          ]);
        }
      }
    }
  }
  return conversions;
}

/** A parameter read, a fixed value or a literal value in a function's body. */
interface Hole {
  parameter: boolean;
  /** A parameter's number, or the value with its literal marks left out. */
  key: string;
  /** What a message names: the parameter's name, or the value as written. */
  shown: string;
}

/**
 * A function's body with each parameter read, fixed value and literal value cut out.
 * @param record A function record.
 * @param body Its body, every ref inlined.
 * @returns What is left, and what was cut out in order.
 */
function holesOf(record: ValueRecord, body: string): { skeleton: string; holes: Hole[] } {
  const [part, offset] = record.body?.from ?? [0, 0];
  const head = [...record.parts.slice(0, part), record.parts[part]?.slice(0, offset) ?? ""];
  // Fixed values in default parameter values come before the body's.
  let next = head.join("").split(FIXED_START).length - 1;
  const holes: Hole[] = [];
  const skeleton = body.replace(
    HOLE,
    (_match, parameter?: string, fixed?: string, literal = ""): string => {
      if (parameter !== undefined) {
        const key = parameter.slice(parameter.lastIndexOf(":") + 1);
        holes.push({ parameter: true, key, shown: record.parameters[key] ?? parameter });
      } else if (fixed === undefined) {
        holes.push({ parameter: false, key: literal, shown: literal });
      } else {
        const key = fixed.replaceAll(LITERAL_START, "").replaceAll(LITERAL_END, "");
        holes.push({ parameter: false, key, shown: record.fixed[next] ?? key });
        next += 1;
      }
      return HOLE_TEXT;
    }
  );
  return { skeleton, holes };
}

/**
 * Whether a parameter stands for the same thing of the other function each time it is read.
 * @param partners What each of this side's parameters stood for so far, by number.
 * @param own A hole of this side.
 * @param partner The other function's hole at the same place.
 * @returns False when a parameter stood for something else before.
 */
function standsForOne(partners: Map<string, Hole>, own: Hole, partner: Hole): boolean {
  if (!own.parameter) {
    return true;
  }
  const known = partners.get(own.key) ?? partner;
  partners.set(own.key, known);
  return known.parameter === partner.parameter && known.key === partner.key;
}

/**
 * A message clause such as `takes kind, name in place of Kind.Local, FOO_NAME`.
 * @param verb `takes` or `has`.
 * @param pairs The other function's and this one's text at each place, by parameter number.
 * @returns The clause, or none for no pairs.
 */
function inPlaceOf(verb: string, pairs: ReadonlyMap<string, [string, string]>): string[] {
  const side = (index: 0 | 1): string => [...pairs.values()].map(pair => pair[index]).join(", ");
  return pairs.size === 0 ? [] : [`${verb} ${side(0)} in place of ${side(1)}`];
}

/**
 * How another function of the same skeleton differs from this one: where one reads a parameter
 * and the other has a value. Every other value must be the same in both, and each parameter
 * must stand for one thing of the other's wherever it is read.
 * @param mine This function's holes.
 * @param theirs The other's, in the same order.
 * @returns The clause for the message; undefined when there is no such place, or the two
 *   differ in any other way.
 */
function fixedDifference(mine: readonly Hole[], theirs: readonly Hole[]): string | undefined {
  const mineTo = new Map<string, Hole>();
  const theirsTo = new Map<string, Hole>();
  const takes = new Map<string, [string, string]>();
  const has = new Map<string, [string, string]>();
  for (const [index, hole] of mine.entries()) {
    const other = theirs[index];
    if (
      other === undefined ||
      !standsForOne(mineTo, hole, other) ||
      !standsForOne(theirsTo, other, hole) ||
      (!hole.parameter && !other.parameter && hole.key !== other.key)
    ) {
      return undefined;
    }
    if (hole.parameter && !other.parameter) {
      has.set(hole.key, [other.shown, hole.shown]);
    } else if (other.parameter && !hole.parameter) {
      takes.set(other.key, [other.shown, hole.shown]);
    }
  }
  const clauses = [...inPlaceOf("takes", takes), ...inPlaceOf("has", has)];
  // With no such place, only the parameter lists differ. A Python handler's route and
  // dependencies live there, so two handlers with one body are still two endpoints.
  return clauses.length === 0 ? undefined : clauses.join(" and ");
}

/**
 * Functions whose bodies match once parameter reads, fixed values and literals are left out,
 * where one reads a parameter at a place the other has a value. Two that each make one call
 * (`forwards`) are skipped: each only passes its own values.
 * @param functions Each compared function and its body, every ref inlined.
 * @param groupOf The group key of a body without its holes.
 * @param paired Records already reported; they are not reported again.
 * @returns The findings, and the records they report.
 */
function fixedParameters(
  functions: readonly { record: ValueRecord; body: string }[],
  groupOf: (record: ValueRecord, skeleton: string) => string,
  paired: ReadonlySet<ValueRecord>
): { reported: Set<ValueRecord>; findings: EngineFinding[] } {
  const groups = new Map<string, { record: ValueRecord; holes: Hole[] }[]>();
  for (const { record, body } of functions) {
    const { skeleton, holes } = holesOf(record, body);
    const key = groupOf(record, skeleton);
    groups.set(key, [...(groups.get(key) ?? []), { record, holes }]);
  }
  const advice =
    "when one must change with the other, keep one and call it with those values; " +
    "otherwise say in a noqa how they differ.";
  const reported = new Set<ValueRecord>();
  const findings = [...groups.values()].flatMap(group =>
    group.flatMap(({ record, holes }): EngineFinding[] => {
      if (paired.has(record)) {
        return [];
      }
      const others = group
        .filter(other => other.record.name !== record.name)
        .filter(other => !(record.forwards && other.record.forwards))
        .toSorted((first, second) => byPlace(first.record, second.record))
        .flatMap(other => {
          const difference = fixedDifference(holes, other.holes);
          return difference === undefined
            ? []
            : [`${shapeLocation(other.record)}, which ${difference}`];
        });
      if (others.length === 0) {
        return [];
      }
      reported.add(record);
      return [
        {
          kind: "finding",
          file: record.file,
          line: record.line,
          span: record.span,
          extent: record.extent,
          code: "MNT304",
          message: `${record.name} matches ${others.join("; and ")}; ${advice}`,
        },
      ];
    })
  );
  return { reported, findings };
}

/**
 * MNT304: module-level constants, functions and TS types whose shapes are one once every
 * constant they refer to is inlined, and sub-expressions that spell out such a shape in
 * place. Test and production shapes are compared apart: a test that builds its own
 * expectation should not import the production value. A pair that MNT301 already reports
 * (one name) is left to it.
 * @param values Shape facts of both languages.
 * @param targets Repository file of each TS `file\0specifier` the shapes import from.
 * @param isTest Whether a file is a test.
 * @param isIgnored Whether `[duplicate-shape] ignore-names` matches a name: that declaration
 *   is not compared as a whole, though its sub-expressions still are.
 * @returns The findings.
 */
export function duplicateShapes(
  values: readonly ValueRecord[],
  targets: ReadonlyMap<string, string>,
  isTest: (file: string) => boolean,
  isIgnored: (name: string) => boolean
): EngineFinding[] {
  // noqa: MNT104, MNT105 -- one rule's judge (MNT304); run.ts calls each
  const byKey = new Map(values.map(record => [ownKey(record), record]));
  const expanded = new Map<string, string>();
  const inProgress = new Set<string>();
  // A ref's text: the shape of the declaration it names, written out, so a shape that names a
  // constant equals one that spells the constant's value in place.
  const inline = (record: ValueRecord, index: number): string => {
    const [module, written] = record.refs[index] ?? ["", ""];
    const key = written.startsWith(KEY_REF);
    const name = key ? written.slice(KEY_REF.length) : written;
    const target = refKey(record, module, name, targets);
    const value = target === undefined ? undefined : byKey.get(target);
    // A call to another function (or use of a different named type) is not a
    // copy of its body. Expanding those also grows with every path in the call graph.
    const text =
      target === undefined
        ? `${module}.${name}`
        : value?.form === "value" && !inProgress.has(target)
          ? expand(target, value)
          : `@${target}`;
    return key ? text.replaceAll(LITERAL_START, "").replaceAll(LITERAL_END, "") : text;
  };
  // The text of `parts` between two positions, with every ref inside written out.
  const between = (record: ValueRecord, from: [number, number], to: [number, number]): string => {
    let text = "";
    for (let part = from[0]; part <= to[0]; part += 1) {
      const piece = record.parts[part] ?? "";
      text += piece.slice(part === from[0] ? from[1] : 0, part === to[0] ? to[1] : piece.length);
      if (part < to[0]) {
        text += inline(record, part);
      }
    }
    return text;
  };
  const expand = (key: string, record: ValueRecord): string => {
    const known = expanded.get(key);
    if (known !== undefined) {
      return known;
    }
    inProgress.add(key);
    const last = record.parts.length - 1;
    const whole = between(record, [0, 0], [last, record.parts[last]?.length ?? 0]);
    inProgress.delete(key);
    expanded.set(key, whole);
    return whole;
  };
  const groupOf = (record: ValueRecord, shape: string): string =>
    `${languageOf(record.file)}\0${isTest(record.file)}\0${Bun.hash(shape.replaceAll(FIXED_PARAMETER_MARKS, ""))}`;
  const groups = new Map<string, ValueRecord[]>();
  const functions: { record: ValueRecord; shape: string }[] = [];
  for (const [key, record] of byKey) {
    if (record.size >= MIN_SHAPE_SIZE && !isIgnored(record.name)) {
      const shape = expand(key, record);
      const group = groupOf(record, shape);
      groups.set(group, [...(groups.get(group) ?? []), record]);
      // A type guard is for its type, which the shape leaves out (as for MNT401); a table is
      // compared as a constant is.
      if (
        record.form === "function" &&
        !record.guard &&
        !record.table &&
        structureSize(record) >= MIN_SHAPE_SIZE &&
        !(isTest(record.file) && isTestModule(record.file))
      ) {
        functions.push({ record, shape });
      }
    }
  }
  const whole = wholeCopies(groups);
  const { variants, findings: variantFindings } = literalVariants(functions, groupOf, whole.paired);
  const fixed = fixedParameters(
    functions.flatMap(({ record }) =>
      record.body === null
        ? []
        : [{ record, body: between(record, record.body.from, record.body.to) }]
    ),
    groupOf,
    new Set([...whole.paired, ...variants])
  );
  const paired = new Set([...whole.paired, ...variants, ...fixed.reported]);
  const conversions = conversionSites(byKey.values(), paired, groupOf);
  // Outermost first: a copy inside a reported copy is part of it, the whole shape included.
  const inlined = [...byKey.values()].flatMap(record => {
    if (paired.has(record)) {
      return [];
    }
    return inlineCopies(record, subtree =>
      subtree.conversion === undefined
        ? (groups.get(groupOf(record, between(record, subtree.from, subtree.to))) ?? [])
        : (conversions.get(groupOf(record, subtree.conversion)) ?? [])
    );
  });
  return [...whole.pairs, ...variantFindings, ...fixed.findings, ...inlined];
}
