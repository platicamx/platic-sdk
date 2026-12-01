import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  InvalidRequestError,
  NotFoundError,
  Platic,
  PlaticApiError,
  PlaticConnectionError,
  type ClientConversation,
  type ClientDetail,
  type ClientListItem,
  type ClientModerationResult,
  type ClientOptions,
  type ClientSearchResult,
  type ClientUpdate,
  type ClientUpsert,
  type CreateClientParams,
  type Page,
  type TagClientsResult,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const contact = (id: string) => ({ id, name: `Contacto ${id}`, phoneNumber: `52155${id}`, status: "active", tags: [] });
const grouped = (groups: Array<{ id: string; clients: unknown[]; error?: string }>, nextPageToken?: string | null) =>
  json(200, {
    workspaces: groups.map((group) => ({ name: `WS ${group.id}`, clientsCount: group.clients.length, ...group })),
    ...(nextPageToken === undefined ? {} : { nextPageToken }),
  });
const MODERATION = { clientId: "c1", status: "blocked", moderation: { totalStrikes: 0, lastAction: "blocked" } };

describe("clients.list and iterate", () => {
  it("joins the workspaces into one page, each contact with its workspaceId, and sends the filters as the API reads them", async () => {
    const { fetch, sent } = fakeFetch(
      grouped(
        [
          { id: "ws1", clients: [contact("1")] },
          { id: "ws2", clients: [contact("2")] },
        ],
        "next",
      ),
    );
    const page = await client(fetch).clients.list({ tags: ["vip", "nuevo"], dateFilter: { type: "specific", date: "2030-01-02" }, status: "active" });
    expectTypeOf(page).toEqualTypeOf<Page<ClientListItem>>();
    expect(page).toEqual({
      data: [
        { ...contact("1"), workspaceId: "ws1" },
        { ...contact("2"), workspaceId: "ws2" },
      ],
      nextPageToken: "next",
    });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ tags: "vip,nuevo", dateFilter: '{"type":"specific","date":"2030-01-02"}', status: "active" });
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("filters by email", async () => {
    const { fetch, sent } = fakeFetch(grouped([{ id: "ws1", clients: [{ ...contact("1"), email: "ana@example.com" }] }]));
    await client(fetch).clients.list({ email: "Ana@Example.com" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ email: "Ana@Example.com" });
  });

  it("follows nextPageToken, not the length of a page: an empty page can have a next one", async () => {
    const { fetch, sent } = fakeFetch(grouped([{ id: "ws1", clients: [] }], "t2"), grouped([{ id: "ws1", clients: [contact("1")] }], null));
    const all: ClientListItem[] = [];
    for await (const item of client(fetch).clients.iterate({ limit: 1 })) all.push(item);
    expect(all.map((item) => item.id)).toEqual(["1"]);
    expect(sent.map((r) => r.url.searchParams.get("pageToken"))).toEqual([null, "t2"]);
  });

  it("throws instead of returning a page without the contacts of a workspace the API could not read", async () => {
    const { fetch } = fakeFetch(
      grouped([
        { id: "ws1", clients: [contact("1")] },
        { id: "ws2", clients: [], error: "Failed to fetch clients" },
      ]),
    );
    const error = (await client(fetch)
      .clients.list()
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ status: 200, code: "UNEXPECTED_RESPONSE", details: { workspaceIds: ["ws2"] } });
  });

  it("an answer without groups is UNEXPECTED_RESPONSE; an invalid filter is InvalidRequestError", async () => {
    const { fetch } = fakeFetch(json(200, { clients: [] }), fail(400, "VALIDATION_ERROR", "limit: Number must be less than or equal to 200"));
    const platic = client(fetch);
    await expect(platic.clients.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE", message: "listClients: the answer has no clients by workspace" });
    await expect(platic.clients.list({ limit: 500 })).rejects.toBeInstanceOf(InvalidRequestError);
  });

  it("a pageToken from a client of another workspace is InvalidRequestError, sent once: the page is not read", async () => {
    const text =
      "pageToken was issued for other workspaces: send the same `workspace` parameter as the request that returned it (or none, if it had none), or restart pagination without pageToken";
    const { fetch, sent } = fakeFetch(grouped([{ id: "ws1", clients: [contact("1")] }], "t_ws1"), failWith(400, text));
    const page = await client(fetch, { workspace: "ws1" }).clients.list();
    const error = (await client(fetch, { workspace: "ws2" })
      .clients.list({ pageToken: page.nextPageToken! })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error).toMatchObject({ status: 400, code: "INVALID_REQUEST", message: text, request: { attempts: 1 } });
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([{ workspace: "ws1" }, { pageToken: "t_ws1", workspace: "ws2" }]);
  });
});

