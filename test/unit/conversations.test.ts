import { describe, expect, expectTypeOf, it } from "vitest";
import {
  GoneError,
  InvalidRequestError,
  NotFoundError,
  PermissionDeniedError,
  Platic,
  ServiceUnavailableError,
  type ConversationCountsResult,
  type ConversationSearchHit,
  type ConversationSearchPage,
  type ClientOptions,
  type Conversation,
  type ConversationMessage,
  type ConversationMessagePage,
  type ConversationMessageResult,
  type ConversationPage,
  type ConversationResult,
  type ConversationActionResult,
  type ConversationBulkParams,
  type ConversationBulkResult,
  ConflictError,
  InvalidConfigError,
  PlaticUsageError,
  PreconditionFailedError,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const page = (data: unknown[], nextPageToken: string | null, extra: Record<string, unknown> = {}) =>
  json(200, {
    status: "success",
    data,
    nextPageToken,
    pagination: { limit: 2, returnedCount: data.length, hasMore: nextPageToken !== null },
    meta: { fields: ["id", "status"], include: [], requestId: "r1" },
    ...extra,
  });
const record = (data: unknown, extra: Record<string, unknown> = {}) => json(200, { status: "success", data, meta: { fields: ["id"], include: [], requestId: "r1" }, ...extra });

describe("conversations.list and iterate (V2)", () => {
  it("sends filters and the projection as the API reads them, and keeps included, pagination and meta", async () => {
    const included = { agents: [{ id: "ag1", name: "Support", resolved: true }] };
    const { fetch, sent } = fakeFetch(page([{ id: "a", status: "active", agentId: "ag1" }], "n2", { included }));
    const result = await client(fetch).conversations.list({
      limit: 2,
      status: ["active", "archived"],
      operation: ["supervised"],
      tags: ["vip", "billing"],
      contactId: "cli-1",
      fields: ["status", "agentId"],
      include: ["agents"],
      sortBy: "createdAt",
    });
    expectTypeOf(result).toEqualTypeOf<ConversationPage>();
    expect(result).toEqual({
      data: [{ id: "a", status: "active", agentId: "ag1" }],
      nextPageToken: "n2",
      included,
      pagination: { limit: 2, returnedCount: 1, hasMore: true },
      meta: { fields: ["id", "status"], include: [], requestId: "r1" },
    });
    expect(calls(sent)).toEqual(["GET /v2/conversations"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({
      limit: "2",
      status: "active,archived",
      operation: "supervised",
      tags: "vip,billing",
      contactId: "cli-1",
      fields: "status,agentId",
      include: "agents",
      sortBy: "createdAt",
    });
  });

  it("iterate goes on through a short or empty page that still has a token, and stops at null", async () => {
    const { fetch, sent } = fakeFetch(page([{ id: "a" }], "n2"), page([], "n3"), page([{ id: "b" }], null));
    const ids: string[] = [];
    for await (const conversation of client(fetch).conversations.iterate({ channelId: "wb-1" })) ids.push(conversation.id);
    expect(ids).toEqual(["a", "b"]);
    expect(sent.map((r) => r.url.searchParams.get("pageToken"))).toEqual([null, "n2", "n3"]);
    expect(sent.every((r) => r.url.searchParams.get("channelId") === "wb-1")).toBe(true);
  });

  it("stops instead of looping when the API repeats a token", async () => {
    const { fetch } = fakeFetch(page([{ id: "a" }], "same"), page([{ id: "b" }], "same"));
    const ids: string[] = [];
    await expect(
      (async () => {
        for await (const conversation of client(fetch).conversations.iterate()) ids.push(conversation.id);
      })(),
    ).rejects.toThrow(/same nextPageToken twice/);
    expect(ids).toEqual(["a", "b"]);
  });

  it("an incompatible token is the API's 400 INVALID_CURSOR, not retried", async () => {
    const { fetch, sent } = fakeFetch(json(400, { code: 400, error: "Bad request", details: { code: "INVALID_CURSOR", message: "The token belongs to another query" } }));
    await expect(client(fetch).conversations.list({ pageToken: "x" })).rejects.toMatchObject({ status: 400, code: "INVALID_CURSOR" });
    expect(sent).toHaveLength(1);
  });
});

describe("conversations.get (V2)", () => {
  it("returns the conversation without history, with included and meta", async () => {
    const included = { assignees: [{ id: "u1", name: "Ana", email: "ana@example.test", resolved: true }] };
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), record({ id: "c1", assigneeIds: ["u1"] }, { included }));
    const result = await client(fetch).conversations.get("c1", { fields: ["assigneeIds"], include: ["assignees"] });
    expectTypeOf(result).toEqualTypeOf<ConversationResult>();
    expectTypeOf(result.data).toEqualTypeOf<Conversation>();
    expect(result).toEqual({ data: { id: "c1", assigneeIds: ["u1"] }, included, meta: { fields: ["id"], include: [], requestId: "r1" } });
    expect(calls(sent)).toEqual(["GET /v2/conversations/c1", "GET /v2/conversations/c1"]);
    expect(Object.fromEntries(sent[1]!.url.searchParams)).toEqual({ fields: "assigneeIds", include: "assignees" });
  });

  it("one out of reach or missing is NotFoundError with the API's code", async () => {
    const { fetch, sent } = fakeFetch(json(404, { code: 404, error: "Not found", details: { code: "CONVERSATION_NOT_FOUND", message: "Conversation not found" } }));
    const error = (await client(fetch)
      .conversations.get("nope")
      .catch((e: unknown) => e)) as NotFoundError;
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ status: 404, code: "CONVERSATION_NOT_FOUND" });
    expect(error.request).toMatchObject({ operation: "getConversationV2", method: "GET", path: "/v2/conversations/nope", attempts: 1 });
    expect(sent).toHaveLength(1);
  });
});

