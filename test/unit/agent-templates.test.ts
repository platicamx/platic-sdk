import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  InvalidRequestError,
  NotFoundError,
  PermissionDeniedError,
  Platic,
  PlaticApiError,
  PlaticUsageError,
  ServiceUnavailableError,
  type AgentTemplate,
  type AgentTemplateSetup,
  type ClientOptions,
  type InstalledAgentTemplate,
  type TemplateSetup,
  type TemplateSetupSlot,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

/** The API's answer: `data`, and `nextStep` next to it. */
const answer = (data: unknown, nextStep: string, status = 200) => json(status, { status: "success", message: "m", data, nextStep });

const TEMPLATE: AgentTemplate = {
  slug: "atencion-a-clientes",
  version: 3,
  name: "Atención a clientes",
  summary: "Responde dudas y da seguimiento a pedidos.",
  description: "Un agente que atiende a tus clientes por WhatsApp.",
  category: "support",
  does: ["Responde preguntas frecuentes", "Consulta el estado de un pedido"],
  team: "Atención a clientes",
  knowledge: "Políticas de envío y devoluciones",
  channels: [{ id: "whatsapp", name: "WhatsApp", logoUrl: "https://app.platica.mx/images/whatsapp.svg" }],
  tools: [{ id: "shopify", name: "Shopify", logoUrl: null }],
  features: [{ id: "escalations", name: "Escalaciones" }],
  imageUrl: null,
  slots: [
    { id: "horario", kind: "variable", label: "Horario de atención", required: true },
    { id: "pedidos", kind: "tool", label: "Tienda en línea", required: false },
  ],
};

const SLOTS: TemplateSetupSlot[] = [
  {
    id: "horario",
    kind: "variable",
    label: "Horario de atención",
    detail: "Falta en las instrucciones.",
    required: true,
    state: "pending",
    openUrl: null,
    variables: [{ key: "horario", label: "Horario", placeholder: "{{horario}}" }],
  },
  { id: "pedidos", kind: "tool", label: "Tienda en línea", detail: "Sin conectar.", required: false, state: "pending", openUrl: null, provider: { type: "mcp", id: "shopify" } },
  {
    id: "canal",
    kind: "channel",
    label: "Canal",
    detail: "Sin canal.",
    required: true,
    state: "done",
    openUrl: "https://app.platica.mx/workspace/ws1/agents/agent_1",
    channels: [{ id: "whatsapp", name: "WhatsApp" }],
  },
  { id: "conocimiento", kind: "knowledge", label: "Conocimiento", detail: "Sin archivos.", required: false, state: "skipped", openUrl: null, hint: "Tus políticas de envío." },
];

const SETUP: TemplateSetup = { template: { slug: TEMPLATE.slug, name: TEMPLATE.name, version: 3 }, status: "in_progress", ready: false, done: 2, total: 4, slots: SLOTS };