describe("clients.get", () => {
  it("returns the contact of data with its moderation, without a workspaceId, by id or phone number, encoded", async () => {
    const detail = { ...contact("1"), moderation: { totalStrikes: 1 } };
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), ok(detail));
    const read = await client(fetch).clients.get("+52 155/1");
    expectTypeOf(read).toEqualTypeOf<ClientDetail>();
    expect(read).toEqual(detail);
    expect(read).not.toHaveProperty("workspaceId");
    expect(calls(sent)).toEqual(["GET /v1/clients/%2B52%20155%2F1", "GET /v1/clients/%2B52%20155%2F1"]);
    expect(sent[1]!.url.search).toBe("");
  });

  it("asks one workspace: the client's workspace option goes as ?workspace=", async () => {
    const { fetch, sent } = fakeFetch(ok(contact("1")));
    await client(fetch, { workspace: "ws2" }).clients.get("c1");
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ workspace: "ws2" });
  });

  it("a credential of several workspaces without the option is InvalidRequestError with the ids it can use, not retried", async () => {
    const { fetch, sent } = fakeFetch(fail(400, "INVALID_REQUEST", "Must specify a valid workspace (multi-workspace credential)", { available: ["ws1", "ws2"] }));
    const error = (await client(fetch)
      .clients.get("c1")
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error).toMatchObject({ status: 400, code: "INVALID_REQUEST", message: "Must specify a valid workspace (multi-workspace credential)" });
    expect(error.available).toEqual(["ws1", "ws2"]);
    expect(sent).toHaveLength(1);
  });

  it("the old answer grouped by workspace is UNEXPECTED_RESPONSE: the API no longer sends it", async () => {
    const { fetch } = fakeFetch(grouped([{ id: "ws1", clients: [contact("1")] }]));
    const error = await client(fetch)
      .clients.get("c1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });

  it("a contact the workspace does not have, or a deleted one, is NotFoundError CLIENT_NOT_FOUND, not retried", async () => {
    const { fetch, sent } = fakeFetch(fail(404, "CLIENT_NOT_FOUND", "Client not found"));
    const error = await client(fetch)
      .clients.get("nope")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ status: 404, code: "CLIENT_NOT_FOUND", message: "Client not found" });
    expect(sent).toHaveLength(1);
  });

  it("two contacts with the email are ConflictError MULTIPLE_CONTACTS_MATCH with their ids", async () => {
    const { fetch } = fakeFetch(fail(409, "MULTIPLE_CONTACTS_MATCH", "Several contacts match", { clientIds: ["c1", "c2"] }));
    const error = (await client(fetch)
      .clients.get("ana@example.com")
      .catch((e: unknown) => e)) as ConflictError;
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.code).toBe("MULTIPLE_CONTACTS_MATCH");
    expect(error.clientIds).toEqual(["c1", "c2"]);
  });
});