describe("conversations.messages (V2)", () => {
  it("lists one page of a conversation's messages with the directory of their authors", async () => {
    const message: ConversationMessage = { id: "m1", role: "assistant", sender: { type: "agent", id: "ag1" }, content: "Hello", attachments: [] };
    const included = { agents: [{ id: "ag1", name: "Support", resolved: true }] };
    const { fetch, sent } = fakeFetch(page([message], "n2", { included, meta: { fields: ["id"], include: ["agents"], requestId: "r1", history: "current" } }));
    const result = await client(fetch).conversations.messages.list("c/1", { limit: 1, sortDirection: "asc", include: ["agents"] });
    expectTypeOf(result).toEqualTypeOf<ConversationMessagePage>();
    expect(result.data).toEqual([message]);
    expect(result.included).toEqual(included);
    expect(result.meta.history).toBe("current");
    expect(calls(sent)).toEqual(["GET /v2/conversations/c%2F1/messages"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ limit: "1", sortDirection: "asc", include: "agents" });
  });

  it("iterates every message of the conversation", async () => {
    const { fetch, sent } = fakeFetch(page([{ id: "m1" }], "n2"), page([{ id: "m2" }], null));
    const ids: string[] = [];
    for await (const message of client(fetch).conversations.messages.iterate("c1", { fields: ["content"] })) ids.push(message.id);
    expect(ids).toEqual(["m1", "m2"]);
    expect(sent.map((r) => r.url.searchParams.get("fields"))).toEqual(["content", "content"]);
  });

  it("gets one message by its id", async () => {
    const { fetch, sent } = fakeFetch(record({ id: "m1", content: "Hello" }));
    const result = await client(fetch).conversations.messages.get("c1", "m1", { fields: ["content"] });
    expectTypeOf(result).toEqualTypeOf<ConversationMessageResult>();
    expect(result.data).toEqual({ id: "m1", content: "Hello" });
    expect(calls(sent)).toEqual(["GET /v2/conversations/c1/messages/m1"]);
  });
});

const SEARCH = {
  mode: "hybrid",
  totalRelation: "candidate_window",
  candidateWindow: 250,
  engines: { lexical: { status: "ok", candidates: 2, found: 40 }, semantic: { status: "ok", candidates: 3 } },
};
const searchPage = (data: unknown[], nextPageToken: string | null, extra: Record<string, unknown> = {}) =>
  json(200, {
    status: "success",
    data,
    nextPageToken,
    pagination: { limit: 10, returnedCount: data.length, hasMore: nextPageToken !== null },
    meta: { fields: ["id", "snippet"], include: [], requestId: "r1", search: SEARCH },
    ...extra,
  });

