import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  InvalidRequestError,
  Platic,
  PlaticTimeoutError,
  PlaticUsageError,
  type ClientOptions,
  type DocSearchHit,
  type ProductDoc,
  type SearchConversationsPage,
  type UsageActors,
  type UsageConversations,
  type UsageCredentials,
  type UsageMessages,
  type UsagePeriod,
  type UsageQuery,
  type UsageQueryCsv,
  type UsageSummary,
  type WorkspaceList,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

afterEach(() => {
  vi.useRealTimers();
});

describe("usage", () => {
  it("summary and period return the one workspace's metrics from `data`", async () => {
    const summary = { workspaceId: "ws1", range: { startDate: "2030-01-01", endDate: "2030-01-31" }, messages: { total: 10 } };
    const period = { workspaceId: "ws1", plan: "pro", billingPeriod: { start: "2030-01-01", end: "2030-01-31" } };
    const { fetch, sent } = fakeFetch(ok(summary), ok(period));
    const platic = client(fetch);
    const read = await platic.usage.summary({ startDate: "2030-01-01T00:00:00-06:00" });
    expectTypeOf(read).toEqualTypeOf<UsageSummary>();
    expect(read).toEqual(summary);
    const current = await platic.usage.period();
    expectTypeOf(current).toEqualTypeOf<UsagePeriod>();
    expect(current).toEqual(period);
    expect(calls(sent)).toEqual(["GET /v1/usage/summary", "GET /v1/usage/period"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ startDate: "2030-01-01T00:00:00-06:00" });
  });

  it("messages, conversations and actors return `data` as it is, in the client's workspace", async () => {
    const messagesData = { workspaceId: "ws1", groupBy: "channel", daily: [], summary: { total: 3 } };
    const conversationsData = { workspaceId: "ws1", breakdown: "agent", total: 2 };
    const actorsData = { workspaceId: "ws1", byKind: [], byUser: [] };
    const { fetch, sent } = fakeFetch(ok(messagesData), ok(conversationsData), ok(actorsData));
    const platic = client(fetch, { workspace: "ws1" });
    const messages = await platic.usage.messages({ groupBy: "channel", mode: "fast", universe: "all" });
    expectTypeOf(messages).toEqualTypeOf<UsageMessages>();
    expect(messages).toEqual(messagesData);
    const conversations = await platic.usage.conversations({ breakdown: "agent" });
    expectTypeOf(conversations).toEqualTypeOf<UsageConversations>();
    expect(conversations).toEqual(conversationsData);
    const actors = await platic.usage.actors();
    expectTypeOf(actors).toEqualTypeOf<UsageActors>();
    expect(actors).toEqual(actorsData);
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([
      { workspace: "ws1", groupBy: "channel", mode: "fast", universe: "all" },
      { workspace: "ws1", breakdown: "agent" },
      { workspace: "ws1" },
    ]);
  });

  it("an answer in the old shape, grouped by workspace, is UNEXPECTED_RESPONSE; reads are repeated after a 503", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), json(200, { workspaces: [{ id: "ws1", name: "Main", usageSummary: {} }] }), json(200, { usagePeriod: {} }));
    const platic = client(fetch);
    await expect(platic.usage.summary()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
    await expect(platic.usage.period()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
    expect(sent).toHaveLength(3);
  });

  it("a range the API refuses is InvalidRequestError", async () => {
    const { fetch } = fakeFetch(failWith(400, "mode full covers up to 92 days"));
    await expect(client(fetch).usage.messages({ mode: "full", startDate: "2029-01-01T00:00:00Z" })).rejects.toBeInstanceOf(InvalidRequestError);
  });
});