describe("clients.create, update and delete", () => {
  it("create upserts by phone number and is repeated after a lost answer, without a key", async () => {
    const upsert: ClientUpsert = { id: "c1", wasUpdated: false, invalidTags: ["inexistente"] };
    const { fetch, sent } = fakeFetch(dropped(), ok(upsert, 201));
    const result = await client(fetch).clients.create({ phoneNumber: "5215512345678", name: "Ana", tags: ["inexistente"] });
    expectTypeOf(result).toEqualTypeOf<ClientUpsert>();
    expect(result).toEqual(upsert);
    expect(calls(sent)).toEqual(["POST /v1/clients", "POST /v1/clients"]);
    expect(sent.map((r) => r.headers["idempotency-key"])).toEqual([undefined, undefined]);
  });

  it("update takes the phone number in the path and is repeated after a 503", async () => {
    const changed: ClientUpdate = { id: "c1", phoneNumber: "5215512345678", customFields: { plan: "pro" } } as ClientUpdate;
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), ok(changed));
    await expect(client(fetch).clients.update("5215512345678", { customFields: { plan: "pro" } })).resolves.toEqual(changed);
    expect(calls(sent)).toEqual(["PATCH /v1/clients/5215512345678", "PATCH /v1/clients/5215512345678"]);
    expect(sent[1]!.body).toEqual({ customFields: { plan: "pro" } });
  });

  it("create takes an email instead of a phone number, and needs one of them", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "c2", wasUpdated: false }, 201));
    await client(fetch).clients.create({ email: "ana@example.com", name: "Ana" });
    expect(sent[0]!.body).toEqual({ email: "ana@example.com", name: "Ana" });
    expectTypeOf({ name: "Ana", phoneNumber: "5215512345678" }).toMatchTypeOf<CreateClientParams>();
    expectTypeOf({ name: "Ana", phoneNumber: "5215512345678", email: "ana@example.com" }).toMatchTypeOf<CreateClientParams>();
    expectTypeOf({ name: "Ana", tags: ["vip"] }).not.toMatchTypeOf<CreateClientParams>();
  });

  it("get and update take an email as the identifier, encoded; two contacts with it are ConflictError MULTIPLE_CONTACTS_MATCH", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...contact("1"), email: "ana@example.com" }), ok({ id: "c1" }), fail(409, "MULTIPLE_CONTACTS_MATCH", "Two contacts have this email"));
    const platic = client(fetch);
    await platic.clients.get("ana+1@example.com");
    await platic.clients.update("ana+1@example.com", { company: "ACME" });
    const twice = await platic.clients.get("ana@example.com").catch((e: unknown) => e);
    expect(calls(sent)).toEqual(["GET /v1/clients/ana%2B1%40example.com", "PATCH /v1/clients/ana%2B1%40example.com", "GET /v1/clients/ana%40example.com"]);
    expect(twice).toBeInstanceOf(ConflictError);
    expect(twice).toMatchObject({ code: "MULTIPLE_CONTACTS_MATCH" });
  });

  it("delete returns nothing from { status, message } and is repeated: a deleted contact answers the same", async () => {
    const { fetch, sent } = fakeFetch(dropped(), json(200, { status: "success", message: "Client deleted successfully" }));
    const result = await client(fetch).clients.delete("c1");
    expectTypeOf(result).toEqualTypeOf<void>();
    expect(result).toBeUndefined();
    expect(calls(sent)).toEqual(["DELETE /v1/clients/c1", "DELETE /v1/clients/c1"]);
  });

  it("delete with several workspaces and no option is InvalidRequestError with the ids; an unknown contact is CLIENT_NOT_FOUND", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_REQUEST", "Must specify a valid workspace for deleting a client", { available: ["ws1", "ws2"] }),
      fail(404, "CLIENT_NOT_FOUND", "Client not found"),
    );
    const platic = client(fetch);
    const several = (await platic.clients.delete("c1").catch((e: unknown) => e)) as InvalidRequestError;
    expect(several).toBeInstanceOf(InvalidRequestError);
    expect(several.available).toEqual(["ws1", "ws2"]);
    await expect(platic.clients.delete("c2")).rejects.toMatchObject({ status: 404, code: "CLIENT_NOT_FOUND" });
  });
});