describe("conversations.search (V2)", () => {
  it("posts the parameters as the body, unchanged, and returns the page with its signals and meta", async () => {
    const hit = { id: "c1", contactName: "Ana", snippet: "I want a refund", score: 0.032, sources: ["lexical", "semantic"], scores: { lexical: 0.9, semanticDistance: 0.41 } };
    const included = { agents: [{ id: "ag1", name: "Support", resolved: true }] };
    const { fetch, sent } = fakeFetch(searchPage([hit], "s2", { included }));
    const result = await client(fetch).conversations.search({
      query: "refund",
      semanticQueries: ["customer asks for their money back"],
      mode: "hybrid",
      kind: "all",
      filters: {
        statuses: ["active", "finished"],
        operations: ["supervised"],
        platforms: ["whatsapp"],
        excludePlatforms: ["email"],
        assigneeIds: ["u1", "member@example.com", "team"],
        tags: { any: ["vip"], none: ["spam-test"] },
        hasPhone: true,
        dateField: "createdAt",
        from: "2030-01-01T00:00:00Z",
        to: "2030-02-01T00:00:00Z",
      },
      ranking: { lexicalWeight: 0.6, semanticWeight: 0.4, rrfK: 30, semanticThreshold: 0.7 },
      candidateLimit: 500,
      limit: 10,
      fields: ["contactName", "snippet", "score", "sources", "scores"],
      include: ["agents"],
    });
    expectTypeOf(result).toEqualTypeOf<ConversationSearchPage>();
    expectTypeOf(result.data[0]!).toEqualTypeOf<ConversationSearchHit>();
    expect(result).toEqual({
      data: [hit],
      nextPageToken: "s2",
      included,
      pagination: { limit: 10, returnedCount: 1, hasMore: true },
      meta: { fields: ["id", "snippet"], include: [], requestId: "r1", search: SEARCH },
    });
    expect(calls(sent)).toEqual(["POST /v2/conversations/search"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({});
    expect(sent[0]!.headers["content-type"]).toBe("application/json");
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(sent[0]!.body).toEqual({
      query: "refund",
      semanticQueries: ["customer asks for their money back"],
      mode: "hybrid",
      kind: "all",
      filters: {
        statuses: ["active", "finished"],
        operations: ["supervised"],
        platforms: ["whatsapp"],
        excludePlatforms: ["email"],
        assigneeIds: ["u1", "member@example.com", "team"],
        tags: { any: ["vip"], none: ["spam-test"] },
        hasPhone: true,
        dateField: "createdAt",
        from: "2030-01-01T00:00:00Z",
        to: "2030-02-01T00:00:00Z",
      },
      ranking: { lexicalWeight: 0.6, semanticWeight: 0.4, rrfK: 30, semanticThreshold: 0.7 },
      candidateLimit: 500,
      limit: 10,
      fields: ["contactName", "snippet", "score", "sources", "scores"],
      include: ["agents"],
    });
  });

  it("sends an empty body without parameters, leaves out what was not given, and sends ?workspace=", async () => {
    const { fetch, sent } = fakeFetch(searchPage([], null), searchPage([], null));
    const platic = client(fetch, { workspace: "ws-2" });
    const empty = await platic.conversations.search();
    await platic.conversations.search({ query: "*", pageToken: undefined, filters: { isFinished: false, from: "2026-11-01", to: "2026-11-30" } });
    expect(empty.nextPageToken).toBeNull();
    expect(empty).not.toHaveProperty("included");
    expect(sent.map((r) => r.body)).toEqual([{}, { query: "*", filters: { isFinished: false, from: "2026-11-01", to: "2026-11-30" } }]);
    expect(sent.map((r) => r.url.searchParams.get("workspace"))).toEqual(["ws-2", "ws-2"]);
  });

  it("reads a missing nextPageToken as the last page", async () => {
    const { fetch } = fakeFetch(
      json(200, {
        status: "success",
        data: [{ id: "c1" }],
        pagination: { limit: 10, returnedCount: 1, hasMore: false },
        meta: { fields: ["id"], include: [], requestId: null, search: SEARCH },
      }),
    );
    expect((await client(fetch).conversations.search({ query: "x" })).nextPageToken).toBeNull();
  });

  it("keeps the warnings of a hybrid search in which one engine failed", async () => {
    const warnings = [{ code: "SEARCH_ENGINE_FAILED", engine: "semantic", message: "The semantic search did not answer; the results are lexical only." }];
    const degraded = { ...SEARCH, engines: { lexical: { status: "ok", candidates: 1, found: 1 }, semantic: { status: "failed" } } };
    const { fetch } = fakeFetch(
      json(200, {
        status: "success",
        data: [{ id: "c1" }],
        nextPageToken: null,
        pagination: { limit: 10, returnedCount: 1, hasMore: false },
        meta: { fields: ["id"], include: [], requestId: "r1", search: degraded, warnings },
      }),
    );
    const result = await client(fetch).conversations.search({ query: "x" });
    expect(result.meta.warnings).toEqual(warnings);
    expectTypeOf(result.meta.warnings[0]!.engine).toEqualTypeOf<"lexical" | "semantic" | undefined>();
    expectTypeOf(result.meta.warnings[0]!.id).toEqualTypeOf<string | undefined>();
    expect(result.meta.search.engines.semantic?.status).toBe("failed");
  });
});

describe("conversations.iterateSearch (V2)", () => {
  it("follows nextPageToken with the same body, through a short or empty page, and stops at null", async () => {
    const { fetch, sent } = fakeFetch(searchPage([{ id: "a" }], "s2"), searchPage([], "s3"), searchPage([{ id: "b" }, { id: "c" }], null));
    const ids: string[] = [];
    for await (const hit of client(fetch).conversations.iterateSearch({ query: "invoice", mode: "lexical", limit: 2 })) ids.push(hit.id);
    expect(ids).toEqual(["a", "b", "c"]);
    expect(sent.map((r) => r.body)).toEqual([
      { query: "invoice", mode: "lexical", limit: 2 },
      { query: "invoice", mode: "lexical", limit: 2, pageToken: "s2" },
      { query: "invoice", mode: "lexical", limit: 2, pageToken: "s3" },
    ]);
  });

  it("asks for the next page only when the previous one is used up", async () => {
    const { fetch, sent } = fakeFetch(searchPage([{ id: "a" }, { id: "b" }], "s2"), searchPage([{ id: "c" }], null));
    for await (const hit of client(fetch).conversations.iterateSearch({ query: "x" })) {
      expect(hit.id).toBe("a");
      break;
    }
    expect(sent).toHaveLength(1);
  });

  it("throws instead of looping when the API repeats a token", async () => {
    const { fetch, sent } = fakeFetch(searchPage([{ id: "a" }], "same"), searchPage([{ id: "b" }], "same"));
    const ids: string[] = [];
    await expect(
      (async () => {
        for await (const hit of client(fetch).conversations.iterateSearch({ query: "x" })) ids.push(hit.id);
      })(),
    ).rejects.toThrow(/same nextPageToken twice/);
    expect(ids).toEqual(["a", "b"]);
    expect(sent).toHaveLength(2);
  });

  it("an expired session ends the iteration with GoneError SEARCH_SESSION_EXPIRED, without a retry", async () => {
    const { fetch, sent } = fakeFetch(searchPage([{ id: "a" }], "s2"), fail(410, "SEARCH_SESSION_EXPIRED", "The search session expired"));
    const ids: string[] = [];
    const error = await (async () => {
      for await (const hit of client(fetch).conversations.iterateSearch({ query: "x" })) ids.push(hit.id);
    })().catch((e: unknown) => e);
    expect(ids).toEqual(["a"]);
    expect(error).toBeInstanceOf(GoneError);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ status: 410, code: "SEARCH_SESSION_EXPIRED" });
    expect(sent).toHaveLength(2);
  });
});

