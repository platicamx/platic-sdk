import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  ConflictError,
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
  type CampaignAudienceSourceResult,
  type CampaignAudienceTargetResult,
  type CampaignDeletion,
  type CampaignDetail,
  type CampaignFunnel,
  type CampaignGoal,
  type CampaignReport,
  type CampaignRunExport,
  type CampaignSendPreview,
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
    expectTypeOf(read).toEqualTypeOf<CampaignDetail>();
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

describe("campaigns.previewSend and send", () => {
  const decisions = { replyHandling: "agent", responderAgentId: "agent_2", senderChannelId: "wb-1", variables: ["client_firstname"] } as const;
  const preview = {
    confirmation: "tok-1",
    requiere_autorizacion: false,
    resumen: "2 destinatarios · $1.20 MXN + IVA",
    destinatarios: { reciben: 2 },
    canal: { channelId: "wb-1" },
    plantilla: { nombre: "venta" },
    respuestas: "Contesta el agente Ventas.",
    enlace_medido: null,
    mensaje: [],
    variables_sin_resolver: [],
    costo_estimado_antes_de_iva_mxn: 1.2,
    costo_estimado_mxn: 1.39,
    envios_programados: 1,
    mensajes_en_total: 2,
    avisos: [],
    siguiente_paso: "Enseña esto al usuario.",
  } as CampaignSendPreview;
  const queued: CampaignSendResult = {
    estado: "encolado",
    runId: "run_1",
    programado: null,
    destinatarios: 2,
    canal: "wb-1",
    plantilla: "venta",
    respuestas: "el agente Ventas",
  };

  it("previews with the decisions, then sends the preview's confirmation with the same decisions", async () => {
    const { fetch, sent } = fakeFetch(ok(preview), ok(queued));
    const platic = client(fetch);
    const shown = await platic.campaigns.previewSend("cmp 1", decisions);
    expectTypeOf(shown).toEqualTypeOf<CampaignSendPreview>();
    expect(shown.confirmation).toBe("tok-1");
    const result = await platic.campaigns.send("cmp 1", { ...decisions, confirmation: shown.confirmation! });
    expectTypeOf(result).toEqualTypeOf<CampaignSendResult>();
    expect(result).toEqual(queued);
    expect(calls(sent)).toEqual(["POST /v1/campaigns/cmp%201/send/preview", "POST /v1/campaigns/cmp%201/send"]);
    expect(sent[0]!.body).toEqual(decisions);
    expect(sent[1]!.body).toEqual({ ...decisions, confirmation: "tok-1" });
  });

  it("an agent that replies needs responderAgentId; nobody replying does not; the old shape no longer type-checks", () => {
    // @ts-expect-error replyHandling "agent" without responderAgentId
    const missing: Parameters<Platic["campaigns"]["previewSend"]>[1] = { replyHandling: "agent", senderChannelId: "wb-1" };
    const none: Parameters<Platic["campaigns"]["previewSend"]>[1] = { replyHandling: "none", senderChannelId: "wb-1" };
    // @ts-expect-error campaigns.send takes the preview's confirmation and the decisions now
    const old: Parameters<Platic["campaigns"]["send"]>[1] = { channelId: "wb-1", template: { params: ["20%"] } };
    expect([missing, none, old]).toHaveLength(3);
  });

  it("a preview is repeated after a lost answer: it sends nothing", async () => {
    const { fetch, sent } = fakeFetch(dropped(), failWith(503, "busy"), ok(preview));
    await expect(client(fetch).campaigns.previewSend("c", decisions)).resolves.toEqual(preview);
    expect(calls(sent)).toEqual(Array(3).fill("POST /v1/campaigns/c/send/preview"));
  });

  it("a send whose preview went stale is ConflictError with what changed", async () => {
    const stale = { error: "La audiencia cambió desde la vista previa", motivo: "stale", cambio: ["recipientCount"] };
    const { fetch } = fakeFetch(failWith(409, stale));
    const error = await client(fetch)
      .campaigns.send("c", { replyHandling: "none", senderChannelId: "wb-1", confirmation: "tok-1" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ details: { motivo: "stale", cambio: ["recipientCount"] } });
  });

  it("send is sent once: a 503 or a lost answer is not retried", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), dropped(), ok(queued));
    const platic = client(fetch);
    const params = { replyHandling: "none", senderChannelId: "wb-1", confirmation: "tok-1" } as const;
    await expect(platic.campaigns.send("c", params)).rejects.toBeInstanceOf(ServiceUnavailableError);
    await expect(platic.campaigns.send("c", params)).rejects.toBeInstanceOf(PlaticConnectionError);
    expect(sent).toHaveLength(2);
  });

  it("preview and send wait 130 s unless the call says otherwise", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    let outcome: unknown = "pending";
    const pending = client(fetch, { timeoutMs: 15, maxRetries: 0 })
      .campaigns.send("c", { replyHandling: "none", senderChannelId: "wb-1", confirmation: "tok-1" })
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

describe("campaigns.goals, report, funnel and runs.export", () => {
  it("goals: list unwraps them, create answers an existing one with alreadyExisted, update changes one", async () => {
    const goal: CampaignGoal = { id: "g1", name: "Asked for a quote", criteria: "Asks for a price", status: "active" };
    const { fetch, sent } = fakeFetch(ok({ goals: [goal] }), dropped(), ok({ ...goal, alreadyExisted: true }), ok({ ...goal, criteria: "Asks for a quote" }));
    const platic = client(fetch);
    await expect(platic.campaigns.goals.list("c")).resolves.toEqual([goal]);
    await expect(platic.campaigns.goals.create("c", { name: "Asked for a quote", criteria: "Asks for a price" })).resolves.toEqual({ ...goal, alreadyExisted: true });
    await expect(platic.campaigns.goals.update("c", "g1", { criteria: "Asks for a quote" })).resolves.toMatchObject({ criteria: "Asks for a quote" });
    expect(calls(sent)).toEqual(["GET /v1/campaigns/c/goals", "POST /v1/campaigns/c/goals", "POST /v1/campaigns/c/goals", "PATCH /v1/campaigns/c/goals/g1"]);
  });

  it("an unknown goal is NotFoundError GOAL_NOT_FOUND", async () => {
    const { fetch } = fakeFetch(fail(404, "GOAL_NOT_FOUND", "This campaign has no goal with that id"));
    const error = await client(fetch)
      .campaigns.goals.update("c", "nope", { name: "X" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ code: "GOAL_NOT_FOUND" });
  });

  it("report sends both ends of the range and the sections; funnel its run and limit", async () => {
    const report = { filtersApplied: { timezone: "America/Mexico_City", startDate: "a", endDate: "b", include: { metrics: true, chart: false, goals: true } } } as CampaignReport;
    const funnel: CampaignFunnel = { message: "0 runs", data: { campaignId: "c", runs: [] } };
    const { fetch, sent } = fakeFetch(ok(report), ok(funnel), ok(report));
    const platic = client(fetch);
    await expect(platic.campaigns.report("c", { startDate: "2026-11-01", endDate: "2026-11-30", include: ["metrics", "goals"] })).resolves.toEqual(report);
    await expect(platic.campaigns.funnel("c", { limit: 3 })).resolves.toEqual(funnel);
    await platic.campaigns.report("c");
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ startDate: "2026-11-01", endDate: "2026-11-30", include: "metrics,goals" });
    expect(Object.fromEntries(sent[1]!.url.searchParams)).toEqual({ limit: "3" });
    expect(Object.fromEntries(sent[2]!.url.searchParams)).toEqual({});
    // @ts-expect-error startDate goes with endDate
    const half: Parameters<Platic["campaigns"]["report"]>[1] = { startDate: "2026-11-01" };
    expect(half).toBeDefined();
  });

  it("runs.export returns the signed URL and waits 310 s by default", async () => {
    const exported = { campaignId: "c", runId: "r1", rowCount: 3, downloadUrl: "https://storage.example/x", warnings: [] } as unknown as CampaignRunExport;
    const { fetch, sent } = fakeFetch(ok(exported));
    await expect(client(fetch).campaigns.runs.export("c", "r/1")).resolves.toEqual(exported);
    expect(calls(sent)).toEqual(["POST /v1/campaigns/c/runs/r%2F1/export"]);

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const hang = fakeFetch("hang");
    let outcome: unknown = "pending";
    const pending = client(hang.fetch, { timeoutMs: 15, maxRetries: 0 })
      .campaigns.runs.export("c", "r1")
      .then(
        () => (outcome = "answered"),
        (error: unknown) => (outcome = error),
      );
    await vi.advanceTimersByTimeAsync(309_999);
    expect(outcome).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(outcome).toBeInstanceOf(PlaticTimeoutError);
  });
});