describe("clients.block, unblock and resetStrikes", () => {
  it("send the moderation each one means to /moderation, and are repeated as they are", async () => {
    const { fetch, sent } = fakeFetch(dropped(), ok(MODERATION));
    const platic = client(fetch);
    const blocked = await platic.clients.block("c1", { reason: "Insultos", clearHistory: true });
    expectTypeOf(blocked).toEqualTypeOf<ClientModerationResult>();
    expect(blocked).toEqual(MODERATION);
    await platic.clients.unblock("c1");
    await platic.clients.resetStrikes("c1", { clearHistory: true });
    expect(calls(sent)).toEqual(Array(4).fill("PATCH /v1/clients/c1/moderation"));
    expect(sent.map((r) => r.body)).toEqual([
      { status: "blocked", reason: "Insultos", clearHistory: true },
      { status: "blocked", reason: "Insultos", clearHistory: true },
      { status: "active" },
      { resetStrikes: true, clearHistory: true },
    ]);
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("a credential of several workspaces without the client's workspace is InvalidRequestError, not retried", async () => {
    const { fetch, sent } = fakeFetch(failWith(400, "Must specify a valid workspace for moderating a client"));
    const error = await client(fetch)
      .clients.block("c1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error).toMatchObject({ status: 400, message: "Must specify a valid workspace for moderating a client" });
    expect(sent).toHaveLength(1);
  });

  it("sends the client's workspace with each change", async () => {
    const { fetch, sent } = fakeFetch(ok(MODERATION));
    await client(fetch, { workspace: "ws-2" }).clients.unblock("c1");
    expect(sent[0]!.url.searchParams.get("workspace")).toBe("ws-2");
  });
});

describe("clients.conversations and iterateConversations", () => {
  const conv = (id: string) => ({ id, conversationId: id, channelId: "wb-1", status: "active" });
  const byWorkspace = (offset: number, groups: Array<{ id: string; ids: string[]; hasMore: boolean }>, limit = 2) =>
    json(200, {
      clientId: "c1",
      workspaces: groups.map((g) => ({ id: g.id, name: g.id, conversationsCount: 9, pagination: { limit, offset, hasMore: g.hasMore }, conversations: g.ids.map(conv) })),
    });

  it("joins the workspaces into one page with workspaceId and turns the offset into a token", async () => {
    const { fetch, sent } = fakeFetch(
      byWorkspace(0, [
        { id: "ws1", ids: ["a", "b"], hasMore: true },
        { id: "ws2", ids: ["c"], hasMore: false },
      ]),
    );
    const page = await client(fetch).clients.conversations("c 1", { limit: 2, channelId: "wb-1" });
    expectTypeOf(page).toEqualTypeOf<Page<ClientConversation>>();
    expect(page).toEqual({
      data: [
        { ...conv("a"), workspaceId: "ws1" },
        { ...conv("b"), workspaceId: "ws1" },
        { ...conv("c"), workspaceId: "ws2" },
      ],
      nextPageToken: "o:2",
    });
    expect(sent[0]!.url.pathname).toBe("/v1/clients/c%201/conversations");
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ limit: "2", channelId: "wb-1" });
  });

  it("iterateConversations follows the offset until no workspace has more", async () => {
    const { fetch, sent } = fakeFetch(byWorkspace(0, [{ id: "ws1", ids: ["a", "b"], hasMore: true }]), byWorkspace(2, [{ id: "ws1", ids: ["c"], hasMore: false }]));
    const ids: string[] = [];
    for await (const conversation of client(fetch).clients.iterateConversations("c1", { limit: 2 })) ids.push(conversation.id);
    expect(ids).toEqual(["a", "b", "c"]);
    expect(sent.map((r) => r.url.searchParams.get("offset"))).toEqual([null, "2"]);
  });

  it("refuses a token that is not one of its own, before sending anything", async () => {
    const { fetch, sent } = fakeFetch();
    await expect(client(fetch).clients.conversations("c1", { pageToken: "abc" })).rejects.toThrow(/pageToken/);
    expect(sent).toHaveLength(0);
  });
});

describe("clients.search, tag and notes", () => {
  it("search sends the filters as the body and returns the page with its searchId; a lost answer is repeated", async () => {
    const found = {
      message: null,
      totalFound: 2,
      results: [{ id: "c1" }],
      pagination: null,
      searchId: "s1",
      searchExpiresAt: "2026-12-02T00:00:00.000Z",
      searchCachedHits: 2,
    } as ClientSearchResult;
    const { fetch, sent } = fakeFetch(dropped(), ok(found));
    const result = await client(fetch).clients.search({ query: "Ana", tags: ["vip"], perPage: 50 });
    expectTypeOf(result).toEqualTypeOf<ClientSearchResult>();
    expect(result).toEqual(found);
    expect(calls(sent)).toEqual(["POST /v1/clients/search", "POST /v1/clients/search"]);
    expect(sent[1]!.body).toEqual({ query: "Ana", tags: ["vip"], perPage: 50 });
  });

  it("tag takes the contacts by id or from a search, and needs one of them", async () => {
    const tagged: TagClientsResult = { operation: "add", tags: ["vip"], updatedCount: 1, unchangedCount: 0, notFound: ["5215500000000"] };
    const { fetch, sent } = fakeFetch(ok(tagged));
    await expect(client(fetch).clients.tag({ tags: ["vip"], clientIds: ["c1", "5215500000000"] })).resolves.toEqual(tagged);
    expect(sent[0]!.body).toEqual({ tags: ["vip"], clientIds: ["c1", "5215500000000"] });
    // @ts-expect-error clientIds or searchId
    const neither: Parameters<Platic["clients"]["tag"]>[0] = { tags: ["vip"] };
    expect(neither).toBeDefined();
  });

  it("notes.list reads the latest notes; notes.add writes one and is sent once", async () => {
    const note = { id: "n1", content: "Prefers a call", userName: "Ana", userId: "u1", creationDate: null, lastUpdate: null, images: [], files: [] };
    const { fetch, sent } = fakeFetch(ok({ clientId: "c1", notes: [note] }), ok({ clientId: "c1", note }, 201), dropped());
    const platic = client(fetch);
    await expect(platic.clients.notes.list("+52 1", { limit: 5 })).resolves.toEqual({ clientId: "c1", notes: [note] });
    await expect(platic.clients.notes.add("c1", "Prefers a call")).resolves.toEqual({ clientId: "c1", note });
    await expect(platic.clients.notes.add("c1", "Again")).rejects.toBeInstanceOf(PlaticConnectionError);
    expect(calls(sent)).toEqual(["GET /v1/clients/%2B52%201/notes", "POST /v1/clients/c1/notes", "POST /v1/clients/c1/notes"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ limit: "5" });
    expect(sent[1]!.body).toEqual({ note: "Prefers a call" });
  });
});