describe("conversations.search errors (V2)", () => {
  it("a token from a changed query is InvalidRequestError INVALID_CURSOR, not retried", async () => {
    const { fetch, sent } = fakeFetch(fail(400, "INVALID_CURSOR", "The token belongs to another search"));
    const error = await client(fetch)
      .conversations.search({ query: "other", pageToken: "s2" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error).toMatchObject({
      status: 400,
      code: "INVALID_CURSOR",
      request: { operation: "searchConversationsV2", method: "POST", path: "/v2/conversations/search", attempts: 1 },
    });
    expect((error as InvalidRequestError).allowed).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it("a credential without access to conversations is PermissionDeniedError, for search and counts, not retried", async () => {
    const { fetch, sent } = fakeFetch(fail(403, "FORBIDDEN", "No access to conversations"));
    const platic = client(fetch);
    await expect(platic.conversations.search({ query: "x" })).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(platic.conversations.counts()).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(calls(sent)).toEqual(["POST /v2/conversations/search", "GET /v2/conversations/counts"]);
  });

  it("an unknown field is INVALID_FIELD, with the accepted ones in allowed", async () => {
    const { fetch } = fakeFetch(fail(400, "INVALID_FIELD", "Unknown field", { allowed: ["id", "snippet", "score"] }));
    const error = (await client(fetch)
      .conversations.search({ fields: ["snippet"] })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error.code).toBe("INVALID_FIELD");
    expect(error.allowed).toEqual(["id", "snippet", "score"]);
  });

  it("an invalid body is INVALID_REQUEST with its issues", async () => {
    const { fetch } = fakeFetch(fail(400, "INVALID_REQUEST", "Invalid body", { issues: [{ path: ["semanticQueries"], message: "Too many" }] }));
    const error = (await client(fetch)
      .conversations.search({ semanticQueries: ["a", "b", "c", "d", "e", "f"] })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error.issues).toEqual([{ path: ["semanticQueries"], message: "Too many" }]);
  });

  it("503 SEARCH_UNAVAILABLE is retried, and the next answer is returned", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "SEARCH_UNAVAILABLE", "Search is unavailable"), searchPage([{ id: "a" }], null));
    const result = await client(fetch).conversations.search({ query: "x", mode: "semantic" });
    expect(result.data).toEqual([{ id: "a" }]);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.body).toEqual(sent[0]!.body);
  });

  it("503 SEARCH_UNAVAILABLE on every attempt is ServiceUnavailableError after maxRetries", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "SEARCH_UNAVAILABLE", "Search is unavailable"));
    const error = await client(fetch, { maxRetries: 2 })
      .conversations.search({ query: "x" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toMatchObject({ status: 503, code: "SEARCH_UNAVAILABLE", request: { attempts: 3 } });
    expect(sent).toHaveLength(3);
  });

  it("a lost answer is retried: the search only reads", async () => {
    const { fetch, sent } = fakeFetch(dropped(), searchPage([], null));
    await client(fetch).conversations.search({ query: "x" });
    expect(sent).toHaveLength(2);
  });
});

