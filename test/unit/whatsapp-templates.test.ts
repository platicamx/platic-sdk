import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  InvalidRequestError,
  NotFoundError,
  Platic,
  PlaticApiError,
  PlaticUsageError,
  RateLimitError,
  ServiceUnavailableError,
  type ClientOptions,
  type WhatsAppTemplateAnalytics,
  type WhatsAppTemplateAnalyticsParams,
  type WhatsAppTemplateDeletion,
  type WhatsAppTemplateDetail,
  type WhatsAppTemplate,
  type WhatsAppTemplateList,
  type WhatsAppTemplateListWarning,
  type WhatsAppTemplateWrite,
  type UpdateWhatsAppTemplateParams,
} from "../../src/index.js";
import { operations } from "../../src/core/operations.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const template = (name: string) => ({ name, language: "es_MX", category: "UTILITY", status: "APPROVED", source: "meta", components: [], api_example: { name } });
const written = (name: string): WhatsAppTemplateWrite =>
  ({
    ...template(name),
    id: "1234",
    status: "PENDING",
    wabaId: "waba_1",
    workspaceId: "ws1",
    nextStep: "Meta reviews the template before it can be sent.",
  }) as unknown as WhatsAppTemplateWrite;
const BODY = [{ type: "BODY", text: "Tu pedido {{1}} va en camino.", example: { body_text: [["1001"]] } }];