describe("agentTemplates", () => {
  it("list returns the directory as the API answers it", async () => {
    const { fetch, sent } = fakeFetch(answer([TEMPLATE], "Install one with POST /v1/agent-templates/{slug}/install."));
    const templates = await client(fetch, { workspace: "ws_2" }).agentTemplates.list();
    expectTypeOf(templates).toEqualTypeOf<AgentTemplate[]>();
    expect(templates).toEqual([TEMPLATE]);
    expect(calls(sent)).toEqual(["GET /v1/agent-templates"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ workspace: "ws_2" });
  });

  it("install creates the agent once, without a body or a key, and returns it with its setup and nextStep", async () => {
    const installed = { agent: { id: "agent_1", name: "Atención a clientes", url: "https://app.platica.mx/workspace/ws1/agents/agent_1" }, setup: SETUP };
    const { fetch, sent } = fakeFetch(answer(installed, "The agent agent_1 was created as a draft with 2 pending items.", 201));
    const result = await client(fetch).agentTemplates.install("atencion-a-clientes");
    expectTypeOf(result).toEqualTypeOf<InstalledAgentTemplate>();
    expect(result).toEqual({ ...installed, nextStep: "The agent agent_1 was created as a draft with 2 pending items." });
    expect(calls(sent)).toEqual(["POST /v1/agent-templates/atencion-a-clientes/install"]);
    expect(sent[0]!.body).toBeUndefined();
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(sent[0]!.headers["content-type"]).toBeUndefined();
  });

  it("install is never retried: each call creates another agent, even after a lost answer or a 503", async () => {
    for (const reply of [dropped(), fail(503, "TEMPORARILY_UNAVAILABLE", "Agents are temporarily unavailable; try again", {}, { "retry-after": "1" })]) {
      const { fetch, sent } = fakeFetch(reply, answer({ agent: { id: "agent_2", name: "x", url: "u" }, setup: null }, "", 201));
      await expect(client(fetch).agentTemplates.install("atencion-a-clientes")).rejects.toMatchObject({ request: { attempts: 1 } });
      expect(sent).toHaveLength(1);
    }
  });

  it("an agent created whose list could not be saved comes back in details.agentId", async () => {
    const message = "Agent agent_9 was created as a draft, but its list of pending items could not be saved.";
    const { fetch } = fakeFetch(fail(502, "UPSTREAM_ERROR", message, { agentId: "agent_9" }));
    const error = (await client(fetch)
      .agentTemplates.install("atencion-a-clientes")
      .catch((e: unknown) => e)) as ServiceUnavailableError;
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toMatchObject({ status: 502, code: "UPSTREAM_ERROR", message, details: { agentId: "agent_9" } });
    expectTypeOf(error.details.agentId).toEqualTypeOf<string | undefined>();
  });

  it("the API's refusals of an install keep their code and class", async () => {
    const { fetch } = fakeFetch(
      fail(404, "AGENT_TEMPLATE_NOT_FOUND", "That agent template does not exist."),
      fail(402, "CREDIT_LIMIT_REACHED", "The workspace has no credit left."),
      fail(409, "AGENT_TEMPLATE_UNAVAILABLE", "This workspace does not use agents with versions."),
      fail(403, "READ_ONLY_CREDENTIAL", "This credential can only read."),
    );
    const platic = client(fetch);
    const missing = await platic.agentTemplates.install("no-existe").catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(missing).toMatchObject({ code: "AGENT_TEMPLATE_NOT_FOUND" });
    const credit = await platic.agentTemplates.install("atencion-a-clientes").catch((e: unknown) => e);
    expect(credit).toBeInstanceOf(PlaticApiError);
    expect(credit).toMatchObject({ status: 402, code: "CREDIT_LIMIT_REACHED" });
    await expect(platic.agentTemplates.install("atencion-a-clientes")).rejects.toBeInstanceOf(ConflictError);
    await expect(platic.agentTemplates.install("atencion-a-clientes")).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe("agents.templateSetup", () => {
  it("get returns the pending items, typed by kind, with nextStep", async () => {
    const { fetch, sent } = fakeFetch(answer({ agentId: "agent_1", setup: SETUP }, "Horario de atención: replace {{horario}} in the draft's instructions."));
    const result = await client(fetch).agents.templateSetup.get("agent_1");
    expectTypeOf(result).toEqualTypeOf<AgentTemplateSetup>();
    expect(result).toEqual({ agentId: "agent_1", setup: SETUP, nextStep: "Horario de atención: replace {{horario}} in the draft's instructions." });
    expect(calls(sent)).toEqual(["GET /v1/agents/agent_1/template-setup"]);
    const placeholders = result.setup!.slots.flatMap((slot) => (slot.kind === "variable" ? slot.variables.map((variable) => variable.placeholder) : []));
    expect(placeholders).toEqual(["{{horario}}"]);
    const tool = result.setup!.slots.find((slot) => slot.kind === "tool");
    if (tool?.kind !== "tool") throw new Error("expected a tool item");
    expectTypeOf(tool.provider).toEqualTypeOf<{ type: "mcp" | "app"; id: string }>();
  });

  it("an agent that does not come from a template answers setup null; an answer without nextStep gives an empty one", async () => {
    const { fetch } = fakeFetch(ok({ agentId: "agent_1", setup: null }));
    await expect(client(fetch).agents.templateSetup.get("agent_1")).resolves.toEqual({ agentId: "agent_1", setup: null, nextStep: "" });
  });

  it("update sends the action and its slotId, and returns the list after the change", async () => {
    const skipped = { ...SETUP, done: 3, slots: SLOTS.map((slot) => (slot.id === "pedidos" ? { ...slot, state: "skipped" as const } : slot)) };
    const completed = { ...SETUP, status: "completed" as const, ready: true, done: 4 };
    const { fetch, sent } = fakeFetch(
      answer({ agentId: "agent_1", setup: skipped }, "Each item is marked done when Platica sees it in the agent."),
      answer({ agentId: "agent_1", setup: completed }, "The template is finished."),
    );
    const platic = client(fetch);
    await expect(platic.agents.templateSetup.update("agent_1", { action: "skip", slotId: "pedidos" })).resolves.toMatchObject({ setup: { done: 3 } });
    await expect(platic.agents.templateSetup.update("agent_1", { action: "complete" })).resolves.toEqual({
      agentId: "agent_1",
      setup: completed,
      nextStep: "The template is finished.",
    });
    expect(calls(sent)).toEqual(["POST /v1/agents/agent_1/template-setup", "POST /v1/agents/agent_1/template-setup"]);
    expect(sent.map((request) => request.body)).toEqual([{ action: "skip", slotId: "pedidos" }, { action: "complete" }]);
  });

  it("update leaves the list the same when repeated: retried as it is, without a key", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), dropped(), answer({ agentId: "agent_1", setup: SETUP }, "x"));
    await client(fetch).agents.templateSetup.update("agent_1", { action: "unskip", slotId: "conocimiento" });
    expect(sent).toHaveLength(3);
    expect(sent.every((request) => request.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("skip and unskip without slotId are refused before anything is sent", async () => {
    const { fetch, sent } = fakeFetch(ok({ agentId: "agent_1", setup: SETUP }));
    const platic = client(fetch);
    for (const action of ["skip", "unskip"] as const) {
      // @ts-expect-error skip and unskip need the slotId of the item.
      const error = await platic.agents.templateSetup.update("agent_1", { action }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PlaticUsageError);
      expect((error as Error).message).toBe(`updateAgentTemplateSetup: ${action} needs the slotId of the item`);
    }
    expect(sent).toHaveLength(0);
  });

  it("the API's refusals of a setup keep their code, class and details", async () => {
    const { fetch } = fakeFetch(
      failWith(400, {
        code: "INVALID_REQUEST",
        message: "action is skip, unskip, complete or dismiss",
        issues: [{ path: ["action"], code: "invalid_enum_value", message: "action is skip, unskip, complete or dismiss" }],
      }),
      fail(400, "AGENT_TEMPLATE_SLOT_REQUIRED", "This item cannot be skipped."),
      fail(404, "AGENT_TEMPLATE_SETUP_NOT_FOUND", "This agent does not come from a template."),
      fail(404, "AGENT_TEMPLATE_SLOT_NOT_FOUND", "That item does not exist."),
      fail(409, "AGENT_TEMPLATE_SETUP_INCOMPLETE", "There are required items pending."),
      fail(409, "AGENT_TEMPLATE_SETUP_CLOSED", "The template of this agent is already finished.", { status: "completed" }),
    );
    const platic = client(fetch);
    const invalid = (await platic.agents.templateSetup.update("agent_1", { action: "publish" as "complete" }).catch((e: unknown) => e)) as InvalidRequestError;
    expect(invalid).toBeInstanceOf(InvalidRequestError);
    expect(invalid.issues).toEqual([{ path: ["action"], code: "invalid_enum_value", message: "action is skip, unskip, complete or dismiss" }]);
    await expect(platic.agents.templateSetup.update("agent_1", { action: "skip", slotId: "horario" })).rejects.toMatchObject({ code: "AGENT_TEMPLATE_SLOT_REQUIRED" });
    await expect(platic.agents.templateSetup.get("agent_2")).rejects.toBeInstanceOf(NotFoundError);
    await expect(platic.agents.templateSetup.update("agent_1", { action: "unskip", slotId: "otro" })).rejects.toMatchObject({ code: "AGENT_TEMPLATE_SLOT_NOT_FOUND" });
    await expect(platic.agents.templateSetup.update("agent_1", { action: "complete" })).rejects.toMatchObject({ code: "AGENT_TEMPLATE_SETUP_INCOMPLETE" });
    const closed = await platic.agents.templateSetup.update("agent_1", { action: "skip", slotId: "pedidos" }).catch((e: unknown) => e);
    expect(closed).toBeInstanceOf(ConflictError);
    expect(closed).toMatchObject({ code: "AGENT_TEMPLATE_SETUP_CLOSED", details: { status: "completed" } });
  });
});