describe("conversations.counts (V2)", () => {
  it("sends the filters and groupBy as the API reads them, and returns data and meta", async () => {
    const data = {
      total: 12,
      totalRelation: "exact",
      byOperation: { automatic: 9, supervised: 3 },
      byStatus: { active: 7, finished: 5 },
      byAgent: { ag1: 12 },
      byChannel: { "wb-1": 12 },
    };
    const { fetch, sent } = fakeFetch(json(200, { status: "success", data, meta: { requestId: "r9" } }));
    const result = await client(fetch).conversations.counts({
      contactId: "cli-1",
      channelId: "wb-1",
      agentId: "ag1",
      platform: "whatsapp",
      status: ["active", "finished"],
      operation: ["automatic", "supervised"],
      tags: ["vip", "billing"],
      assigneeId: "u1",
      kind: "chat",
      groupBy: ["operation", "status", "agent", "channel"],
    });
    expectTypeOf(result).toEqualTypeOf<ConversationCountsResult>();
    expect(result).toEqual({ data, meta: { requestId: "r9" } });
    expect(calls(sent)).toEqual(["GET /v2/conversations/counts"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({
      contactId: "cli-1",
      channelId: "wb-1",
      agentId: "ag1",
      platform: "whatsapp",
      status: "active,finished",
      operation: "automatic,supervised",
      tags: "vip,billing",
      assigneeId: "u1",
      kind: "chat",
      groupBy: "operation,status,agent,channel",
    });
    expect(sent[0]!.body).toBeUndefined();
  });

  it("sends no query without parameters (the API groups by operation), and empty lists are left out", async () => {
    const { fetch, sent } = fakeFetch(json(200, { status: "success", data: { total: 0, totalRelation: "exact", byOperation: {} } }));
    const result = await client(fetch).conversations.counts({ status: [], groupBy: [] });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({});
    expect(result).toEqual({ data: { total: 0, totalRelation: "exact", byOperation: {} }, meta: { requestId: null } });
  });

  it("is retried after a transient error: it only reads", async () => {
    const { fetch, sent } = fakeFetch(failWith(502, "bad gateway"), json(200, { status: "success", data: { total: 1, totalRelation: "exact" }, meta: { requestId: "r" } }));
    expect((await client(fetch).conversations.counts()).data.total).toBe(1);
    expect(sent).toHaveLength(2);
  });

  it("an answer without the envelope is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(json(200, { total: 1 }));
    await expect(client(fetch).conversations.counts()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });
});

const conversation = { id: "conv_1", status: "active", operation: "supervised", topic: "Refund for order 1042", tags: ["vip"] };
const actionMeta = (action: string, extra: Record<string, unknown> = {}) => ({
  fields: ["id", "status", "operation", "topic", "tags"],
  include: [],
  requestId: "req_1",
  resourceVersion: "v_2",
  action,
  changed: true,
  effects: {},
  replayed: false,
  ...extra,
});
const acted = (action: string, extra: Record<string, unknown> = {}, data: unknown = conversation, included?: unknown) =>
  json(200, { status: "success", data, meta: actionMeta(action, extra), ...(included ? { included } : {}) });
const keyOf = (request: { headers: Record<string, string> }) => request.headers["idempotency-key"];
const KEY = /^platic-sdk-[0-9a-f-]{36}$/;

describe("conversation actions (V2): request shape", () => {
  type Shape = {
    name: string;
    call: (platic: Platic) => Promise<unknown>;
    method: string;
    path: string;
    body: unknown;
    action: string;
  };
  const shapes: Shape[] = [
    {
      name: "update",
      call: (p) => p.conversations.update("conv_1", { topic: "Refund" }),
      method: "PATCH",
      path: "/v2/conversations/conv_1",
      body: { topic: "Refund" },
      action: "update",
    },
    {
      name: "tags.set",
      call: (p) => p.conversations.tags.set("conv_1", { tags: ["vip"] }),
      method: "PUT",
      path: "/v2/conversations/conv_1/tags",
      body: { tags: ["vip"] },
      action: "tags",
    },
    {
      name: "tags.update",
      call: (p) => p.conversations.tags.update("conv_1", { add: ["vip"], remove: ["lead"] }),
      method: "PATCH",
      path: "/v2/conversations/conv_1/tags",
      body: { add: ["vip"], remove: ["lead"] },
      action: "tags",
    },
    {
      name: "assignees.set",
      call: (p) => p.conversations.assignees.set("conv_1", { assigneeIds: ["ana@example.com"], assignedToTeam: false }),
      method: "PUT",
      path: "/v2/conversations/conv_1/assignees",
      body: { assigneeIds: ["ana@example.com"], assignedToTeam: false },
      action: "assignees",
    },
    {
      name: "assignees.update",
      call: (p) => p.conversations.assignees.update("conv_1", { add: ["luis@example.com"] }),
      method: "PATCH",
      path: "/v2/conversations/conv_1/assignees",
      body: { add: ["luis@example.com"] },
      action: "assignees",
    },
    { name: "pause", call: (p) => p.conversations.pause("conv_1"), method: "POST", path: "/v2/conversations/conv_1/pause", body: undefined, action: "pause" },
    { name: "resume", call: (p) => p.conversations.resume("conv_1"), method: "POST", path: "/v2/conversations/conv_1/resume", body: undefined, action: "resume" },
    {
      name: "resume with an instruction",
      call: (p) => p.conversations.resume("conv_1", { instruction: "Offer the Monday appointment." }),
      method: "POST",
      path: "/v2/conversations/conv_1/resume",
      body: { instruction: "Offer the Monday appointment." },
      action: "resume",
    },
    { name: "wait", call: (p) => p.conversations.wait("conv_1"), method: "POST", path: "/v2/conversations/conv_1/wait", body: undefined, action: "wait" },
    {
      name: "wait with an instruction",
      call: (p) => p.conversations.wait("conv_1", { instruction: "The refund was approved." }),
      method: "POST",
      path: "/v2/conversations/conv_1/wait",
      body: { instruction: "The refund was approved." },
      action: "wait",
    },
    { name: "finish", call: (p) => p.conversations.finish("conv_1"), method: "POST", path: "/v2/conversations/conv_1/finish", body: undefined, action: "finish" },
    { name: "archive", call: (p) => p.conversations.archive("conv_1"), method: "POST", path: "/v2/conversations/conv_1/archive", body: undefined, action: "archive" },
    { name: "reopen", call: (p) => p.conversations.reopen("conv_1"), method: "POST", path: "/v2/conversations/conv_1/reopen", body: undefined, action: "reopen" },
    {
      name: "setAgent",
      call: (p) => p.conversations.setAgent("conv_1", "agent_2"),
      method: "PUT",
      path: "/v2/conversations/conv_1/agent",
      body: { agentId: "agent_2" },
      action: "agent",
    },
    {
      name: "setSpam",
      call: (p) => p.conversations.setSpam("conv_1", { spam: true, blockContact: false }),
      method: "PUT",
      path: "/v2/conversations/conv_1/spam",
      body: { spam: true, blockContact: false },
      action: "spam",
    },
  ];

  for (const shape of shapes) {
    it(`${shape.name}: ${shape.method} ${shape.path} with its body, a retry key and no version`, async () => {
      const { fetch, sent } = fakeFetch(acted(shape.action));
      const result = (await shape.call(client(fetch))) as ConversationActionResult;
      expect(calls(sent)).toEqual([`${shape.method} ${shape.path}`]);
      expect(sent[0]!.body).toEqual(shape.body);
      expect(sent[0]!.headers["content-type"]).toBe(shape.body === undefined ? undefined : "application/json");
      expect(keyOf(sent[0]!)).toMatch(KEY);
      expect(sent[0]!.headers["if-resource-version"]).toBeUndefined();
      expect([...sent[0]!.url.searchParams.keys()]).toEqual([]);
      expect(result).toEqual({ data: conversation, meta: actionMeta(shape.action) });
    });
  }

  it("each call gets its own retry key", async () => {
    const { fetch, sent } = fakeFetch(acted("pause"));
    const platic = client(fetch);
    await platic.conversations.pause("conv_1");
    await platic.conversations.pause("conv_1");
    expect(keyOf(sent[0]!)).not.toBe(keyOf(sent[1]!));
  });

  it("sends fields, include and the client's workspace, and keeps included", async () => {
    const included = { agents: [{ id: "agent_2", name: "Sales", resolved: true }] };
    const { fetch, sent } = fakeFetch(acted("agent", { previousAgentId: "agent_1" }, conversation, included));
    const result = await client(fetch, { workspace: "w1" }).conversations.setAgent("conv_1", "agent_2", { fields: ["agentId", "status"], include: ["agents"] });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ fields: "agentId,status", include: "agents", workspace: "w1" });
    expect(result.included).toEqual(included);
  });

  it("encodes the conversation ID as one path segment", async () => {
    const { fetch, sent } = fakeFetch(acted("finish"));
    await client(fetch).conversations.finish("a/b?c");
    expect(sent[0]!.url.pathname).toBe("/v2/conversations/a%2Fb%3Fc/finish");
  });

  it("refuses an empty conversation ID before sending anything", async () => {
    const { fetch, sent } = fakeFetch(acted("archive"));
    await expect(client(fetch).conversations.archive("")).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });
});

