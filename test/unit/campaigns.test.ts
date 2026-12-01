import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  InvalidRequestError,
  NotFoundError,
  Platic,
  PlaticConnectionError,
  PlaticTimeoutError,
  ServiceUnavailableError,
  type Campaign,
  type CampaignAudienceAddition,
  type CampaignAudienceMember,
  type CampaignAudienceRemoval,
  type CampaignDeletion,
  type CampaignSendResult,
  type CampaignUpdate,
  type ClientOptions,
  type Page,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok, page as pageOf } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const campaign = (id: string) => ({ id, title: `Campaña ${id}`, category: "MARKETING", platform: "whatsapp", templateName: "venta" }) as unknown as Campaign;

afterEach(() => {
  vi.useRealTimers();
});

describe("campaigns.list, iterate and get", () => {
  it("list returns the page of `data` with nextPageToken, and iterate follows it", async () => {
    const { fetch, sent } = fakeFetch(pageOf([campaign("a")], "k2"), pageOf([campaign("b")]));
    const platic = client(fetch);
    const page = await platic.campaigns.list({ sortBy: "lastUpdate", sortDirection: "desc" });
    expectTypeOf(page).toEqualTypeOf<Page<Campaign>>();
    expect(page).toEqual({ data: [campaign("a")], nextPageToken: "k2" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ sortBy: "lastUpdate", sortDirection: "desc" });
    const ids: string[] = [];
    for await (const item of platic.campaigns.iterate()) ids.push(item.id);
    expect(ids).toEqual(["b"]);
  });

  it("get returns the campaign in `data`; a missing one is the API's NotFoundError", async () => {
    const { fetch, sent } = fakeFetch(ok(campaign("a")), failWith(404, "Campaign not found"));
    const platic = client(fetch);
    const read = await platic.campaigns.get("a/1");
    expectTypeOf(read).toEqualTypeOf<Campaign>();
    expect(read).toEqual(campaign("a"));
    expect(sent[0]!.url.pathname).toBe("/v1/campaigns/a%2F1");
    await expect(platic.campaigns.get("gone")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("an answer in the old shape, grouped by workspace, is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(json(200, { workspaces: [{ id: "ws1", name: "Main", campaigns: [] }] }));
    await expect(client(fetch).campaigns.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });
});

describe("campaigns.create, update and delete", () => {
  it("create is sent once: a 503 is not retried, since a repeat would make a second campaign", async () => {
    const created = campaign("new");
    const okCall = fakeFetch(ok(created, 201));
    const result = await client(okCall.fetch).campaigns.create({ title: "Venta", category: "marketing", templateName: "venta" });
    expectTypeOf(result).toEqualTypeOf<Campaign>();
    expect(result).toEqual(created);
    expect(okCall.sent[0]!.body).toEqual({ title: "Venta", category: "marketing", templateName: "venta" });
    expect(okCall.sent[0]!.headers["idempotency-key"]).toBeUndefined();

    const busy = fakeFetch(failWith(503, "busy"), ok(created, 201));
    await expect(client(busy.fetch).campaigns.create({ title: "Venta", category: "marketing" })).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(busy.sent).toHaveLength(1);
  });

  it("create and update send the template's language; only language in update reads the campaign's template again", async () => {
    const created = { ...campaign("new"), language: "en_US", wabaId: "waba_1" };
    const update = { id: "new", owners: [], language: "es_MX", wabaId: "waba_1", lastUpdate: "2030-01-02T00:00:00.000Z" } as CampaignUpdate;
    const { fetch, sent } = fakeFetch(ok(created, 201), ok(update));
    const platic = client(fetch);
    await expect(platic.campaigns.create({ title: "Venta", category: "MARKETING", templateName: "venta", language: "en_US" })).resolves.toMatchObject({ language: "en_US" });
    await expect(platic.campaigns.update("new", { language: "es_MX" })).resolves.toEqual(update);
    expect(sent.map((request) => request.body)).toEqual([{ title: "Venta", category: "MARKETING", templateName: "venta", language: "en_US" }, { language: "es_MX" }]);
  });

  it("a template it cannot use is InvalidRequestError with its code: missing, without that language, or not approved", async () => {
    const { fetch, sent } = fakeFetch(
      fail(400, "TEMPLATE_NOT_FOUND", "WhatsAppTemplate not found: nope in any waba for workspace: ws1", { name: "nope" }),
      fail(400, "TEMPLATE_NOT_FOUND", 'WhatsAppTemplate "venta" has no "fr" version.', { language: "fr", languages: ["es_MX", "en_US"] }),
      fail(400, "TEMPLATE_NOT_APPROVED", 'WhatsAppTemplate "venta" (es_MX) is not available for sending (status: PAUSED)', { status: "PAUSED", name: "venta", language: "es_MX" }),
    );
    const platic = client(fetch);
    const missing = await platic.campaigns.create({ title: "Venta", category: "marketing", templateName: "nope" }).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(InvalidRequestError);
    expect(missing).toMatchObject({ code: "TEMPLATE_NOT_FOUND", details: { name: "nope" } });
    await expect(platic.campaigns.update("a", { language: "fr" })).rejects.toMatchObject({ code: "TEMPLATE_NOT_FOUND", details: { languages: ["es_MX", "en_US"] } });
    await expect(platic.campaigns.create({ title: "Venta", category: "marketing", templateName: "venta" })).rejects.toMatchObject({
      code: "TEMPLATE_NOT_APPROVED",
      details: { status: "PAUSED", name: "venta", language: "es_MX" },
    });
    expect(sent).toHaveLength(3);
  });

  it("update is repeated after a lost answer; delete is sent once", async () => {
    const update = { id: "a", title: "Venta final", lastUpdate: "2030-01-02T00:00:00.000Z" } as unknown as CampaignUpdate;
    const deletion: CampaignDeletion = { id: "a", lastUpdate: "2030-01-02T00:00:00.000Z" } as CampaignDeletion;
    const { fetch, sent } = fakeFetch(dropped(), ok(update), dropped(), ok(deletion));
    const platic = client(fetch);
    await expect(platic.campaigns.update("a", { title: "Venta final" })).resolves.toEqual(update);
    await expect(platic.campaigns.delete("a")).rejects.toBeInstanceOf(PlaticConnectionError);
    expect(calls(sent)).toEqual(["PATCH /v1/campaigns/a", "PATCH /v1/campaigns/a", "DELETE /v1/campaigns/a"]);
  });
});

describe("campaigns.send", () => {
  it("sends the channel, the responder and the template; returns what Platica answered, a JSON or a text", async () => {
    const answer: CampaignSendResult = { success: true, total: 2, successful: 2, failed: 0 };
    const { fetch, sent } = fakeFetch(ok(answer), ok("Campaign queued"));
    const platic = client(fetch);
    const result = await platic.campaigns.send("cmp 1", { channelId: "wb-1", responderAgentId: null, template: { params: ["20%"], sendToProblematic: true } });
    expectTypeOf(result).toEqualTypeOf<CampaignSendResult | string>();
    expect(result).toEqual(answer);
    expect(sent[0]!.url.pathname).toBe("/v1/campaigns/cmp%201/send");
    expect(sent[0]!.body).toEqual({ channelId: "wb-1", responderAgentId: null, template: { params: ["20%"], sendToProblematic: true } });
    await expect(platic.campaigns.send("cmp 1", { channelId: "wb-1", template: {} })).resolves.toBe("Campaign queued");
  });

  it("is sent once: a 503 or a lost answer is not retried", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), dropped(), ok({ success: true }));
    const platic = client(fetch);
    await expect(platic.campaigns.send("c", { channelId: "wb-1", template: {} })).rejects.toBeInstanceOf(ServiceUnavailableError);
    await expect(platic.campaigns.send("c", { channelId: "wb-1", template: {} })).rejects.toBeInstanceOf(PlaticConnectionError);
    expect(sent).toHaveLength(2);
  });

  it("waits 120 s unless the call says otherwise", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    let outcome: unknown = "pending";
    const pending = client(fetch, { timeoutMs: 15 })
      .campaigns.send("c", { channelId: "wb-1", template: {} })
      .then(
        () => (outcome = "answered"),
        (error: unknown) => (outcome = error),
      );
    await vi.advanceTimersByTimeAsync(119_999);
    expect(outcome).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(outcome).toBeInstanceOf(PlaticTimeoutError);
  });
});

