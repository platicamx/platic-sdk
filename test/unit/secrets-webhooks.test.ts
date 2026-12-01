import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  InvalidRequestError,
  NotFoundError,
  Platic,
  PlaticApiError,
  ServiceUnavailableError,
  type ClientOptions,
  type CreatedSecret,
  type CreateWebhookRequest,
  type Secret,
  type UpdateWebhookRequest,
  type Webhook,
  type WebhookAutoPause,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok, page } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const SECRET = { id: "sec_1", name: "Pedidos", kind: "api_key", status: "active", createdAt: "2026-11-01T00:00:00.000Z" };
const WEBHOOK = { id: "wh_1", name: "CRM", url: "https://example.com/hook", events: ["message.created"], active: true };

describe("secrets", () => {
  it("create sends the value once, with a retry key, and returns data with its next step", async () => {
    const created = { ...SECRET, nextStep: "Bind it to a slot" };
    const { fetch, sent } = fakeFetch(dropped(), ok(created, 201));
    const secret = await client(fetch).secrets.create({ name: "Pedidos", kind: "api_key", value: "synthetic-value" });
    expect(secret).toEqual(created);
    expectTypeOf(secret).toEqualTypeOf<CreatedSecret>();
    expect(calls(sent)).toEqual(["POST /v1/secrets", "POST /v1/secrets"]);
    expect(sent[0]!.body).toEqual({ name: "Pedidos", kind: "api_key", value: "synthetic-value" });
    expect(sent[1]!.headers["idempotency-key"]).toBe(sent[0]!.headers["idempotency-key"]);
  });

  it("list returns a page; iterate follows nextPageToken", async () => {
    const { fetch, sent } = fakeFetch(page([SECRET], "s2"), page([{ ...SECRET, id: "sec_2" }], null));
    const ids: string[] = [];
    for await (const secret of client(fetch).secrets.iterate({ limit: 1 })) ids.push(secret.id);
    expect(ids).toEqual(["sec_1", "sec_2"]);
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([{ limit: "1" }, { limit: "1", pageToken: "s2" }]);
    const one = fakeFetch(page([SECRET], null));
    await expect(client(one.fetch).secrets.list()).resolves.toEqual({ data: [SECRET], nextPageToken: null });
  });

  it("get returns who uses it", async () => {
    const detail = { ...SECRET, usedBy: [{ kind: "api", id: "api_1", slot: "auth.token" }] };
    const { fetch, sent } = fakeFetch(ok(detail));
    await expect(client(fetch).secrets.get("sec 1")).resolves.toEqual(detail);
    expect(calls(sent)).toEqual(["GET /v1/secrets/sec%201"]);
  });

  it("update is repeated as it is, without a key", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), ok(SECRET));
    const secret = await client(fetch).secrets.update("sec_1", { name: "Pedidos (prod)", expiresAt: null });
    expectTypeOf(secret).toEqualTypeOf<Secret>();
    expect(calls(sent)).toEqual(["PATCH /v1/secrets/sec_1", "PATCH /v1/secrets/sec_1"]);
    expect(sent[0]!.body).toEqual({ name: "Pedidos (prod)", expiresAt: null });
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined && r.headers["if-match"] === undefined)).toBe(true);
  });

  it("rotate takes the new value and sends { value }", async () => {
    const { fetch, sent } = fakeFetch(ok(SECRET));
    await client(fetch).secrets.rotate("sec_1", "synthetic-value-2");
    expect(calls(sent)).toEqual(["POST /v1/secrets/sec_1/rotate"]);
    expect(sent[0]!.body).toEqual({ value: "synthetic-value-2" });
  });

  for (const [name, call, route] of [
    ["rotate", (p: Platic) => p.secrets.rotate("sec_1", "v"), "POST /v1/secrets/sec_1/rotate"],
    ["revoke", (p: Platic) => p.secrets.revoke("sec_1"), "POST /v1/secrets/sec_1/revoke"],
    ["delete", (p: Platic) => p.secrets.delete("sec_1"), "DELETE /v1/secrets/sec_1"],
  ] as const) {
    it(`${name} is sent once: never retried, not even after a lost answer`, async () => {
      const { fetch, sent } = fakeFetch(dropped(), ok(SECRET));
      await expect(call(client(fetch))).rejects.toMatchObject({ request: { attempts: 1 } });
      expect(calls(sent)).toEqual([route]);
      expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
    });
  }

  it("a secret still in use cannot be deleted", async () => {
    const { fetch } = fakeFetch(fail(409, "SECRET_IN_USE", "Unbind it from api_1 first"));
    const error = await client(fetch)
      .secrets.delete("sec_1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: "SECRET_IN_USE", message: "Unbind it from api_1 first" });
  });

  it("a refused value names the field", async () => {
    const { fetch } = fakeFetch(failWith(400, [{ code: "too_small", path: ["value"], message: "Required" }]));
    const error = (await client(fetch)
      .secrets.create({ name: "x", kind: "bearer", value: "" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error.message).toBe("value: Required");
  });
});

describe("webhooks", () => {
  it("events returns the catalog", async () => {
    const catalog = { events: [{ name: "message.created" }] };
    const { fetch, sent } = fakeFetch(ok(catalog));
    await expect(client(fetch).webhooks.events()).resolves.toEqual(catalog);
    expect(calls(sent)).toEqual(["GET /v1/webhooks/events"]);
  });

  it("list returns the workspace's webhooks from `data`, each with its workspaceId", async () => {
    const listed = [
      { ...WEBHOOK, workspaceId: "ws_1" },
      { ...WEBHOOK, id: "wh_2", workspaceId: "ws_1" },
    ];
    const { fetch, sent } = fakeFetch(ok(listed));
    const webhooks = await client(fetch).webhooks.list();
    expect(webhooks).toEqual(listed);
    expectTypeOf(webhooks).toEqualTypeOf<Webhook[]>();
    expect(calls(sent)).toEqual(["GET /v1/webhooks"]);
  });

  it("get returns the webhook of `data`", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...WEBHOOK, secrets: [{ slot: "webhook.secret", state: "bound" }], workspaceId: "ws_1" }));
    await expect(client(fetch).webhooks.get("wh 1")).resolves.toEqual({ ...WEBHOOK, secrets: [{ slot: "webhook.secret", state: "bound" }], workspaceId: "ws_1" });
    expect(calls(sent)).toEqual(["GET /v1/webhooks/wh%201"]);
  });

  it("get answered in the old shape, grouped by workspace, is an error, not undefined", async () => {
    const { fetch } = fakeFetch(json(200, { workspaces: [] }));
    const error = await client(fetch)
      .webhooks.get("wh_1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ code: "UNEXPECTED_RESPONSE", request: { operation: "getWebhook", path: "/v1/webhooks/wh_1" } });
  });

  it("create verifies the destination with a retry key; a failed verification is not retried", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...WEBHOOK, nextStep: "Done" }, 201));
    await client(fetch).webhooks.create({ name: "CRM", url: "https://example.com/hook", events: ["message.created"] });
    expect(calls(sent)).toEqual(["POST /v1/webhooks"]);
    expect(sent[0]!.body).toEqual({ name: "CRM", url: "https://example.com/hook", events: ["message.created"] });
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
    const refused = fakeFetch(fail(400, "VERIFICATION_FAILED", "The destination answered 500"));
    await expect(client(refused.fetch).webhooks.create({ name: "CRM", url: "https://example.com/hook", events: ["message.created"] })).rejects.toBeInstanceOf(InvalidRequestError);
    expect(refused.sent).toHaveLength(1);
  });

  it("update, bindSecret, test and delete hit their routes", async () => {
    const { fetch, sent } = fakeFetch(ok(WEBHOOK));
    await client(fetch).webhooks.update("wh_1", { active: false });
    await client(fetch).webhooks.bindSecret("wh_1", { slot: "webhook.secret", secretId: "sec_1" });
    await client(fetch).webhooks.test("wh_1");
    await client(fetch).webhooks.delete("wh_1");
    expect(calls(sent)).toEqual(["PATCH /v1/webhooks/wh_1", "POST /v1/webhooks/wh_1/secrets", "POST /v1/webhooks/wh_1/test", "DELETE /v1/webhooks/wh_1"]);
    expect(sent.map((r) => r.body)).toEqual([{ active: false }, { slot: "webhook.secret", secretId: "sec_1" }, undefined, undefined]);
    expect(sent[1]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("autoPause travels as it is: create, update, null back to the default, and the webhook reads it with its failure count", async () => {
    const failing = { ...WEBHOOK, autoPause: { mode: "time", hours: 24 }, consecutiveFailures: 3, failingSince: "2026-11-13T10:00:00.000Z" };
    const { fetch, sent } = fakeFetch(ok(failing, 201), ok(failing), ok({ ...failing, autoPause: { mode: "failures", failures: 5 } }));
    const created = await client(fetch).webhooks.create({ name: "CRM", url: "https://example.com/hook", events: ["message.created"], autoPause: { mode: "time", hours: 24 } });
    await client(fetch).webhooks.update("wh_1", { autoPause: { mode: "failures", failures: 20 } });
    const reset = await client(fetch).webhooks.update("wh_1", { autoPause: null });
    expect(sent.map((r) => r.body)).toEqual([
      { name: "CRM", url: "https://example.com/hook", events: ["message.created"], autoPause: { mode: "time", hours: 24 } },
      { autoPause: { mode: "failures", failures: 20 } },
      { autoPause: null },
    ]);
    expect(created).toMatchObject({ autoPause: { mode: "time", hours: 24 }, consecutiveFailures: 3, failingSince: "2026-11-13T10:00:00.000Z" });
    expect(reset.autoPause).toEqual({ mode: "failures", failures: 5 });
    expectTypeOf(created.autoPause).toEqualTypeOf<WebhookAutoPause | undefined>();
    // @ts-expect-error: `null` only goes back to the default in an update.
    void ({ name: "CRM", url: "https://example.com/hook", events: ["message.created"], autoPause: null } satisfies CreateWebhookRequest);
    // @ts-expect-error: each mode takes its own field.
    void ({ autoPause: { mode: "time", failures: 5 } } satisfies UpdateWebhookRequest);
  });

  it("a missing webhook is a NotFoundError; an unreachable destination a ServiceUnavailableError", async () => {
    const missing = fakeFetch(failWith(404, "Webhook not found"));
    await expect(client(missing.fetch).webhooks.update("wh_9", { active: true })).rejects.toBeInstanceOf(NotFoundError);
    const down = fakeFetch(fail(502, "TEMPORARILY_UNAVAILABLE"));
    await expect(client(down.fetch, { maxRetries: 0 }).webhooks.test("wh_1")).rejects.toBeInstanceOf(ServiceUnavailableError);
  });
});