describe("conversation actions (V2): expectedVersion", () => {
  it("update, tags.set and assignees.set send it as If-Resource-Version", async () => {
    const { fetch, sent } = fakeFetch(acted("update"));
    const platic = client(fetch);
    await platic.conversations.update("conv_1", { title: "Launch plan" }, { expectedVersion: "v_1" });
    await platic.conversations.tags.set("conv_1", { tags: [] }, { expectedVersion: "v_1" });
    await platic.conversations.assignees.set("conv_1", { assigneeIds: [] }, { expectedVersion: "v_1" });
    expect(sent.map((r) => r.headers["if-resource-version"])).toEqual(["v_1", "v_1", "v_1"]);
  });

  it("null or left out sends no version", async () => {
    const { fetch, sent } = fakeFetch(acted("update"));
    await client(fetch).conversations.update("conv_1", { topic: "Refund" }, { expectedVersion: null });
    expect(sent[0]!.headers["if-resource-version"]).toBeUndefined();
  });

  it("keeps the version and the retry key on every retry", async () => {
    const { fetch, sent } = fakeFetch(dropped(), fail(503, "ACTION_FAILED", "The outcome could not be confirmed", { retryable: true }), acted("tags", { replayed: true }));
    const result = await client(fetch).conversations.tags.set("conv_1", { tags: ["vip"] }, { expectedVersion: "v_1" });
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map(keyOf)).size).toBe(1);
    expect(sent.map((r) => r.headers["if-resource-version"])).toEqual(["v_1", "v_1", "v_1"]);
    expect(sent.map((r) => r.body)).toEqual([{ tags: ["vip"] }, { tags: ["vip"] }, { tags: ["vip"] }]);
    expect(result.meta.replayed).toBe(true);
  });

  it("an action that takes no version refuses one before sending anything", async () => {
    const { fetch, sent } = fakeFetch(acted("pause"));
    await expect(client(fetch).conversations.pause("conv_1", { expectedVersion: "v_1" } as never)).rejects.toThrow(/takes no expectedVersion/);
    await expect(client(fetch).conversations.tags.update("conv_1", { add: ["vip"] }, { expectedVersion: "v_1" } as never)).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });

  it("refuses a version that is not one the API returns", async () => {
    const { fetch, sent } = fakeFetch(acted("update"));
    await expect(client(fetch).conversations.update("conv_1", { topic: "Refund" }, { expectedVersion: "bad version\n" })).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });

  it("a stale version is PreconditionFailedError VERSION_MISMATCH with currentVersion, never retried", async () => {
    const { fetch, sent } = fakeFetch(fail(412, "VERSION_MISMATCH", "The conversation changed", { currentVersion: "v_3" }));
    const error = await client(fetch)
      .conversations.update("conv_1", { topic: "Refund" }, { expectedVersion: "v_1" })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PreconditionFailedError);
    expect(error).toMatchObject({ status: 412, code: "VERSION_MISMATCH", currentVersion: "v_3" });
    expect(sent).toHaveLength(1);
  });
});