describe("templates.list and get", () => {
  it("list returns the templates of `data`; a workspace without WhatsApp only warns", async () => {
    const warning = { code: "WABA_NOT_FOUND", message: "This workspace has no WhatsApp Business Account connected. Connect one in Platica first." };
    const { fetch, sent } = fakeFetch(json(200, { status: "success", data: [], warnings: [warning] }));
    const list = await client(fetch).whatsapp.templates.list();
    expectTypeOf(list).toEqualTypeOf<WhatsAppTemplateList>();
    expectTypeOf(list.templates).toEqualTypeOf<WhatsAppTemplate[]>();
    expectTypeOf(list.warnings).toEqualTypeOf<WhatsAppTemplateListWarning[]>();
    expect(list).toEqual({ templates: [], warnings: [warning] });
    expect(calls(sent)).toEqual(["GET /v1/whatsapp/templates"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ limit: "100" });
  });

  it("list sends status and category as one value or several, comma separated, and name as it is", async () => {
    const { fetch, sent } = fakeFetch(ok([template("pedido_listo")]));
    const platic = client(fetch);
    await platic.whatsapp.templates.list({ status: ["APPROVED", "PAUSED"], category: ["MARKETING", "UTILITY"], name: "pedido" });
    await platic.whatsapp.templates.list({ status: "approved", category: "AUTHENTICATION" });
    await platic.whatsapp.templates.list({ status: [], category: [] });
    expect(sent.map((request) => Object.fromEntries(request.url.searchParams))).toEqual([
      { status: "APPROVED,PAUSED", category: "MARKETING,UTILITY", name: "pedido", limit: "100" },
      { status: "approved", category: "AUTHENTICATION", limit: "100" },
      { limit: "100" },
    ]);
  });

  it("list passes on the API's refusal of a filter", async () => {
    const issue = { path: ["category", 0], code: "invalid_enum_value", message: "category is MARKETING, UTILITY or AUTHENTICATION" };
    const { fetch } = fakeFetch(fail(400, "INVALID_REQUEST", "The filters are not valid", { issues: [issue] }));
    const error = (await client(fetch)
      .whatsapp.templates.list({ category: "PROMO" as "MARKETING" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.issues).toEqual([issue]);
  });

  it("list keeps the templates of the accounts it read and warns of the ones it could not, in `warnings`", async () => {
    const expired = { wabaId: "waba_2", code: "WHATSAPP_TOKEN_INVALID", message: "Reconnect the account in Platica and try again.", status: 409 };
    const { fetch } = fakeFetch(json(200, { status: "success", data: [template("aviso")], warnings: [expired, "not a warning", { code: 1 }] }));
    const { templates, warnings } = await client(fetch).whatsapp.templates.list();
    expect(templates).toEqual([template("aviso")]);
    expect(warnings).toEqual([expired]);
  });

  it("list without warnings answers an empty list; every account failing is the API's error, with details.wabaErrors", async () => {
    const limited = { wabaId: "waba_3", code: "RATE_LIMITED", message: "Wait a few minutes and try again.", status: 429 };
    const { fetch } = fakeFetch(ok([template("aviso")]), fail(429, "RATE_LIMITED", limited.message, { wabaId: "waba_3", wabaErrors: [limited] }));
    const platic = client(fetch, { maxRetries: 0 });
    await expect(platic.whatsapp.templates.list()).resolves.toEqual({ templates: [template("aviso")], warnings: [] });
    const error = (await platic.whatsapp.templates.list().catch((e: unknown) => e)) as RateLimitError;
    expect(error).toBeInstanceOf(RateLimitError);
    expect(error.details.wabaErrors).toEqual([limited]);
  });

  it("list reads every page, with the same filters, and answers one list with each warning once", async () => {
    const expired = { wabaId: "waba_2", code: "WHATSAPP_TOKEN_INVALID", message: "Reconnect the account in Platica and try again.", status: 409 };
    const { fetch, sent } = fakeFetch(
      json(200, { status: "success", data: [template("a"), template("b")], nextPageToken: "page-2", warnings: [expired] }),
      json(200, { status: "success", data: [template("c")], nextPageToken: "page-3", warnings: [expired] }),
      json(200, { status: "success", data: [template("d")], nextPageToken: null, warnings: [expired] }),
    );
    const list = await client(fetch).whatsapp.templates.list({ status: "APPROVED", channelId: "wb-1" });
    expect(list.templates.map((item) => item.name)).toEqual(["a", "b", "c", "d"]);
    expect(list.warnings).toEqual([expired]);
    expect(sent.map((request) => Object.fromEntries(request.url.searchParams))).toEqual([
      { status: "APPROVED", channelId: "wb-1", limit: "100" },
      { status: "APPROVED", channelId: "wb-1", limit: "100", pageToken: "page-2" },
      { status: "APPROVED", channelId: "wb-1", limit: "100", pageToken: "page-3" },
    ]);
  });

  it("list stops at the first page when the API answers no nextPageToken (as it did before pages)", async () => {
    const { fetch, sent } = fakeFetch(ok([template("a")]));
    await expect(client(fetch).whatsapp.templates.list()).resolves.toEqual({ templates: [template("a")], warnings: [] });
    expect(sent).toHaveLength(1);
  });

  it("list passes on the error of a later page instead of answering part of the list", async () => {
    const { fetch } = fakeFetch(json(200, { status: "success", data: [template("a")], nextPageToken: "page-2" }), fail(400, "INVALID_REQUEST", "Invalid pageToken"));
    await expect(client(fetch, { maxRetries: 0 }).whatsapp.templates.list()).rejects.toBeInstanceOf(InvalidRequestError);
  });

  it("list gives up with UNEXPECTED_RESPONSE when the pages never end", async () => {
    const endless = Array.from({ length: 100 }, (_, index) => json(200, { status: "success", data: [], nextPageToken: `page-${index + 2}` }));
    const { fetch, sent } = fakeFetch(...endless);
    await expect(client(fetch).whatsapp.templates.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
    expect(sent).toHaveLength(100);
  });

  it("list stops with UNEXPECTED_RESPONSE when the API answers a nextPageToken it already gave", async () => {
    const { fetch, sent } = fakeFetch(
      json(200, { status: "success", data: [template("a")], nextPageToken: "page-2" }),
      json(200, { status: "success", data: [template("b")], nextPageToken: "page-3" }),
      json(200, { status: "success", data: [template("c")], nextPageToken: "page-2" }),
    );
    await expect(client(fetch).whatsapp.templates.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE", message: expect.stringMatching(/same nextPageToken twice/) });
    expect(sent).toHaveLength(3);
  });

  it("list asks for the largest page and the operation is declared paged, so limit is not dropped", async () => {
    const { fetch, sent } = fakeFetch(ok([]));
    await client(fetch).whatsapp.templates.list();
    expect(sent[0]!.url.searchParams.get("limit")).toBe("100");
    expect(operations.listWhatsAppTemplates.paged).toBe(true);
    expect(operations.listWhatsAppTemplates.query.map((key) => key.name)).toContain("limit");
  });

  it("list answered in the old shape, grouped by workspace, is UNEXPECTED_RESPONSE", async () => {
    const grouped = fakeFetch(json(200, { workspaces: [{ id: "ws1", name: "Main", templates: [] }] }));
    await expect(client(grouped.fetch).whatsapp.templates.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
    const notAList = fakeFetch(ok({ templates: [] }));
    await expect(client(notAList.fetch).whatsapp.templates.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });

  it("get sends workspace, the client's workspace by default, and returns the template", async () => {
    const answer = () => ok({ ...template("aviso"), workspaceId: "ws-2" });
    const { fetch, sent } = fakeFetch(answer());
    const read = await client(fetch, { workspace: "ws-2" }).whatsapp.templates.get("aviso");
    expectTypeOf(read).toEqualTypeOf<WhatsAppTemplateDetail>();
    expect(read).toEqual({ ...template("aviso"), workspaceId: "ws-2" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ workspace: "ws-2" });

    const other = fakeFetch(answer());
    await client(other.fetch).whatsapp.templates.get("aviso", { workspace: "ws-9" });
    expect(Object.fromEntries(other.sent[0]!.url.searchParams)).toEqual({ workspace: "ws-9" });
    const same = fakeFetch(answer());
    await client(same.fetch, { workspace: "ws-2" }).whatsapp.templates.get("aviso", { workspace: "ws-2" });
    expect(Object.fromEntries(same.sent[0]!.url.searchParams)).toEqual({ workspace: "ws-2" });
    const none = fakeFetch(answer());
    await client(none.fetch).whatsapp.templates.get("aviso");
    expect(Object.fromEntries(none.sent[0]!.url.searchParams)).toEqual({});
  });

  it("get takes workspaceId, its earlier name, and sends it as workspace", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...template("aviso"), workspaceId: "ws-9" }));
    await client(fetch).whatsapp.templates.get("aviso", { workspaceId: "ws-9" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ workspace: "ws-9" });
  });

  it("get with a workspace other than the client's is refused before anything is sent", async () => {
    const { fetch, sent } = fakeFetch(json(200, { workspaces: [] }));
    const platic = client(fetch, { workspace: "ws-2" });
    await expect(platic.whatsapp.templates.get("aviso", { workspace: "ws-9" })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(platic.whatsapp.templates.get("aviso", { workspaceId: "ws-9" })).rejects.toThrow(/not the client's workspace/);
    expect(sent).toHaveLength(0);
  });

  it("get of a template no account has is the API's NotFoundError", async () => {
    const { fetch } = fakeFetch(failWith(404, "WhatsAppTemplate not found"));
    await expect(client(fetch).whatsapp.templates.get("nope")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("get picks the version with language and wabaId, and answers its account and every language the name has", async () => {
    const version = { ...template("pedido_listo"), language: "en_US", wabaId: "waba_2", languages: ["en_US", "es_MX"], workspaceId: "ws1" };
    const { fetch, sent } = fakeFetch(ok(version));
    const read = await client(fetch, { workspace: "ws1" }).whatsapp.templates.get("pedido_listo", { language: "en-US", wabaId: "waba_2" });
    expect(read).toEqual(version);
    expectTypeOf(read.wabaId).toEqualTypeOf<string>();
    expectTypeOf(read.languages).toEqualTypeOf<string[]>();
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ language: "en-US", wabaId: "waba_2", workspace: "ws1" });
  });

  it("get passes on a missing language with the ones there are, an account of another workspace and a malformed code", async () => {
    const { fetch } = fakeFetch(
      fail(404, "TEMPLATE_NOT_FOUND", 'WhatsAppTemplate "pedido_listo" has no "fr" version.', { language: "fr", languages: ["en_US", "es_MX"] }),
      fail(404, "WABA_NOT_FOUND", 'WhatsApp Business Account "waba_x" is not connected to this workspace.', { requested: "waba_x", available: ["waba_1"] }),
      fail(400, "INVALID_REQUEST", "The request is not valid", {
        issues: [{ path: ["language"], code: "invalid_string", message: "language is a language code such as es, es_MX or en_US" }],
      }),
    );
    const platic = client(fetch);
    const noFrench = (await platic.whatsapp.templates.get("pedido_listo", { language: "fr" }).catch((e: unknown) => e)) as NotFoundError;
    expect(noFrench).toBeInstanceOf(NotFoundError);
    expect(noFrench).toMatchObject({ code: "TEMPLATE_NOT_FOUND", details: { language: "fr", languages: ["en_US", "es_MX"] } });
    expectTypeOf(noFrench.details.languages).toEqualTypeOf<string[] | undefined>();
    const foreign = await platic.whatsapp.templates.get("pedido_listo", { wabaId: "waba_x" }).catch((e: unknown) => e);
    expect(foreign).toBeInstanceOf(NotFoundError);
    expect(foreign).toMatchObject({ code: "WABA_NOT_FOUND", details: { requested: "waba_x", available: ["waba_1"] } });
    const malformed = (await platic.whatsapp.templates.get("pedido_listo", { language: "español" }).catch((e: unknown) => e)) as InvalidRequestError;
    expect(malformed).toBeInstanceOf(InvalidRequestError);
    expect(malformed.issues[0]!.path).toEqual(["language"]);
  });
});

describe("templates.analytics", () => {
  const ANALYTICS: WhatsAppTemplateAnalytics = {
    name: "pedido_listo",
    language: "es_MX",
    templateId: "1234567890",
    wabaId: "waba_1",
    workspaceId: "ws1",
    start: "2026-11-07",
    end: "2026-11-13",
    days: 7,
    insightsEnabled: true,
    unsupported: false,
    summary: {
      sent: 120,
      delivered: 110,
      read: 80,
      clicked: 12,
      cost: 1.32,
      deliveryRate: 110 / 120,
      readRate: 80 / 110,
      clickRate: 12 / 110,
      clickedByButton: [{ type: "url_button", label: "Ver pedido", count: 12 }],
    },
    daily: [{ date: "2026-11-13", sent: 20, delivered: 18, read: 10, clicked: 2, cost: 0.22 }],
  };

  it("reads the last days, or a range, of one version, and returns the envelope's data", async () => {
    const { fetch, sent } = fakeFetch(ok(ANALYTICS), ok({ ...ANALYTICS, start: "2026-10-01", end: "2026-10-31", days: 31 }), ok(ANALYTICS));
    const platic = client(fetch, { workspace: "ws1" });
    const week = await platic.whatsapp.templates.analytics("pedido_listo", { days: 7 });
    expectTypeOf(week).toEqualTypeOf<WhatsAppTemplateAnalytics>();
    expect(week).toEqual(ANALYTICS);
    await platic.whatsapp.templates.analytics("pedido_listo", { language: "es_MX", wabaId: "waba_1", start: "2026-10-01", end: "2026-10-31" });
    await platic.whatsapp.templates.analytics("pedido_listo");
    expect(calls(sent)).toEqual([
      "GET /v1/whatsapp/templates/pedido_listo/analytics",
      "GET /v1/whatsapp/templates/pedido_listo/analytics",
      "GET /v1/whatsapp/templates/pedido_listo/analytics",
    ]);
    expect(sent.map((request) => Object.fromEntries(request.url.searchParams))).toEqual([
      { days: "7", workspace: "ws1" },
      { language: "es_MX", wabaId: "waba_1", start: "2026-10-01", end: "2026-10-31", workspace: "ws1" },
      { workspace: "ws1" },
    ]);
  });

  it("days and a range do not go together, and a range needs both ends", () => {
    expectTypeOf<{ days: 7; start: "2026-10-01"; end: "2026-10-31" }>().not.toMatchTypeOf<WhatsAppTemplateAnalyticsParams>();
    expectTypeOf<{ start: "2026-10-01" }>().not.toMatchTypeOf<WhatsAppTemplateAnalyticsParams>();
    expectTypeOf<{ language: "es_MX"; days: 30 }>().toMatchTypeOf<WhatsAppTemplateAnalyticsParams>();
  });

  it("an account without Meta's insights answers zeros with why, not an error", async () => {
    const off = { ...ANALYTICS, insightsEnabled: false, note: "Las estadísticas de plantillas no están habilitadas en esta cuenta de WhatsApp (WABA).", daily: [] };
    const { fetch } = fakeFetch(ok(off));
    await expect(client(fetch).whatsapp.templates.analytics("pedido_listo")).resolves.toMatchObject({ insightsEnabled: false, note: off.note, daily: [] });
  });

  it("is a read: retried after a 503 or a lost answer, without a key", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), dropped(), ok(ANALYTICS));
    await client(fetch).whatsapp.templates.analytics("pedido_listo", { days: 30 });
    expect(sent).toHaveLength(3);
    expect(sent.every((request) => request.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("the API's refusals keep their code: a period that is not valid, a missing version, a legacy provider", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_REQUEST", "The request is not valid", { issues: [{ path: ["end"], code: "custom", message: "The range is up to 90 days" }] }),
      fail(404, "TEMPLATE_NOT_FOUND", 'WhatsAppTemplate "pedido_listo" has no "en" version.', { language: "en", languages: ["es_MX"] }),
      fail(409, "LEGACY_PROVIDER", "WhatsAppTemplate analytics come from Meta and are only available for workspaces connected to Meta directly."),
    );
    const platic = client(fetch);
    const long = (await platic.whatsapp.templates.analytics("pedido_listo", { start: "2026-01-01", end: "2026-12-31" }).catch((e: unknown) => e)) as InvalidRequestError;
    expect(long).toBeInstanceOf(InvalidRequestError);
    expect(long.issues[0]!.path).toEqual(["end"]);
    await expect(platic.whatsapp.templates.analytics("pedido_listo", { language: "en" })).rejects.toMatchObject({ code: "TEMPLATE_NOT_FOUND", details: { languages: ["es_MX"] } });
    await expect(platic.whatsapp.templates.analytics("pedido_listo")).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("templates.create, update and delete", () => {
  it("create posts the template and returns the envelope's template with its wabaId and nextStep", async () => {
    const { fetch, sent } = fakeFetch(json(201, { status: "success", message: "WhatsAppTemplate submitted to Meta's review", data: written("aviso") }));
    const result = await client(fetch, { workspace: "ws1" }).whatsapp.templates.create({
      name: "aviso",
      language: "es_MX",
      category: "UTILITY",
      components: BODY,
      allowCategoryChange: true,
    });
    expectTypeOf(result).toEqualTypeOf<WhatsAppTemplateWrite>();
    expect(result).toEqual(written("aviso"));
    expect(calls(sent)).toEqual(["POST /v1/whatsapp/templates"]);
    expect(sent[0]!.body).toEqual({ name: "aviso", language: "es_MX", category: "UTILITY", components: BODY, allowCategoryChange: true });
    expect(sent[0]!.url.searchParams.get("workspace")).toBe("ws1");
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("the three writes are sent once: a 503 or a lost answer is not retried", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), dropped(), failWith(502, "upstream"), ok(written("aviso")));
    const platic = client(fetch);
    await expect(platic.whatsapp.templates.create({ name: "aviso", language: "es", category: "MARKETING", components: BODY })).rejects.toBeInstanceOf(ServiceUnavailableError);
    await expect(platic.whatsapp.templates.update("aviso", { components: BODY })).rejects.toThrow();
    await expect(platic.whatsapp.templates.delete("aviso")).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(calls(sent)).toEqual(["POST /v1/whatsapp/templates", "PATCH /v1/whatsapp/templates/aviso", "DELETE /v1/whatsapp/templates/aviso"]);
  });

  it("update sends the changes and returns the template as Meta has it now", async () => {
    const { fetch, sent } = fakeFetch(ok(written("aviso")));
    const result = await client(fetch).whatsapp.templates.update("aviso", { category: "MARKETING", language: "es_MX" });
    expect(result).toEqual(written("aviso"));
    expect(sent[0]!.body).toEqual({ category: "MARKETING", language: "es_MX" });
  });

  it("update needs components, category or both", () => {
    expectTypeOf<{ language: string }>().not.toMatchTypeOf<UpdateWhatsAppTemplateParams>();
    expectTypeOf<{ components: typeof BODY }>().toMatchTypeOf<UpdateWhatsAppTemplateParams>();
    expectTypeOf<{ category: "UTILITY"; wabaId: string }>().toMatchTypeOf<UpdateWhatsAppTemplateParams>();
  });

  it("delete sends language and wabaId in the query and returns what was deleted", async () => {
    const deletion: WhatsAppTemplateDeletion = { name: "aviso", wabaId: "waba_1", workspaceId: "ws1", deleted: [{ id: "1234", language: "es_MX" }] };
    const { fetch, sent } = fakeFetch(ok(deletion));
    const result = await client(fetch).whatsapp.templates.delete("aviso", { language: "es_MX", wabaId: "waba_1" });
    expectTypeOf(result).toEqualTypeOf<WhatsAppTemplateDeletion>();
    expect(result).toEqual(deletion);
    expect(calls(sent)).toEqual(["DELETE /v1/whatsapp/templates/aviso"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ language: "es_MX", wabaId: "waba_1" });
    expect(sent[0]!.body).toBeUndefined();
  });

  it("a write whose envelope carries no template, or an answer without the envelope, is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(ok({ id: "1234" }, 201), json(201, written("aviso")));
    const platic = client(fetch);
    const error = (await platic.whatsapp.templates.create({ name: "aviso", language: "es", category: "UTILITY", components: BODY }).catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ status: 201, code: "UNEXPECTED_RESPONSE", message: "createWhatsAppTemplate: the answer has no template" });
    await expect(platic.whatsapp.templates.create({ name: "aviso", language: "es", category: "UTILITY", components: BODY })).rejects.toMatchObject({
      code: "UNEXPECTED_RESPONSE",
    });
  });

  it("the API's refusals keep their code: several accounts, a legacy provider, a missing language, a status Meta does not edit", async () => {
    const { fetch } = fakeFetch(
      fail(400, "WABA_REQUIRED", "This workspace has several WhatsApp Business Accounts. Send wabaId with the one the template belongs to.", { available: ["w1", "w2"] }),
      fail(409, "LEGACY_PROVIDER", "This workspace sends WhatsApp through MessageBird (legacy)."),
      fail(404, "TEMPLATE_NOT_FOUND", 'WhatsAppTemplate "aviso" has no "en" version.', { languages: ["es_MX"] }),
      fail(409, "TEMPLATE_NOT_EDITABLE", "This template cannot be edited while it is PENDING: Meta only lets you edit templates that are APPROVED, REJECTED or PAUSED.", {
        status: "PENDING",
      }),
    );
    const platic = client(fetch);
    const several = await platic.whatsapp.templates.create({ name: "aviso", language: "es", category: "UTILITY", components: BODY }).catch((e: unknown) => e);
    expect(several).toBeInstanceOf(InvalidRequestError);
    expect(several).toMatchObject({ code: "WABA_REQUIRED", details: { available: ["w1", "w2"] } });
    const legacy = await platic.whatsapp.templates.update("aviso", { components: BODY }).catch((e: unknown) => e);
    expect(legacy).toBeInstanceOf(ConflictError);
    expect(legacy).toMatchObject({ code: "LEGACY_PROVIDER" });
    const missing = await platic.whatsapp.templates.delete("aviso", { language: "en" }).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(missing).toMatchObject({ code: "TEMPLATE_NOT_FOUND", details: { languages: ["es_MX"] } });
    const pending = (await platic.whatsapp.templates.update("aviso", { components: BODY }).catch((e: unknown) => e)) as ConflictError;
    expect(pending).toBeInstanceOf(ConflictError);
    expect(pending).toMatchObject({ code: "TEMPLATE_NOT_EDITABLE", details: { status: "PENDING" } });
    expectTypeOf(pending.details.status).toEqualTypeOf<string | undefined>();
  });

  it("the errors about the WhatsApp account keep their code, Meta's code and what Meta said", async () => {
    const meta = { metaCode: 190, upstreamMessage: "Error validating access token: Session has expired." };
    const { fetch, sent } = fakeFetch(
      fail(409, "WHATSAPP_TOKEN_INVALID", "WhatsApp rejected the access token of this WhatsApp Business Account.", meta),
      fail(409, "WHATSAPP_PERMISSION_DENIED", "The access token is missing a permission.", { metaCode: 200 }),
      fail(409, "WHATSAPP_ACCOUNT_RESTRICTED", "Meta has restricted this WhatsApp Business Account.", { metaCode: 368 }),
      fail(429, "RATE_LIMITED", "WhatsApp is limiting template requests for this account right now.", { metaCode: 80008 }),
      fail(503, "TEMPORARILY_UNAVAILABLE", "Platica could not read this workspace's WhatsApp accounts. Try again in a moment."),
    );
    const platic = client(fetch);
    const create = async () =>
      (await platic.whatsapp.templates.create({ name: "aviso", language: "es", category: "UTILITY", components: BODY }).catch((e: unknown) => e)) as PlaticApiError;

    const expired = await create();
    expect(expired).toBeInstanceOf(ConflictError);
    expect(expired).toMatchObject({ code: "WHATSAPP_TOKEN_INVALID", details: meta });
    expectTypeOf(expired.details.metaCode).toEqualTypeOf<number | undefined>();
    expectTypeOf(expired.details.upstreamMessage).toEqualTypeOf<string | undefined>();
    await expect(platic.whatsapp.templates.update("aviso", { components: BODY })).rejects.toMatchObject({ code: "WHATSAPP_PERMISSION_DENIED", details: { metaCode: 200 } });
    await expect(platic.whatsapp.templates.delete("aviso")).rejects.toMatchObject({ code: "WHATSAPP_ACCOUNT_RESTRICTED", details: { metaCode: 368 } });
    const limited = await create();
    expect(limited).toBeInstanceOf(RateLimitError);
    expect(limited).toMatchObject({ code: "RATE_LIMITED", details: { metaCode: 80008 } });
    const unavailable = await create();
    expect(unavailable).toBeInstanceOf(ServiceUnavailableError);
    expect(unavailable).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
    // Each write is sent once: a 429 or a 503 is not retried.
    expect(sent).toHaveLength(5);
  });
});
