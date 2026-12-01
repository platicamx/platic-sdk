import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  NotFoundError,
  Platic,
  PlaticConnectionError,
  ServiceUnavailableError,
  type ClientOptions,
  type CustomFieldCatalog,
  type CustomFieldDeletion,
  type Tag,
  type TagDeletion,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const tag = (id: string) => ({ id, name: `tag ${id}`, criteria: "", automatic: false, owners: [] });
const field = (id: string) => ({ id, name: id, type: "text", description: "", automatic: false, overwritable: true });
const DEFAULT_FIELDS = [{ id: "email", name: "Correo", type: "email" }];

describe("tags", () => {
  it("list returns the workspace's tags from `data`, a flat list", async () => {
    const { fetch, sent } = fakeFetch(ok([tag("a"), tag("b")]));
    const list = await client(fetch).tags.list();
    expectTypeOf(list).toEqualTypeOf<Tag[]>();
    expect(list).toEqual([tag("a"), tag("b")]);
    expect(calls(sent)).toEqual(["GET /v1/tags"]);
  });

  it("list answered in the old shape, grouped by workspace, is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(json(200, { workspaces: [{ id: "ws1", name: "Main", tags: [] }] }));
    await expect(client(fetch).tags.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });

  it("create returns the id and is sent once: a repeat would make a second tag with the same name", async () => {
    const created = fakeFetch(ok({ id: "t1" }, 201));
    await expect(client(created.fetch).tags.create({ name: "vip", criteria: "Compró más de tres veces" })).resolves.toEqual({ id: "t1" });
    expect(created.sent[0]!.body).toEqual({ name: "vip", criteria: "Compró más de tres veces" });
    const busy = fakeFetch(failWith(503, "busy"), ok({ id: "t1" }, 201));
    await expect(client(busy.fetch).tags.create({ name: "vip" })).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(busy.sent).toHaveLength(1);
  });

  it("update is repeated as it is; delete returns { id, deleted: true }", async () => {
    const { fetch, sent } = fakeFetch(dropped(), ok({ id: "t 1" }), json(200, { status: "success", message: "Tag deleted successfully", data: { id: "t 1", deleted: true } }));
    const platic = client(fetch);
    await expect(platic.tags.update("t 1", { automatic: true, owners: ["ana@example.com"] })).resolves.toEqual({ id: "t 1" });
    const deleted = await platic.tags.delete("t 1");
    expectTypeOf(deleted).toEqualTypeOf<TagDeletion>();
    expect(deleted).toEqual({ id: "t 1", deleted: true });
    expect(calls(sent)).toEqual(["PATCH /v1/tags/t%201", "PATCH /v1/tags/t%201", "DELETE /v1/tags/t%201"]);
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("delete is sent once: a repeat after a lost answer would be NotFoundError TAG_NOT_FOUND", async () => {
    const lost = fakeFetch(dropped(), ok({ id: "t1", deleted: true }));
    await expect(client(lost.fetch).tags.delete("t1")).rejects.toBeInstanceOf(PlaticConnectionError);
    expect(lost.sent).toHaveLength(1);
    const gone = fakeFetch(fail(404, "TAG_NOT_FOUND", "Tag t1 not found in this workspace"));
    const error = await client(gone.fetch)
      .tags.delete("t1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ code: "TAG_NOT_FOUND" });
  });
});

describe("customFields", () => {
  it("list returns the fields of `data` and the default fields sent next to it", async () => {
    const { fetch } = fakeFetch(json(200, { status: "success", data: [field("plan"), field("tienda")], defaultFields: DEFAULT_FIELDS }));
    const catalog = await client(fetch).customFields.list();
    expectTypeOf(catalog).toEqualTypeOf<CustomFieldCatalog>();
    expect(catalog).toEqual({ customFields: [field("plan"), field("tienda")], defaultFields: DEFAULT_FIELDS });
  });

  it("list of an answer without defaultFields has no default fields to show", async () => {
    const { fetch } = fakeFetch(ok([]));
    await expect(client(fetch).customFields.list()).resolves.toEqual({ customFields: [], defaultFields: [] });
  });

  it("create is sent once: a repeat answers ConflictError CUSTOM_FIELD_ALREADY_EXISTS although the first one worked", async () => {
    const { fetch, sent } = fakeFetch(dropped(), fail(409, "CUSTOM_FIELD_ALREADY_EXISTS", "A custom field with this id already exists"));
    const platic = client(fetch);
    await expect(platic.customFields.create({ name: "Plan", type: "select", options: [{ label: "Pro" }] })).rejects.toBeInstanceOf(PlaticConnectionError);
    await expect(platic.customFields.create({ name: "Plan", type: "select", options: [{ label: "Pro" }] })).rejects.toBeInstanceOf(ConflictError);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.body).toEqual({ name: "Plan", type: "select", options: [{ label: "Pro" }] });
  });

  it("update is repeated after a lost answer; delete is sent once and returns how many contacts changed", async () => {
    const deletion: CustomFieldDeletion = { id: "plan", deleted: true, clientsUpdated: 12 };
    const { fetch, sent } = fakeFetch(dropped(), ok({ id: "plan" }), ok(deletion), fail(404, "CUSTOM_FIELD_NOT_FOUND", "Custom field not found"));
    const platic = client(fetch);
    await expect(platic.customFields.update("plan", { description: "El plan que paga" })).resolves.toEqual({ id: "plan" });
    const result = await platic.customFields.delete("plan");
    expectTypeOf(result).toEqualTypeOf<CustomFieldDeletion>();
    expect(result).toEqual(deletion);
    await expect(platic.customFields.delete("plan")).rejects.toBeInstanceOf(NotFoundError);
    expect(calls(sent)).toEqual(["PATCH /v1/custom-fields/plan", "PATCH /v1/custom-fields/plan", "DELETE /v1/custom-fields/plan", "DELETE /v1/custom-fields/plan"]);
  });
});