describe("campaigns.update and get with the button's destination", () => {
  it("update sends ctaTargetUrl and ctaLabel, or cta: null to remove it", async () => {
    const { fetch, sent } = fakeFetch(
      ok({ id: "c", owners: [], lastUpdate: "x", cta: { targetUrl: "https://store.example/", label: "Buy" } }),
      ok({ id: "c", owners: [], lastUpdate: "y", cta: null }),
    );
    const platic = client(fetch);
    await expect(platic.campaigns.update("c", { ctaTargetUrl: "https://store.example", ctaLabel: "Buy" })).resolves.toMatchObject({ cta: { label: "Buy" } });
    await expect(platic.campaigns.update("c", { cta: null })).resolves.toMatchObject({ cta: null });
    expect(sent.map((r) => r.body)).toEqual([{ ctaTargetUrl: "https://store.example", ctaLabel: "Buy" }, { cta: null }]);
  });

  it("get returns the selected template, the destination and the submissions", async () => {
    const detail = { ...campaign("a"), template: { name: "venta", status: "APPROVED" }, cta: null, templateSubmissions: [] };
    const { fetch } = fakeFetch(ok(detail));
    await expect(client(fetch).campaigns.get("a")).resolves.toEqual(detail);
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

  it("add takes a source instead of a list (a search, a tag or ids, with dryRun), and removeMany takes contacts out in bulk", async () => {
    const counted = { source: "search", dryRun: true, message: "Entrarían 12", preview: { count: 12 } } as CampaignAudienceSourceResult;
    const removed = { target: "phones", message: "Quitados 2", removed: 2 } as CampaignAudienceTargetResult;
    const { fetch, sent } = fakeFetch(ok(counted), ok({ ...counted, dryRun: false, source: "tag" }), dropped(), ok(removed));
    const platic = client(fetch);
    const preview = await platic.campaigns.audience.add("c", { searchId: "s1", topN: 12, dryRun: true });
    expectTypeOf(preview).toEqualTypeOf<CampaignAudienceSourceResult>();
    expect(preview).toEqual(counted);
    await platic.campaigns.audience.add("c", { tag: "vip" });
    const result = await platic.campaigns.audience.removeMany("c", { phoneNumbers: ["5215512345678", "5215587654321"] });
    expectTypeOf(result).toEqualTypeOf<CampaignAudienceTargetResult>();
    expect(result).toEqual(removed);
    expect(calls(sent)).toEqual(["POST /v1/campaigns/c/audience", "POST /v1/campaigns/c/audience", "POST /v1/campaigns/c/audience/remove", "POST /v1/campaigns/c/audience/remove"]);
    expect(sent.map((r) => r.body)).toEqual([
      { searchId: "s1", topN: 12, dryRun: true },
      { tag: "vip" },
      { phoneNumbers: ["5215512345678", "5215587654321"] },
      { phoneNumbers: ["5215512345678", "5215587654321"] },
    ]);
  });
});