describe("conversation actions (V2): retries", () => {
  it("retries a lost answer, a 503 ACTION_FAILED and a 503 CONTINUE_FAILED with the same key and body", async () => {
    const { fetch, sent } = fakeFetch(
      dropped(),
      fail(503, "CONTINUE_FAILED", "The reply could not be started", { retryable: true }),
      fail(503, "ACTION_FAILED", "The outcome could not be confirmed", { retryable: true }),
      acted("resume", { replayed: true }),
    );
    const result = await client(fetch, { maxRetries: 3 }).conversations.resume("conv_1", { instruction: "Confirm the booking." });
    expect(sent).toHaveLength(4);
    expect(new Set(sent.map(keyOf)).size).toBe(1);
    expect(keyOf(sent[0]!)).toMatch(KEY);
    expect(sent.every((r) => JSON.stringify(r.body) === '{"instruction":"Confirm the booking."}')).toBe(true);
    expect(result.meta.replayed).toBe(true);
  });

  it("throws ServiceUnavailableError ACTION_FAILED with details.retryable once the retries run out", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "ACTION_FAILED", "The outcome could not be confirmed", { retryable: true }));
    const error = await client(fetch, { maxRetries: 1 })
      .conversations.archive("conv_1")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toMatchObject({ code: "ACTION_FAILED", details: { retryable: true } });
    expect(sent).toHaveLength(2);
  });

  it("asks again with the same key while an earlier attempt is still running (IDEMPOTENCY_IN_PROGRESS)", async () => {
    const inProgress = () => fail(409, "IDEMPOTENCY_IN_PROGRESS", "The first request is still running");
    const { fetch, sent } = fakeFetch("hang", inProgress(), acted("finish", { replayed: true }));
    const result = await client(fetch, { timeoutMs: 20 }).conversations.finish("conv_1");
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map(keyOf)).size).toBe(1);
    expect(result.meta.replayed).toBe(true);
  });

  it("resume and wait ask again with the same key while a previous reply is still stopping (AGENT_STOPPING)", async () => {
    for (const method of ["resume", "wait"] as const) {
      const { fetch, sent } = fakeFetch(fail(409, "AGENT_STOPPING", "A previous reply is still stopping"), acted(method));
      await client(fetch).conversations[method]("conv_1", { instruction: "Offer a call." });
      expect(sent).toHaveLength(2);
      expect(keyOf(sent[0]!)).toBe(keyOf(sent[1]!));
      expect(sent[1]!.body).toEqual({ instruction: "Offer a call." });
    }
  });

  it("gives up after maxRetries and throws the conflict", async () => {
    const { fetch, sent } = fakeFetch(fail(409, "AGENT_STOPPING", "A previous reply is still stopping"));
    const error = await client(fetch, { maxRetries: 2 })
      .conversations.resume("conv_1")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("AGENT_STOPPING");
    expect(sent).toHaveLength(3);
  });

  it("AGENT_STOPPING is not asked again by the other actions", async () => {
    const { fetch, sent } = fakeFetch(fail(409, "AGENT_STOPPING", "A previous reply is still stopping"));
    await expect(client(fetch).conversations.setAgent("conv_1", "agent_2")).rejects.toMatchObject({ code: "AGENT_STOPPING" });
    expect(sent).toHaveLength(1);
  });

  for (const [code, status] of [
    ["IDEMPOTENCY_KEY_REUSED", 409],
    ["CASE_OPEN", 409],
    ["CONVERSATION_ARCHIVED", 409],
    ["CONVERSATION_BUSY", 409],
    ["STATUS_TRANSITION_NOT_ALLOWED", 409],
    ["THREAD_CLOSED", 409],
    ["NO_ACTIVE_AGENT", 409],
    ["UNKNOWN_TAG", 422],
    ["INVALID_ASSIGNEE", 422],
  ] as const) {
    it(`${status} ${code} is thrown at once, never retried`, async () => {
      const { fetch, sent } = fakeFetch(fail(status, code));
      await expect(client(fetch).conversations.pause("conv_1")).rejects.toMatchObject({ status, code });
      expect(sent).toHaveLength(1);
    });
  }
});