describe("campaigns.audience", () => {
  it("get pages the audience; iterate follows nextPageToken", async () => {
    const member = { id: "c1", name: "Ana", phoneNumber: "5215512345678" };
    const { fetch, sent } = fakeFetch(pageOf([member], "a2"), pageOf([member]), pageOf([]));
    const platic = client(fetch);
    const page = await platic.campaigns.audience.get("cmp 1", { limit: 500 });
    expectTypeOf(page).toEqualTypeOf<Page<CampaignAudienceMember>>();
    expect(page).toEqual({ data: [member], nextPageToken: "a2" });
    expect(sent[0]!.url.pathname).toBe("/v1/campaigns/cmp%201/audience");
    const all: CampaignAudienceMember[] = [];
    for await (const item of platic.campaigns.audience.iterate("cmp 1")) all.push(item);
    expect(all).toEqual([member]);
  });

  it("add, remove and clear are repeated as they are, without a key; remove takes a phone number", async () => {
    const addition = { added: 1 } as unknown as CampaignAudienceAddition;
    const removal = { removed: 1 } as unknown as CampaignAudienceRemoval;
    const { fetch, sent } = fakeFetch(dropped(), ok(addition), failWith(503, "busy"), ok(removal), ok(removal));
    const platic = client(fetch);
    await expect(platic.campaigns.audience.add("c", [{ phoneNumber: "5215512345678", name: "Ana" }])).resolves.toEqual(addition);
    await expect(platic.campaigns.audience.remove("c", "+52 155")).resolves.toEqual(removal);
    await expect(platic.campaigns.audience.clear("c")).resolves.toEqual(removal);
    expect(calls(sent)).toEqual([
      "POST /v1/campaigns/c/audience",
      "POST /v1/campaigns/c/audience",
      "DELETE /v1/campaigns/c/audience/%2B52%20155",
      "DELETE /v1/campaigns/c/audience/%2B52%20155",
      "DELETE /v1/campaigns/c/audience",
    ]);
    expect(sent[0]!.body).toEqual({ clients: [{ phoneNumber: "5215512345678", name: "Ana" }] });
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });
});
