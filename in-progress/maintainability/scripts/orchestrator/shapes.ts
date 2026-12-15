import {
  type EngineFinding,
  KEY_REF,
  LITERAL_END,
  LITERAL_START,
  MIN_SHAPE_SIZE,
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
      // Two that each hand all their own values to one call share only that call's form.
      const others = group
        .filter(other => {
          const differ = differences(other.values).length;
          return (
            other.record.name !== record.name &&
            differ > 0 &&
            !(record.forwards && other.record.forwards && differ === values.length)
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
    `${languageOf(record.file)}\0${isTest(record.file)}\0${Bun.hash(shape)}`;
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
  const paired = new Set([...whole.paired, ...variants]);
  // Only compare the conversion when the whole declaration wasn't already reported.
  const conversions = new Map<string, ShapeSite[]>();
  for (const record of byKey.values()) {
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
  return [...whole.pairs, ...variantFindings, ...inlined];
}