describe("usage.query, queryCsv and credentials", () => {
  const queryData = {
    workspaceId: "ws1",
    start: "2030-01-01T06:00:00.000Z",
    end: "2030-01-03T05:59:59.999Z",
    groupBy: ["day", "origin"],
    universe: "all",
    valueColumn: "messages",
    filters: {},
    timeZone: "America/Mexico_City",
    rows: [
      { day: "2030-01-01", origin: "", originLabel: "Sin dato", messages: 7 },
      { day: "2030-01-02", origin: "api", originLabel: "API, MCP y SDK", messages: 3 },
    ],
    total: 10,
    dimensionsSince: "2030-01-02",
    restrictedTo: {},
    freshness: { source: "daily_aggregations", lastUpdated: null, expectedLagSeconds: 30 },
    generatedAt: "2030-01-03T00:00:00.000Z",
  };

  it("query sends groupBy and each filter as comma-separated lists and returns `data` as it is", async () => {
    const { fetch, sent } = fakeFetch(ok(queryData), ok(queryData), ok(queryData));
    const platic = client(fetch, { workspace: "ws1" });
    const read = await platic.usage.query({ start: "2030-01-01", end: "2030-01-02", groupBy: ["day", "origin"], filters: { origin: ["api", "agent"] } });
    expectTypeOf(read).toEqualTypeOf<UsageQuery>();
    expect(read).toEqual(queryData);
    await platic.usage.query({ groupBy: "hour", universe: "billable", filters: { channelType: ["whatsapp"], actingVia: [] } });
    await platic.usage.query();
    expect(calls(sent)).toEqual(["GET /v1/usage/query", "GET /v1/usage/query", "GET /v1/usage/query"]);
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([
      { workspace: "ws1", start: "2030-01-01", end: "2030-01-02", groupBy: "day,origin", origin: "api,agent" },
      { workspace: "ws1", groupBy: "hour", universe: "billable", channelType: "whatsapp" },
      { workspace: "ws1" },
    ]);
    expect(sent[0]!.headers.accept).toBe("application/json");
  });

  it("a filter value with a comma, empty or not in a list is refused before anything is sent", async () => {
    const { fetch, sent } = fakeFetch(ok(queryData));
    const platic = client(fetch);
    await expect(platic.usage.query({ filters: { agent: ["a,b"] } })).rejects.toThrow(PlaticUsageError);
    await expect(platic.usage.query({ filters: { agent: [""] } })).rejects.toThrow("filters.agent");
    await expect(platic.usage.queryCsv({ filters: { credential: "k1" as unknown as string[] } })).rejects.toThrow("must be a list");
    expect(sent).toHaveLength(0);
  });

  it("a combination the aggregates cannot answer is InvalidRequestError with its code", async () => {
    const { fetch } = fakeFetch(fail(400, "UNSUPPORTED_COMBINATION", "Time (day or hour) crosses with one dimension, never two dimensions together"));
    await expect(client(fetch).usage.query({ groupBy: ["origin", "agent"] })).rejects.toMatchObject({ code: "UNSUPPORTED_COMBINATION", status: 400 });
  });

  it("queryCsv asks for text/csv and returns the file, its name and dimensionsSince; repeated after a 503", async () => {
    const file = 'day,origin,originLabel,messages\n2030-01-01,,Sin dato,7\n2030-01-02,api,"API, MCP y SDK",3\n';
    const csv = new Response(file, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="uso-day-origin-2030-01-01-2030-01-02.csv"',
        "x-dimensions-since": "2030-01-02",
      },
    });
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), csv);
    const read = await client(fetch).usage.queryCsv({ start: "2030-01-01", end: "2030-01-02", groupBy: ["day", "origin"] });
    expectTypeOf(read).toEqualTypeOf<UsageQueryCsv>();
    expect(read).toEqual({ csv: file, filename: "uso-day-origin-2030-01-01-2030-01-02.csv", dimensionsSince: "2030-01-02" });
    expect(sent).toHaveLength(2);
    expect(Object.fromEntries(sent[1]!.url.searchParams)).toEqual({ start: "2030-01-01", end: "2030-01-02", groupBy: "day,origin", format: "csv" });
    expect(sent[1]!.headers.accept).toBe("text/csv");
  });

  it("queryCsv without the headers has no name nor dimensionsSince; an error answers as JSON and throws", async () => {
    const { fetch } = fakeFetch(new Response("messages\n10\n", { status: 200 }), fail(403, "FORBIDDEN", "Missing dashboard permission"));
    const platic = client(fetch);
    expect(await platic.usage.queryCsv()).toEqual({ csv: "messages\n10\n", filename: null, dimensionsSince: null });
    await expect(platic.usage.queryCsv()).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("credentials returns the keys and OAuth clients, restricted to your own without the plan permission", async () => {
    const data = {
      workspaceId: "ws1",
      range: { start: "2030-01-01T06:00:00.000Z", end: "2030-02-01T05:59:59.999Z" },
      restrictedTo: "self",
      credentials: [
        {
          credentialId: "k1",
          credentialType: "api_key",
          name: "Production",
          active: true,
          ownerUserId: "u1",
          ownerEmail: "ana@example.com",
          createdAt: "2029-12-01T00:00:00.000Z",
          lastUsedAt: "2030-01-31T18:00:00.000Z",
          lastClientKind: "sdk",
          requestsTotal: 120,
          requests: 20,
          errors: 1,
          days: [{ date: "2030-01-31", requests: 20, errors: 1, byRoute: { "GET /v1/agents": 19, "GET other": 1 } }],
        },
      ],
      generatedAt: "2030-02-01T00:00:00.000Z",
    };
    const { fetch, sent } = fakeFetch(ok(data), ok(data));
    const platic = client(fetch);
    const read = await platic.usage.credentials({ start: "2030-01-01", end: "2030-01-31" });
    expectTypeOf(read).toEqualTypeOf<UsageCredentials>();
    expect(read).toEqual(data);
    await platic.usage.credentials();
    expect(sent.map((r) => `${r.url.pathname}?${r.url.searchParams}`)).toEqual(["/v1/usage/credentials?start=2030-01-01&end=2030-01-31", "/v1/usage/credentials?"]);
  });

  it("actors sends universe and types restrictedTo", async () => {
    const data = { workspaceId: "ws1", universe: "billable", actors: { workspaceUsers: [{ userId: "u1", email: null, messages: 2 }] }, restrictedTo: { workspaceUsers: "self" } };
    const { fetch, sent } = fakeFetch(ok(data));
    const read = await client(fetch).usage.actors({ universe: "billable" });
    expect(read.restrictedTo).toEqual({ workspaceUsers: "self" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ universe: "billable" });
  });
});

