import { afterEach, describe, expect, test } from "bun:test";
import node_path from "node:path";

// oxlint-disable-next-line import/no-relative-parent-imports -- the table the docs describe
import { CODE_SPECS } from "../orchestrator/codes.ts";
import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

const REFERENCES = node_path.join(import.meta.dir, "..", "..", "references");
const TOML_BLOCK = /^```toml\n(?<body>[\s\S]*?)^```$/gmu;
/** A row of a code table in `codes.md`: `| MNT001 | unused-noqa | ...`. */
const CODE_ROW = /^\| (?<code>MNT\d{3}) \| (?<name>[a-z-]+) \|/gmu;

interface Example {
  name: string;
  body: string;
}

async function configExamples(): Promise<Example[]> {
  const docs = await Array.fromAsync(new Bun.Glob("**/*.md").scan({ cwd: REFERENCES }));
  const perDoc = await Promise.all(
    docs.toSorted().map(async doc => {
      const text = await Bun.file(node_path.join(REFERENCES, doc)).text();
      return [...text.matchAll(TOML_BLOCK)].map((match, index) => ({
        name: `${doc} #${index + 1}`,
        body: match.groups?.body ?? "",
      }));
    })
  );
  return perDoc.flat();
}

async function configErrors({ name, body }: Example): Promise<[string, string[]]> {
  const repo = await makeRepo({ ".maintainability.toml": body });
  const { findings } = await runCheck(repo);
  // An example names its own repository's files, so in an empty repository its globs match
  // nothing; every other MNT002 means the example is wrong.
  const errors = findings
    .filter(finding => finding.code === "MNT002" && !finding.message.endsWith("matches no file"))
    .map(finding => finding.message);
  return [name, errors];
}

describe("rule codes in the references", () => {
  test("codes.md lists every code once, under the name codes.ts gives it", async () => {
    const text = await Bun.file(node_path.join(REFERENCES, "codes.md")).text();

    const rows = [...text.matchAll(CODE_ROW)].map(match => [
      match.groups?.code,
      match.groups?.name,
    ]);

    expect(rows).toEqual(Object.entries(CODE_SPECS).map(([code, { name }]) => [code, name]));
  });
});

describe("config examples in the references", () => {
  test("every toml example is a config check.ts accepts", async () => {
    const examples = await configExamples();

    const results = await Promise.all(examples.map(async example => configErrors(example)));

    expect(examples.length).toBeGreaterThan(0);
    expect(Object.fromEntries(results.filter(([, errors]) => errors.length > 0))).toEqual({});
  });
});
