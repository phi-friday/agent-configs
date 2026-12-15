import type { EngineFinding, RequestRecord } from "./engines.ts";
import { languageOf } from "./layout.ts";

/** `:id` and `{id}` stand for a value the caller fills in. */
const PLACEHOLDER = /[:{]/u;

/**
 * The endpoint a request names: its path without the query, when the path is an API's.
 * @param path The literal the request was sent to.
 * @returns The path, or undefined for one segment (`/health`) or a placeholder.
 */
function endpointOf(path: string): string | undefined {
  const [bare = ""] = path.split(/[?#]/u);
  const segments = bare.split("/").filter(segment => segment !== "");
  return segments.length < 2 || PLACEHOLDER.test(bare) ? undefined : bare;
}

/**
 * MNT307: the same request sent from more than one module. Each copy parses the response on
 * its own, so a change to the endpoint has to find every one (checklist F).
 * @param requests Request facts from the engines.
 * @param isExempt Whether a file's requests are left out, such as a test's.
 * @returns One finding per call whose request another module also sends.
 */
export function duplicateApiCalls(
  requests: readonly RequestRecord[],
  isExempt: (file: string) => boolean
): EngineFinding[] {
  // noqa: MNT104, MNT105 -- one rule's judge (MNT307); run.ts calls each
  const groups = new Map<string, { request: string; calls: RequestRecord[] }>();
  for (const record of requests) {
    const endpoint = endpointOf(record.path);
    if (endpoint === undefined || isExempt(record.file)) {
      continue;
    }
    const request = `${record.method.toUpperCase()} ${endpoint}`;
    const key = `${languageOf(record.file)} ${request}`;
    const group = groups.get(key) ?? { request, calls: [] };
    group.calls.push(record);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ request, calls }) => {
    const files = [...new Set(calls.map(({ file }) => file))].toSorted();
    if (files.length < 2) {
      return [];
    }
    return calls.map(({ file, line, span }) => {
      const [other = "", ...more] = files.filter(each => each !== file);
      const rest = more.length > 0 ? ` and ${more.length} more` : "";
      return {
        kind: "finding" as const,
        file,
        line,
        span,
        code: "MNT307",
        message:
          `"${request}" is also requested in ${other}${rest}; ` +
          "put the request and its response parsing in one function and call that",
      };
    });
  });
}
