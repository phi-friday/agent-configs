import { afterEach, describe, expect, test } from "bun:test";

import { makeRepo, removeRepos, runCheck } from "./repo.ts";

afterEach(removeRepos);

/**
 * The MNT307 message.
 * @param request Method and path.
 * @param other Another module that sends it.
 * @returns The message.
 */
function duplicate(request: string, other: string): string {
  return (
    `"${request}" is also requested in ${other}; ` +
    "put the request and its response parsing in one function and call that"
  );
}

describe("MNT307 duplicate-api-call", () => {
  test("the same request sent from two modules fails in each", async () => {
    const repo = await makeRepo({
      ".maintainability.toml": '[files]\ntests = ["e2e/**"]\n',
      "e2e/support/foo.ts": [
        "export class FooApi {",
        "  async foos(client: Client): Promise<unknown> {",
        '    return (await client.get("/api/v1/foos/")).json();',
        "  }",
        "  async bars(client: Client): Promise<unknown> {",
        '    return (await client.get("/api/v1/bars/?limit=5")).json();',
        "  }",
        "  async bar(client: Client): Promise<unknown> {",
        '    return (await client.get("/api/v1/bars/:id")).json();',
        "  }",
        "}",
        "",
      ].join("\n"),
      "e2e/fixtures/test.ts": [
        "export async function firstFoo(session: Client): Promise<unknown> {",
        "  const response = await session.get(`/api/v1/foos/`);",
        '  await session.post("/api/v1/bars/", {});',
        '  await session.get("/health");',
        '  await session.get("/api/v1/bars/:id");',
        "  return response.json();",
        "}",
        "export async function bars(session: Client, id: string): Promise<unknown> {",
        '  await session.get("/api/v1/bars/");',
        "  return session.get(`/api/v1/bars/${id}`);",
        "}",
        "",
      ].join("\n"),
      "e2e/foos.spec.ts": [
        'import { test } from "@playwright/test";',
        'test("foos", async ({ request }) => {',
        '  await request.get("/api/v1/foos/");',
        "});",
        "",
      ].join("\n"),
      "src/mocks.ts": [
        'import { http, HttpResponse } from "msw";',
        "export const handlers = [",
        '  http.get("/api/v1/foos/", () => HttpResponse.json([])),',
        "];",
        "",
      ].join("\n"),
      "tools/foos.py": [
        "def foos(client) -> list[str]:",
        '    return client.get("/api/v1/foos/").json()',
        "",
      ].join("\n"),
      "src/api.ts": [
        "export async function isUp(client: Client): Promise<boolean> {",
        '  return (await client.get("/health")).ok;',
        "}",
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT307",
        path: "e2e/fixtures/test.ts",
        line: 2,
        message: duplicate("GET /api/v1/foos/", "e2e/support/foo.ts"),
      },
      {
        code: "MNT307",
        path: "e2e/fixtures/test.ts",
        line: 9,
        message: duplicate("GET /api/v1/bars/", "e2e/support/foo.ts"),
      },
      {
        code: "MNT307",
        path: "e2e/support/foo.ts",
        line: 3,
        message: duplicate("GET /api/v1/foos/", "e2e/fixtures/test.ts"),
      },
      {
        code: "MNT307",
        path: "e2e/support/foo.ts",
        line: 6,
        message: duplicate("GET /api/v1/bars/", "e2e/fixtures/test.ts"),
      },
    ]);
  });

  test("Python requests count too; route decorators do not", async () => {
    const repo = await makeRepo({
      "app/__init__.py": "",
      "app/routes.py": [
        "from fastapi import APIRouter",
        "",
        "router = APIRouter()",
        "",
        "",
        '@router.post("/api/v1/items/")',
        "def create() -> dict[str, str]:",
        '    return {"id": "1"}',
        "",
      ].join("\n"),
      "app/sync.py": [
        "def push(client) -> None:",
        '    client.post("/api/v1/items/", json={})',
        "",
      ].join("\n"),
      "app/seed.py": [
        "async def seed(client) -> None:",
        '    await client.post("/api/v1/items/", json={"seed": True})',
        "",
      ].join("\n"),
    });

    const result = await runCheck(repo);

    expect(result.findings).toEqual([
      {
        code: "MNT307",
        path: "app/seed.py",
        line: 2,
        message: duplicate("POST /api/v1/items/", "app/sync.py"),
      },
      {
        code: "MNT307",
        path: "app/sync.py",
        line: 2,
        message: duplicate("POST /api/v1/items/", "app/seed.py"),
      },
    ]);
  });
});
