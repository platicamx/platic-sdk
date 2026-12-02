import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  DEFAULT_BASE_URL,
  InvalidConfigError,
  InvalidRequestError,
  NotFoundError,
  Platic,
  REASONING_EFFORTS,
  ServiceUnavailableError,
  type AgentConfig,
  type AgentConfigWrite,
  type AgentDeletion,
  type AgentResource,
  type ClientOptions,
  type CurrentPublication,
  type DraftChangeResult,
  type DraftResource,
  type PublicActor,
  type ReasoningEffort,
  type ValidationResult,
  type VersionSummary,
} from "../../src/index.js";
import { calls, dropped, fail, fakeFetch, json, ok, page } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const AGENT = {
  id: "agent_1",
  name: "Soporte",
  status: "active",
  owners: [],
  draft: { versionId: "v2", number: 2 },
  publication: { versionId: "v1", number: 1 },
} as unknown as AgentResource;
const CHANGED = { changed: true, draft: { versionId: "v2", number: 2 } } as unknown as DraftChangeResult;
const PUBLISHED = { agentId: "agent_1", publication: { versionId: "v2", number: 2 } } as unknown as CurrentPublication;

describe("the minimal example: create, change the draft, publish", () => {
  it("is three requests, each with the body you wrote", async () => {
    const { fetch, sent } = fakeFetch(ok(AGENT, 201), ok(CHANGED), ok(PUBLISHED));
    const platic = new Platic({ apiKey: "pl_key_k_secret", fetch });
    const agent = await platic.agents.create({ name: "Soporte", instructions: "Answer in Spanish." });
    await platic.agents.draft.update(agent.id, { instructions: "Answer in Spanish, briefly." });
    const publication = await platic.agents.publish(agent.id);
    expect(publication).toEqual(PUBLISHED);
    expect(calls(sent)).toEqual(["POST /v1/agents", "PATCH /v1/agents/agent_1/draft", "POST /v1/agents/agent_1/publication"]);
    expect(sent.map((r) => r.body)).toEqual([{ name: "Soporte", instructions: "Answer in Spanish." }, { instructions: "Answer in Spanish, briefly." }, undefined]);
    expect(sent.every((r) => r.url.href.startsWith(`${DEFAULT_BASE_URL}/v1/agents`))).toBe(true);
    expectTypeOf(platic.agents.publish).returns.toEqualTypeOf<Promise<CurrentPublication>>();
  });
});

describe("agents.publish", () => {
  it("without arguments publishes the draft: no body and no content type", async () => {
    const { fetch, sent } = fakeFetch(ok(PUBLISHED));
    await expect(client(fetch).agents.publish("agent_1")).resolves.toEqual(PUBLISHED);
    expect(calls(sent)).toEqual(["POST /v1/agents/agent_1/publication"]);
    expect(sent[0]!.body).toBeUndefined();
    expect(sent[0]!.headers["content-type"]).toBeUndefined();
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
  });

  it("with { versionId } publishes that version", async () => {
    const { fetch, sent } = fakeFetch(ok(PUBLISHED));
    await client(fetch).agents.publish("agent_1", { versionId: "v3" });
    expect(sent[0]!.body).toEqual({ versionId: "v3" });
  });

  it("an empty object is the same as no arguments; a note alone goes in the body", async () => {
    const { fetch, sent } = fakeFetch(ok(PUBLISHED));
    await client(fetch).agents.publish("agent_1", {});
    await client(fetch).agents.publish("agent_1", { note: "Precios de diciembre" });
    expect(sent.map((r) => r.body)).toEqual([undefined, { note: "Precios de diciembre" }]);
  });

  it("a lost answer repeats the publication with the same retry key", async () => {
    const { fetch, sent } = fakeFetch(dropped(), ok(PUBLISHED));
    await client(fetch).agents.publish("agent_1", { versionId: "v3" });
    expect(sent).toHaveLength(2);
    expect(sent[1]!.headers).toEqual(sent[0]!.headers);
  });

  it("rollback to a version never published is a ConflictError, not retried", async () => {
    const { fetch, sent } = fakeFetch(fail(409, "NOT_PREVIOUSLY_PUBLISHED", "v4 was never published"));
    const error = await client(fetch)
      .agents.rollback("agent_1", { versionId: "v4" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: "NOT_PREVIOUSLY_PUBLISHED", request: { operation: "rollback", attempts: 1 } });
    expect(sent).toHaveLength(1);
  });
});

