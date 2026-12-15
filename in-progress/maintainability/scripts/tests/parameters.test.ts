import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

const FIXED =
  "when one must change with the other, keep one and call it with those values; otherwise " +
  "say in a noqa how they differ.";

describe("MNT304 functions that fix some of another's parameters", () => {
  test("a function that has values where another takes parameters fails, naming both", async () => {
    const repo = await makeRepo({
      "src/config.ts": [
        "export const fooConfig = (features: Partial<Features> = {}, beta = false): Config => ({",
        "  features: { limit: 64, login: true, signup: true, ...features },",
        "  logo: null,",
        '  name: "Foo",',
        "  beta,",
        "});",
      ].join("\n"),
      "src/defaults.ts": [
        "export const barConfig = (overrides: Partial<Features> = {}): Config => ({",
        "  features: { limit: 64, login: true, signup: true, ...overrides },",
        "  logo: null,",
        '  name: "Foo",',
        "  beta: false,",
        "});",
      ].join("\n"),
      "src/upsert.ts": [
        "export async function upsertFoo(session: Session, ownerId: string, kind: Kind, name: string, now: Date) {",
        "  let row = await session.scalar(selectFoo, { kind, owner: ownerId });",
        "  if (row === undefined) {",
        "    row = new Foo({ createdAt: now, kind, name, ownerId });",
        "    session.add(row);",
        "  }",
        "  row.kind = kind;",
        "  row.name = name;",
        "  row.updatedAt = now;",
        "  return row;",
        "}",
      ].join("\n"),
      "src/local.ts": [
        'import { Kind } from "./kinds.ts";',
        'const FOO_NAME = "Foo";',
        "export async function upsertLocalFoo(session: Session, ownerId: string, now: Date) {",
        "  let row = await session.scalar(selectFoo, { kind: Kind.Local, owner: ownerId });",
        "  if (row === undefined) {",
        "    row = new Foo({ createdAt: now, kind: Kind.Local, name: FOO_NAME, ownerId });",
        "    session.add(row);",
        "  }",
        "  row.kind = Kind.Local;",
        "  row.name = FOO_NAME;",
        "  row.updatedAt = now;",
        "  return row;",
        "}",
      ].join("\n"),
      "src/kinds.ts": 'export enum Kind { Local = "local" }',
      "src/ranges.ts": [
        "export function fooRange(start: number, label: string) {",
        "  const end = start + 100;",
        "  return { end, label: label.trim(), size: end - start, start };",
        "}",
        "export function barRange(start: number, step: number) {",
        "  const end = start + step;",
        '  return { end, label: "bar".trim(), size: end - start, start };',
        "}",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ path, line, message }) => [path, line, message])).toEqual([
      [
        "src/config.ts",
        1,
        `fooConfig matches barConfig (src/defaults.ts:1), which has false in place of beta; ${FIXED}`,
      ],
      [
        "src/defaults.ts",
        1,
        `barConfig matches fooConfig (src/config.ts:1), which takes beta in place of false; ${FIXED}`,
      ],
      [
        "src/local.ts",
        3,
        "upsertLocalFoo matches upsertFoo (src/upsert.ts:1), which takes kind, name in place " +
          `of Kind.Local, FOO_NAME; ${FIXED}`,
      ],
      [
        "src/ranges.ts",
        1,
        "fooRange matches barRange (src/ranges.ts:5), which takes step in place of 100 and " +
          `has "bar" in place of label; ${FIXED}`,
      ],
      [
        "src/ranges.ts",
        5,
        'barRange matches fooRange (src/ranges.ts:1), which takes label in place of "bar" and ' +
          `has 100 in place of step; ${FIXED}`,
      ],
      [
        "src/upsert.ts",
        1,
        "upsertFoo matches upsertLocalFoo (src/local.ts:3), which has Kind.Local, FOO_NAME in " +
          `place of kind, name; ${FIXED}`,
      ],
    ]);
  });

  test("one call each, or a parameter read where the other has two different values, passes", async () => {
    const repo = await makeRepo({
      "src/requests.ts": [
        'const HERE = "here";',
        "export const getFooIn = (id: string, scope: string) =>",
        "  request(`/foo/${id}`, { retries: 3, scope, timeout: 100 });",
        "export const getFooHere = (id: string) =>",
        "  request(`/foo/${id}`, { retries: 3, scope: HERE, timeout: 100 });",
        "export function scale(value: number, factor: number) {",
        "  const scaled = value * factor;",
        "  return scaled > factor ? scaled - factor : scaled + value;",
        "}",
        "export function scaleTen(value: number) {",
        "  const scaled = value * 10;",
        "  return scaled > value ? scaled - 10 : scaled + value;",
        "}",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([]);
  });
});

describe("MNT304 functions that fix some of another's parameters (python)", () => {
  test("a function that has values where another takes parameters fails, naming both (python)", async () => {
    const repo = await makeRepo({
      "app/seed.py": [
        "async def upsert_foo(session, *, owner_id, kind, name, now):",
        '    """Create or refresh one foo."""',
        '    row = await session.scalar(select_foo, {"kind": kind, "owner": owner_id})',
        "    if row is None:",
        "        row = Foo(id=uuid7(), owner_id=owner_id, kind=kind, name=name, created_at=now)",
        "        session.add(row)",
        "    row.kind = kind",
        "    row.name = name",
        "    row.updated_at = now",
        "    return row",
        "",
      ].join("\n"),
      "app/local.py": [
        "from app.kinds import Kind",
        'FOO_NAME = "Foo"',
        "async def upsert_local_foo(session, *, owner_id, now):",
        '    row = await session.scalar(select_foo, {"kind": Kind.LOCAL, "owner": owner_id})',
        "    if row is None:",
        "        row = Foo(id=uuid7(), owner_id=owner_id, kind=Kind.LOCAL, name=FOO_NAME, created_at=now)",
        "        session.add(row)",
        "    row.kind = Kind.LOCAL",
        "    row.name = FOO_NAME",
        "    row.updated_at = now",
        "    return row",
        "",
      ].join("\n"),
      "app/kinds.py": 'import enum\nclass Kind(enum.StrEnum):\n    LOCAL = "local"\n',
      "app/scale.py": [
        "def scale(value, factor):",
        "    scaled = value * factor",
        "    return scaled - factor if scaled > factor else scaled + value",
        "def scale_ten(value):",
        "    scaled = value * 10",
        "    return scaled - 10 if scaled > value else scaled + value",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings.map(({ path, line, message }) => [path, line, message])).toEqual([
      [
        "app/local.py",
        3,
        "upsert_local_foo matches upsert_foo (app/seed.py:1), which takes kind, name in place " +
          `of Kind.LOCAL, FOO_NAME; ${FIXED}`,
      ],
      [
        "app/seed.py",
        1,
        "upsert_foo matches upsert_local_foo (app/local.py:3), which has Kind.LOCAL, FOO_NAME " +
          `in place of kind, name; ${FIXED}`,
      ],
    ]);
  });
});