describe("search.conversations and iterate", () => {
  const answer = (page: number, ids: string[], more: boolean, extra: Record<string, unknown> = {}) =>
    json(200, {
      success: true,
      mode: "hybrid",
      matchCount: 5,
      candidateCount: 5,
      totalFound: 5,
      totalRelation: "lower_bound",
      returnedCount: ids.length,
      truncated: false,
      fields: ["conversationId"],
      results: ids.map((conversationId) => ({ conversationId })),
      pagination: { currentPage: page, totalPages: 3, pageSize: 2, hasNextPage: more, hasPreviousPage: page > 1, candidateWindow: 250 },
      warnings: [],
      tookMs: 5,
      ...extra,
    });

  it("takes camelCase, sends the API's snake_case and returns a page with total; repeated after a lost answer, without a key", async () => {
    const { fetch, sent } = fakeFetch(dropped(), answer(1, ["a", "b"], true));
    const found = await client(fetch).search.conversations({
      query: "reembolso",
      semanticQueries: ["quiere su dinero de vuelta"],
      filters: { dateField: "creationDate", channelIds: ["wb-1"], isFinished: false },
      limit: 2,
      maxSnippetChars: 80,
      ranking: { lexicalWeight: 0.7 },
    });
    expectTypeOf(found).toEqualTypeOf<SearchConversationsPage>();
    expect(found).toMatchObject({ data: [{ conversationId: "a" }, { conversationId: "b" }], nextPageToken: "p:2", total: 5, totalIsExact: false, csv: null, warnings: [] });
    expect(found.meta).toMatchObject({ mode: "hybrid", tookMs: 5 });
    expect(found.meta).not.toHaveProperty("results");
    expect(calls(sent)).toEqual(["POST /v1/search/conversations", "POST /v1/search/conversations"]);
    const body = {
      query: "reembolso",
      semantic_queries: ["quiere su dinero de vuelta"],
      filters: { date_field: "creationDate", channel_ids: ["wb-1"], is_finished: false },
      page_size: 2,
      ranking: { lexical_weight: 0.7 },
      response: { max_snippet_chars: 80 },
    };
    expect(sent.map((r) => [r.body, r.headers["idempotency-key"]])).toEqual([
      [body, undefined],
      [body, undefined],
    ]);
  });

  it("iterate walks the pages by number and stops at the last one", async () => {
    const { fetch, sent } = fakeFetch(answer(1, ["a", "b"], true), answer(2, ["c"], false));
    const ids: string[] = [];
    for await (const result of client(fetch).search.iterate({ query: "x", limit: 2 })) ids.push(String(result.conversationId));
    expect(ids).toEqual(["a", "b", "c"]);
    expect(sent.map((r) => (r.body as { page?: number }).page)).toEqual([undefined, 2]);
  });

  it("does not offer a page past candidateLimit, and returns the CSV", async () => {
    const { fetch } = fakeFetch(
      answer(1, ["a", "b"], true, {
        pagination: { currentPage: 1, totalPages: 9, pageSize: 2, hasNextPage: true, hasPreviousPage: false, candidateWindow: 3 },
        export: { url: "https://files.example/r.csv", filename: "r.csv" },
      }),
    );
    const found = await client(fetch).search.conversations({ query: "x", limit: 2, exportCsv: { maxRows: 10 } });
    expect(found.nextPageToken).toBeNull();
    expect(found.csv).toEqual({ url: "https://files.example/r.csv", filename: "r.csv" });
  });

  it("waits 130 s unless the call says otherwise", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    let outcome: unknown = "pending";
    const pending = client(fetch, { timeoutMs: 15, maxRetries: 0 })
      .search.conversations({ query: "x" })
      .then(
        () => (outcome = "answered"),
        (error: unknown) => (outcome = error),
      );
    await vi.advanceTimersByTimeAsync(129_999);
    expect(outcome).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(outcome).toBeInstanceOf(PlaticTimeoutError);
  });
});