describe("agents.delete", () => {
  it("is one DELETE and returns { id, deleted: true }", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "agent_1", deleted: true }));
    const result = await client(fetch).agents.delete("agent 1");
    expect(result).toEqual({ id: "agent_1", deleted: true });
    expectTypeOf(result).toEqualTypeOf<AgentDeletion>();
    expect(calls(sent)).toEqual(["DELETE /v1/agents/agent%201"]);
    expect(sent[0]!.body).toBeUndefined();
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("is never retried, not even after a 503 or a lost answer", async () => {
    const unavailable = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), ok({ id: "agent_1", deleted: true }));
    await expect(client(unavailable.fetch).agents.delete("agent_1")).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(unavailable.sent).toHaveLength(1);
    const lost = fakeFetch(dropped(), ok({ id: "agent_1", deleted: true }));
    await expect(client(lost.fetch).agents.delete("agent_1")).rejects.toMatchObject({ request: { attempts: 1 } });
    expect(lost.sent).toHaveLength(1);
  });

  it("an agent that is not there is a NotFoundError", async () => {
    const { fetch } = fakeFetch(fail(404, "AGENT_NOT_FOUND"));
    await expect(client(fetch).agents.delete("agent_1")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("agents.copy: a copy that answers 503 half done", () => {
  const unfinished = () => fail(503, "KNOWLEDGE_ENGINE_UNAVAILABLE", "Agent agent_9 was created inactive, but its files could not be linked yet", { agentId: "agent_9" });

  it("is repeated with the same retry key, which finishes the same copy instead of making another", async () => {
    const { fetch, sent } = fakeFetch(unfinished(), unfinished(), ok({ ...AGENT, id: "agent_9", status: "inactive" }, 201));
    const copy = await client(fetch, { maxRetries: 2 }).agents.copy("agent_1", { name: "Copia", files: { include: true } });
    expect(copy.id).toBe("agent_9");
    expect(calls(sent)).toEqual(Array(3).fill("POST /v1/agents/agent_1/copies"));
    const keys = sent.map((r) => r.headers["idempotency-key"]);
    expect(keys[0]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
    expect(new Set(keys).size).toBe(1);
    expect(sent.every((r) => JSON.stringify(r.body) === JSON.stringify(sent[0]!.body))).toBe(true);
  });

  it("when it never finishes, the error names the inactive copy in details.agentId", async () => {
    const { fetch, sent } = fakeFetch(unfinished());
    const error = (await client(fetch, { maxRetries: 1 })
      .agents.copy("agent_1", { name: "Copia", files: { include: true } })
      .catch((e: unknown) => e)) as ServiceUnavailableError;
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error.code).toBe("KNOWLEDGE_ENGINE_UNAVAILABLE");
    expect(error.details.agentId).toBe("agent_9");
    expectTypeOf(error.details.agentId).toEqualTypeOf<string | undefined>();
    expect(error.request).toMatchObject({ operation: "copyAgent", attempts: 2 });
    expect(new Set(sent.map((r) => r.headers["idempotency-key"])).size).toBe(1);
  });

  it("two calls of copy are two copies: each has its own key", async () => {
    const { fetch, sent } = fakeFetch(ok(AGENT, 201));
    await client(fetch).agents.copy("agent_1", { name: "A" });
    await client(fetch).agents.copy("agent_1", { name: "A" });
    expect(sent[0]!.headers["idempotency-key"]).not.toBe(sent[1]!.headers["idempotency-key"]);
  });
});

describe("reading agents, versions and publications", () => {
  it("list returns one page; iterate follows nextPageToken", async () => {
    const { fetch, sent } = fakeFetch(page([{ id: "a1" }], "p2"), page([{ id: "a2" }], null));
    const ids: string[] = [];
    for await (const agent of client(fetch).agents.iterate({ limit: 1 })) ids.push(agent.id);
    expect(ids).toEqual(["a1", "a2"]);
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([{ limit: "1" }, { limit: "1", pageToken: "p2" }]);
  });

  it("versions.compare sends the second version as ?with=", async () => {
    const { fetch, sent } = fakeFetch(ok({ from: "v3", to: "v5", sections: [] }));
    await client(fetch).agents.versions.compare("agent_1", "v3", "v5");
    expect(calls(sent)).toEqual(["GET /v1/agents/agent_1/versions/v3/compare"]);
    expect(sent[0]!.url.searchParams.get("with")).toBe("v5");
  });

  it("versions.iterate and publications.iterate read every page", async () => {
    const { fetch, sent } = fakeFetch(page([{ versionId: "v2" }], "n"), page([{ versionId: "v1" }]), page([{ publicationId: "p1" }]));
    const versions: unknown[] = [];
    for await (const version of client(fetch).agents.versions.iterate("agent_1")) versions.push(version);
    const publications: unknown[] = [];
    for await (const publication of client(fetch).agents.publications.iterate("agent_1")) publications.push(publication);
    expect(versions).toHaveLength(2);
    expect(publications).toHaveLength(1);
    expect(calls(sent)).toEqual(["GET /v1/agents/agent_1/versions", "GET /v1/agents/agent_1/versions", "GET /v1/agents/agent_1/publications"]);
  });

  it("draft.restore and draft.validate send what you give them", async () => {
    const { fetch, sent } = fakeFetch(ok(CHANGED));
    await client(fetch).agents.draft.restore("agent_1", { versionId: "v3" });
    await client(fetch).agents.draft.validate("agent_1", { instructions: "Be brief." });
    expect(calls(sent)).toEqual(["POST /v1/agents/agent_1/draft/restore", "POST /v1/agents/agent_1/draft/validate"]);
    expect(sent.map((r) => r.body)).toEqual([{ versionId: "v3" }, { instructions: "Be brief." }]);
    expect(sent[1]!.headers["idempotency-key"]).toBeUndefined();
  });
});

describe("the config is flat (format 3), and the history says who changed it in public terms", () => {
  const CONFIG: AgentConfigWrite = {
    description: "",
    instructions: "Answer in Spanish.",
    model: "auto",
    modelPriority: "balanced",
    fallbackModels: [],
    memory: false,
    fileAttachments: false,
    scheduledTasks: { enabled: false, allowExternalRecipients: false },
    multilingual: { enabled: false, transcription: { contextPrompt: "", keywords: [] }, audio: { mode: "when_audio" } },
    workingMessage: {
      enabled: false,
      trigger: { type: "toolCallCount", minToolCalls: 2, toolNames: [], match: "exact" },
      message: { enabled: false, mode: "fixed", fixedText: "", aiPrompt: "" },
      sticker: { enabled: false, url: "" },
    },
    subagents: [],
    assistance: { enabled: true, escalations: [{ escalationId: "esc_1", enabled: true }] },
    schedule: {
      serviceHours: Object.fromEntries(
        ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => [day, { open: true, start: null, end: null }]),
      ) as AgentConfig["schedule"]["serviceHours"],
      outOfServiceBehavior: "limited",
    },
    guardrails: { enabled: true, rules: ["No insults."], message: "", conversationStrikeThreshold: 3, clientStrikeThreshold: 3 },
    followUp: { enabled: false, delayMinutes: 60, maxConsecutiveMessages: 1, messageType: "automatic", customMessage: "", customInstructions: "" },
  };

  it("has the 15 sections, in order, and none of the old ones", () => {
    expect(Object.keys(CONFIG)).toEqual([
      "description",
      "instructions",
      "model",
      "modelPriority",
      "fallbackModels",
      "memory",
      "fileAttachments",
      "scheduledTasks",
      "multilingual",
      "workingMessage",
      "subagents",
      "assistance",
      "schedule",
      "guardrails",
      "followUp",
    ]);
    expectTypeOf<AgentConfig["modelPriority"]>().toEqualTypeOf<"balanced" | "speed" | "cost" | "intelligence">();
    expectTypeOf<keyof AgentConfig["assistance"]>().toEqualTypeOf<"enabled" | "escalations">();
    expectTypeOf<keyof AgentConfig["schedule"]>().toEqualTypeOf<"serviceHours" | "outOfServiceBehavior">();
    expectTypeOf<AgentConfig["schedule"]["outOfServiceBehavior"]>().toEqualTypeOf<"limited" | "queue" | "outOfService">();
    expectTypeOf<AgentConfigWrite["schedule"]["outOfServiceBehavior"]>().toEqualTypeOf<"limited" | "outOfService">();
    expectTypeOf<Extract<keyof AgentConfig["multilingual"], "responseLanguage">>().toEqualTypeOf<never>();
    expectTypeOf<Extract<keyof AgentConfig, "runtime" | "profile" | "support" | "communication">>().toEqualTypeOf<never>();
  });

  it("draft.replace sends { config, note } with no schema version", async () => {
    const { fetch, sent } = fakeFetch(ok(CHANGED));
    await client(fetch).agents.draft.replace("agent_1", { config: CONFIG, note: "V1" });
    expect(calls(sent)).toEqual(["PUT /v1/agents/agent_1/draft"]);
    expect(sent[0]!.body).toEqual({ config: CONFIG, note: "V1" });
  });

  it("createdBy is a person by email, an API key or an agent; source is app, api, mcp or assistant", async () => {
    const actors: PublicActor[] = [
      { kind: "user", email: "ana@example.com" },
      { kind: "api_key", keyId: "key_1" },
      { kind: "agent", agentId: "agent_9" },
    ];
    const versions = actors.map((createdBy, index) => ({ versionId: `v${index + 1}`, number: index + 1, createdBy, source: (["app", "api", "assistant"] as const)[index] }));
    const { fetch } = fakeFetch(page(versions));
    const listed = await client(fetch).agents.versions.list("agent_1");
    expect(listed.data.map((version) => [version.createdBy, version.source])).toEqual(versions.map((version) => [version.createdBy, version.source]));
    expectTypeOf<VersionSummary["source"]>().toEqualTypeOf<"app" | "api" | "mcp" | "assistant">();
    expectTypeOf<PublicActor["kind"]>().toEqualTypeOf<"user" | "api_key" | "agent">();
    expectTypeOf<Extract<keyof VersionSummary, "configSchemaVersion" | "changedSections">>().toEqualTypeOf<never>();
  });
});

describe("model: the reasoning effort is a suffix of the model's name, and adding a fallback needs an own key", () => {
  const MODELS = { model: "gpt-6.1-terra-high", fallbackModels: ["openai/gpt-6.1-terra-high", "google/gemini-3-pro"] };
  // The two 422 bodies as /v1/agents writes them: the stable code and what it brings in `details`.
  const unsupported = () =>
    json(422, {
      code: 422,
      error: "Unprocessable Entity - gpt-6.1-sol does not accept the reasoning effort 'none'",
      details: {
        code: "UNSUPPORTED_REASONING_EFFORT",
        message:
          "gpt-6.1-sol does not accept the reasoning effort 'none'; use one of low, medium, high, xhigh, or no suffix for its default. The reasoning effort is a suffix of the model name.",
        issues: [{ path: ["model"], message: "gpt-6.1-sol-none: gpt-6.1-sol does not accept the reasoning effort 'none' (it accepts low, medium, high, xhigh)" }],
        model: "gpt-6.1-sol",
        effort: "none",
        supportedEfforts: ["low", "medium", "high", "xhigh"],
      },
    });
  const needsKey = () =>
    json(422, {
      code: 422,
      error: "Unprocessable Entity - Adding a fallback model needs a model provider key connected in this workspace",
      details: {
        code: "MODEL_FALLBACKS_REQUIRE_OWN_KEY",
        message:
          "Adding a fallback model needs a model provider key connected in this workspace; with Platica's models the agent already switches models when one fails. Check the workspace's keys with GET /v1/ai-providers.",
        issues: [{ path: ["fallbackModels"], message: "Connect a model provider key to add fallback models" }],
      },
    });

  it("REASONING_EFFORTS lists the seven efforts, from least to most", () => {
    expect([...REASONING_EFFORTS]).toEqual(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);
    expectTypeOf<ReasoningEffort>().toEqualTypeOf<"none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max">();
  });

  it("draft.update sends a suffixed model and fallbacks as written, and draft.get returns them untouched", async () => {
    const draft = { agentId: "agent_1", draft: { versionId: "v3", number: 3 }, config: { ...MODELS, modelPriority: "balanced" } } as unknown as DraftResource;
    const { fetch, sent } = fakeFetch(ok(CHANGED), ok(draft));
    const platic = client(fetch);
    await expect(platic.agents.draft.update("agent_1", MODELS)).resolves.toEqual(CHANGED);
    const read = await platic.agents.draft.get("agent_1");
    expect(calls(sent)).toEqual(["PATCH /v1/agents/agent_1/draft", "GET /v1/agents/agent_1/draft"]);
    expect(sent[0]!.body).toEqual(MODELS);
    expect([read.config.model, read.config.fallbackModels, read.config.modelPriority]).toEqual([MODELS.model, MODELS.fallbackModels, "balanced"]);
  });

  it("an effort the model does not accept is InvalidConfigError UNSUPPORTED_REASONING_EFFORT, with the model, the effort and the ones it accepts; sent once", async () => {
    const { fetch, sent } = fakeFetch(unsupported());
    const error = (await client(fetch)
      .agents.draft.update("agent_1", { model: "gpt-6.1-sol-none" })
      .catch((e: unknown) => e)) as InvalidConfigError;
    expect(error).toBeInstanceOf(InvalidConfigError);
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error).toMatchObject({
      status: 422,
      code: "UNSUPPORTED_REASONING_EFFORT",
      details: { model: "gpt-6.1-sol", effort: "none", supportedEfforts: ["low", "medium", "high", "xhigh"] },
      request: { operation: "updateDraft", method: "PATCH", path: "/v1/agents/agent_1/draft", attempts: 1 },
    });
    expect(error.message).toMatch(/^gpt-6\.1-sol does not accept the reasoning effort 'none'; use one of low, medium, high, xhigh/);
    expect(error.supportedEfforts).toEqual(["low", "medium", "high", "xhigh"]);
    expect(error.issues.map((issue) => issue.path)).toEqual([["model"]]);
    expectTypeOf(error.supportedEfforts).toEqualTypeOf<ReasoningEffort[]>();
    expectTypeOf(error.details.effort).toEqualTypeOf<ReasoningEffort | undefined>();
    expectTypeOf(error.details.model).toEqualTypeOf<string | undefined>();
    expect(sent).toHaveLength(1);
  });

  it("adding a fallback without a key of its own is InvalidConfigError MODEL_FALLBACKS_REQUIRE_OWN_KEY on fallbackModels; sent once", async () => {
    const { fetch, sent } = fakeFetch(needsKey());
    const error = (await client(fetch)
      .agents.draft.update("agent_1", { fallbackModels: ["openai/gpt-6.1-terra-high"] })
      .catch((e: unknown) => e)) as InvalidConfigError;
    expect(error).toBeInstanceOf(InvalidConfigError);
    expect(error).toMatchObject({ status: 422, code: "MODEL_FALLBACKS_REQUIRE_OWN_KEY", request: { operation: "updateDraft", attempts: 1 } });
    expect(error.message).toMatch(/^Adding a fallback model needs a model provider key connected in this workspace/);
    expect(error.issues).toEqual([{ path: ["fallbackModels"], message: "Connect a model provider key to add fallback models" }]);
    expect(error.supportedEfforts).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it("creating an agent or a subagent, replacing and restoring the draft raise both the same way", async () => {
    const LINK = { alias: "facturas", mode: "delegate", enabled: true, description: "d", delegationCriteria: "c", completionCriteria: "c", oneWayDelegation: false } as const;
    const writes: Array<[string, (platic: Platic) => Promise<unknown>]> = [
      ["createAgent", (platic) => platic.agents.create({ name: "Soporte", ...MODELS })],
      ["createSubagent", (platic) => platic.agents.subagents.create("agent_1", { child: { name: "Facturas", ...MODELS }, link: LINK })],
      ["replaceDraft", (platic) => platic.agents.draft.replace("agent_1", { config: { ...MODELS } as never })],
      ["restoreVersion", (platic) => platic.agents.draft.restore("agent_1", { versionId: "v2" })],
    ];
    for (const [operation, write] of writes) {
      for (const [reply, code] of [
        [unsupported, "UNSUPPORTED_REASONING_EFFORT"],
        [needsKey, "MODEL_FALLBACKS_REQUIRE_OWN_KEY"],
      ] as const) {
        const { fetch, sent } = fakeFetch(reply());
        const error = (await write(client(fetch)).catch((e: unknown) => e)) as InvalidConfigError;
        expect([operation, error instanceof InvalidConfigError, error.code, error.request.operation, sent.length]).toEqual([operation, true, code, operation, 1]);
      }
    }
  });

  it("draft.validate answers both as issues, not as an error", async () => {
    const result: ValidationResult = {
      valid: false,
      publishable: false,
      issues: [
        { path: ["model"], message: "gpt-6.1-sol does not accept the reasoning effort 'none'", code: "UNSUPPORTED_REASONING_EFFORT", stage: "save" },
        { path: ["fallbackModels"], message: "Connect a model provider key to add fallback models", code: "MODEL_FALLBACKS_REQUIRE_OWN_KEY", stage: "save" },
      ],
    };
    const { fetch, sent } = fakeFetch(ok(result));
    const answer = await client(fetch).agents.draft.validate("agent_1", { model: "gpt-6.1-sol-none", fallbackModels: ["openai/gpt-6.1-terra-high"] });
    expect(answer).toEqual(result);
    expect(sent[0]!.body).toEqual({ model: "gpt-6.1-sol-none", fallbackModels: ["openai/gpt-6.1-terra-high"] });
  });
});
