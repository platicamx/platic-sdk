import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { operations, type OperationId } from "../../src/core/operations.js";
import { conversationOperations } from "../../src/generated/operations.js";
import { AUDIENCES_LEFT_OUT, PENDING_IN_ROUTES_FILE, PUBLIC_ROUTES_LEFT_OUT } from "./api-routes-exceptions.js";

/**
 * The SDK against openapi/routes-v1.json, the list of every route the API serves under /v1: every public route has
 * an SDK operation or a reason not to (api-routes-exceptions.ts), and every SDK operation is a public route of the
 * file or one the file does not list yet (pending). Routes match by method and path, whatever the parameters are called.
 * The `/v2/conversations` operations are outside this file, which lists `/v1` only: they come from
 * openapi/conversations-v2.json, which test/contract/openapi.test.ts checks.
 */
interface Route {
  method: string;
  path: string;
  audience: string;
}

const file = JSON.parse(readFileSync(new URL("../../openapi/routes-v1.json", import.meta.url), "utf8")) as { routes: Route[] };
const keyOf = (route: string) => route.replace(/\{\w+\}/g, "{}");
const routeKey = (method: string, path: string) => keyOf(`${method} ${path}`);

const listed = new Map(file.routes.map((route) => [routeKey(route.method, route.path), route]));
const v2 = new Set(Object.keys(conversationOperations));
const ids = (Object.keys(operations) as OperationId[]).filter((id) => !operations[id].path.startsWith("/v2/"));
const sdk = new Map(ids.map((id) => [routeKey(operations[id].method, operations[id].path), id]));
const leftOut = new Set(Object.keys(PUBLIC_ROUTES_LEFT_OUT).map(keyOf));
const pending = new Set(Object.keys(PENDING_IN_ROUTES_FILE).map(keyOf));

describe("the SDK covers openapi/routes-v1.json", () => {
  it("reads a file with routes, each with a known audience", () => {
    expect(file.routes.length).toBeGreaterThan(0);
    expect(listed.size).toBe(file.routes.length);
    expect(file.routes.some((route) => route.path.startsWith("/v2/"))).toBe(false);
    for (const id of v2) expect([id, operations[id as OperationId].path.startsWith("/v2/conversations")]).toEqual([id, true]);
    const v2Paths = (Object.keys(operations) as OperationId[]).filter((id) => operations[id].path.startsWith("/v2/"));
    expect(v2Paths.sort()).toEqual([...v2].sort());
    for (const route of file.routes) expect(["public", ...Object.keys(AUDIENCES_LEFT_OUT)]).toContain(route.audience);
  });

  it("every public route has an SDK operation or a reason not to", () => {
    const missing = file.routes
      .filter((route) => route.audience === "public")
      .map((route) => routeKey(route.method, route.path))
      .filter((key) => !sdk.has(key) && !leftOut.has(key));
    expect(missing).toEqual([]);
  });

  it("every SDK operation is a public route of the file, or pending in it", () => {
    const unknown = ids.filter((id) => {
      const key = routeKey(operations[id].method, operations[id].path);
      return listed.get(key)?.audience !== "public" && !pending.has(key);
    });
    expect(unknown.map((id) => `${id} ${operations[id].method} ${operations[id].path}`)).toEqual([]);
  });

  it("a route pending in the file is not in it yet", () => {
    const arrived = Object.keys(PENDING_IN_ROUTES_FILE).filter((route) => listed.has(keyOf(route)));
    expect(arrived, "listed in routes-v1.json now: remove them from PENDING_IN_ROUTES_FILE").toEqual([]);
  });

  it("every exception is a public route of the file, or pending in it, and has no SDK operation", () => {
    for (const route of Object.keys(PUBLIC_ROUTES_LEFT_OUT)) {
      const key = keyOf(route);
      expect([route, listed.get(key)?.audience === "public" || pending.has(key)]).toEqual([route, true]);
      expect([route, sdk.get(key)]).toEqual([route, undefined]);
    }
  });

  it("every pending route is an SDK operation or an exception", () => {
    for (const route of Object.keys(PENDING_IN_ROUTES_FILE)) {
      const key = keyOf(route);
      expect([route, sdk.has(key) || leftOut.has(key)]).toEqual([route, true]);
    }
  });
});