describe("workspaces and docs", () => {
  it("workspaces.list returns the workspaces of `data` with active, requires_workspace_argument and credential", async () => {
    const workspaces = [
      { id: "ws1", name: "Main" },
      { id: "ws2", name: "Other" },
    ];
    const credential = { type: "api_key", scopes: ["read"] };
    const { fetch, sent } = fakeFetch(json(200, { status: "success", data: workspaces, active: null, requires_workspace_argument: true, credential }));
    const result = await client(fetch).workspaces.list();
    expectTypeOf(result).toEqualTypeOf<WorkspaceList>();
    expect(result).toEqual({ active: null, requires_workspace_argument: true, credential, workspaces } as unknown as WorkspaceList);
    expect(result).not.toHaveProperty("count");
    expect(calls(sent)).toEqual(["GET /v1/workspaces"]);
  });

  it("docs.search sends q and limit; docs.get sends the id, encoded, and offset", async () => {
    const hits = [{ id: "guias/whatsapp", title: "WhatsApp", snippet: "Conecta tu número" }] as unknown as DocSearchHit[];
    const page = { id: "guias/whatsapp", content: "…", nextOffset: null } as unknown as ProductDoc;
    const { fetch, sent } = fakeFetch(ok(hits), ok(page));
    const platic = client(fetch);
    const found = await platic.docs.search("conectar WhatsApp", { limit: 3 });
    expectTypeOf(found).toEqualTypeOf<DocSearchHit[]>();
    expect(found).toEqual(hits);
    const read = await platic.docs.get("guias/whatsapp", { offset: 4000 });
    expectTypeOf(read).toEqualTypeOf<ProductDoc>();
    expect(read).toEqual(page);
    expect(calls(sent)).toEqual(["GET /v1/docs/search", "GET /v1/docs/guias%2Fwhatsapp"]);
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([{ q: "conectar WhatsApp", limit: "3" }, { offset: "4000" }]);
  });
});