describe("conversation actions (V2): errors", () => {
  it("CASE_OPEN is a ConflictError with caseIds", async () => {
    const { fetch } = fakeFetch(fail(409, "CASE_OPEN", "The conversation has an open case", { caseIds: ["case_1"] }));
    const error = (await client(fetch)
      .conversations.archive("conv_1")
      .catch((caught: unknown) => caught)) as ConflictError;
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.caseIds).toEqual(["case_1"]);
  });

  it("UNKNOWN_TAG is an InvalidConfigError with unknownTags and availableTags", async () => {
    const { fetch } = fakeFetch(fail(422, "UNKNOWN_TAG", "Unknown tag", { unknownTags: ["gold"], availableTags: ["vip"] }));
    const error = (await client(fetch)
      .conversations.tags.set("conv_1", { tags: ["gold"] })
      .catch((caught: unknown) => caught)) as InvalidConfigError;
    expect(error).toBeInstanceOf(InvalidConfigError);
    expect(error.unknownTags).toEqual(["gold"]);
    expect(error.details.availableTags).toEqual(["vip"]);
  });

  it("INVALID_ASSIGNEE is an InvalidConfigError with invalidAssigneeIds", async () => {
    const { fetch } = fakeFetch(fail(422, "INVALID_ASSIGNEE", "Not an active member", { invalidAssigneeIds: ["eve@example.com"] }));
    const error = (await client(fetch)
      .conversations.assignees.update("conv_1", { add: ["eve@example.com"] })
      .catch((caught: unknown) => caught)) as InvalidConfigError;
    expect(error.invalidAssigneeIds).toEqual(["eve@example.com"]);
    expect(error.unknownTags).toEqual([]);
  });

  it("a missing conversation is NotFoundError CONVERSATION_NOT_FOUND", async () => {
    const { fetch } = fakeFetch(fail(404, "CONVERSATION_NOT_FOUND"));
    await expect(client(fetch).conversations.reopen("conv_x")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("a read-only credential is PermissionDeniedError", async () => {
    const { fetch } = fakeFetch(fail(403, "FORBIDDEN"));
    await expect(client(fetch).conversations.setSpam("conv_1", { spam: false })).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("an answer without the envelope is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(json(200, { id: "conv_1" }));
    await expect(client(fetch).conversations.pause("conv_1")).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });
});

describe("conversation actions (V2): response typing", () => {
  it("returns the conversation afterwards with meta typed from the OpenAPI", async () => {
    const { fetch } = fakeFetch(acted("update", { changed: false, effects: { updatedFields: [] }, warnings: [{ code: "W", message: "m" }] }));
    const result = await client(fetch).conversations.update("conv_1", { topic: "Refund for order 1042" });
    expectTypeOf(result).toEqualTypeOf<ConversationActionResult>();
    expectTypeOf(result.data).toEqualTypeOf<Conversation>();
    expectTypeOf(result.meta.resourceVersion).toEqualTypeOf<string | null>();
    expectTypeOf(result.meta.changed).toEqualTypeOf<boolean>();
    expectTypeOf(result.meta.replayed).toEqualTypeOf<boolean>();
    expectTypeOf(result.meta.action).toEqualTypeOf<"update" | "tags" | "assignees" | "pause" | "resume" | "wait" | "finish" | "archive" | "reopen" | "agent" | "spam">();
    expect(result.meta).toMatchObject({ action: "update", changed: false, effects: { updatedFields: [] }, resourceVersion: "v_2" });
    expect("included" in result).toBe(false);
  });

  it("the bodies are typed from the OpenAPI", () => {
    const platic = client(fakeFetch(acted("spam")).fetch);
    // @ts-expect-error spam is required
    void platic.conversations.setSpam("conv_1", { blockContact: true }).catch(() => undefined);
    // @ts-expect-error tags.set takes the list in `tags`
    void platic.conversations.tags.set("conv_1", { add: ["vip"] }).catch(() => undefined);
    // @ts-expect-error update takes topic and title only
    void platic.conversations.update("conv_1", { status: "finished" }).catch(() => undefined);
    // @ts-expect-error pause takes no expectedVersion
    void platic.conversations.pause("conv_1", { expectedVersion: "v_1" }).catch(() => undefined);
    // @ts-expect-error bulk takes the actions it supports only
    void platic.conversations.bulk({ action: "reopen", conversationIds: ["conv_1"] }).catch(() => undefined);
  });
});

describe("conversations.bulk (V2)", () => {
  const results = [
    { id: "conv_1", ok: true, changed: true, effects: { added: ["vip"], removed: [] } },
    { id: "conv_2", ok: false, error: { code: "CONVERSATION_NOT_FOUND", message: "Not found" } },
  ];
  const bulkAnswer = (replayed = false) => json(200, { status: "success", data: { results }, meta: { requestId: "req_1", action: "tags", replayed } });

  it("POST /v2/conversations/bulk with the action, the IDs and the input, and a retry key", async () => {
    const { fetch, sent } = fakeFetch(bulkAnswer());
    const params: ConversationBulkParams = { action: "tags", conversationIds: ["conv_1", "conv_2"], input: { mode: "patch", add: ["vip"] } };
    const result = await client(fetch).conversations.bulk(params);
    expectTypeOf(result).toEqualTypeOf<ConversationBulkResult>();
    expect(calls(sent)).toEqual(["POST /v2/conversations/bulk"]);
    expect(sent[0]!.body).toEqual(params);
    expect(keyOf(sent[0]!)).toMatch(KEY);
    expect(sent[0]!.headers["if-resource-version"]).toBeUndefined();
    expect(result).toEqual({ data: { results }, meta: { requestId: "req_1", action: "tags", replayed: false } });
  });

  it("each result is narrowed by ok", async () => {
    const { fetch } = fakeFetch(bulkAnswer());
    const { data } = await client(fetch).conversations.bulk({ action: "archive", conversationIds: ["conv_1", "conv_2"] });
    const failed = data.results.flatMap((result) => (result.ok ? [] : [`${result.id}:${result.error.code}`]));
    const changed = data.results.flatMap((result) => (result.ok && result.changed ? [result.id] : []));
    expect(failed).toEqual(["conv_2:CONVERSATION_NOT_FOUND"]);
    expect(changed).toEqual(["conv_1"]);
  });

  it("retries a lost answer with the same key and body, and reports the replay", async () => {
    const { fetch, sent } = fakeFetch(dropped(), bulkAnswer(true));
    const result = await client(fetch).conversations.bulk({ action: "pause", conversationIds: ["conv_1"] });
    expect(sent).toHaveLength(2);
    expect(keyOf(sent[0]!)).toBe(keyOf(sent[1]!));
    expect(sent[1]!.body).toEqual({ action: "pause", conversationIds: ["conv_1"] });
    expect(result.meta.replayed).toBe(true);
  });

  it("refuses a missing body before sending anything", async () => {
    const { fetch, sent } = fakeFetch(bulkAnswer());
    await expect(client(fetch).conversations.bulk(undefined as never)).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });
});
