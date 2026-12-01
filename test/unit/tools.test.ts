import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  InvalidRequestError,
  NotFoundError,
  Platic,
  ServiceUnavailableError,
  type AgentTool,
  type ApiTool,
  type ApiToolSummary,
  type AvailableAgentTool,
  type ClientOptions,
  type McpServer,
  type McpServerSummary,
  type WorkspaceTool,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, noContent, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const TOOL = { id: "tool_1", name: "Pedidos", description: "Busca pedidos", kind: "api", integrationId: "api_1" };
const API = { id: "api_1", name: "Pedidos", description: "Busca un pedido por número", status: "draft", nextStep: "Test it" };
const MCP = {
  mcpId: "mcp_1",
  name: "Docs",
  url: "https://mcp.example.com/mcp",
  verified: true,
  secrets: [],
  discoveredTools: ["search"],
  installedTools: ["search"],
  nextStep: "Connect it",
};
const AGENT_TOOL = { toolId: "tool_1", name: "Pedidos", description: "", kind: "api", state: "active", toolExists: true, attachedAt: "2026-11-01T00:00:00.000Z" };

describe("tools: the workspace's tools", () => {
  it("list returns the tools of `data`", async () => {
    const { fetch, sent } = fakeFetch(ok([TOOL]));
    const tools = await client(fetch).tools.list({ kind: "mcp", mcpId: "mcp_1" });
    expect(tools).toEqual([TOOL]);
    expectTypeOf(tools).toEqualTypeOf<WorkspaceTool[]>();
    expect(calls(sent)).toEqual(["GET /v1/tools"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ kind: "mcp", mcpId: "mcp_1" });
  });

  it("an answer in the old shape, without the envelope, is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(json(200, { count: 1, tools: [TOOL] }));
    await expect(client(fetch).tools.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });

  it("get returns the tool, and a missing one is a NotFoundError", async () => {
    const found = fakeFetch(ok(TOOL));
    await expect(client(found.fetch).tools.get("tool 1")).resolves.toEqual(TOOL);
    expect(calls(found.sent)).toEqual(["GET /v1/tools/tool%201"]);
    const missing = fakeFetch(failWith(404, "Tool not found"));
    await expect(client(missing.fetch).tools.get("tool_9")).rejects.toMatchObject({ code: "NOT_FOUND", message: "Tool not found" });
  });

  it("a read answered with something that is neither the resource nor the envelope is not data", async () => {
    const { fetch } = fakeFetch(json(200, "ok"));
    await expect(client(fetch).tools.get("tool_1")).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });
});

describe("tools.apis: custom APIs", () => {
  it("list returns the summaries of `data`", async () => {
    const { fetch, sent } = fakeFetch(ok([API]));
    const apis = await client(fetch).tools.apis.list();
    expect(apis).toEqual([API]);
    expectTypeOf(apis).toEqualTypeOf<ApiToolSummary[]>();
    expect(calls(sent)).toEqual(["GET /v1/tools/apis"]);
  });

  it("create sends the definition with a retry key and returns data", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), ok(API, 201));
    const api = await client(fetch).tools.apis.create({ name: "Pedidos", description: "Busca un pedido por número", secrets: { "auth.token": "sec_1" } });
    expect(api).toEqual(API);
    expectTypeOf(api).toEqualTypeOf<ApiTool>();
    expect(calls(sent)).toEqual(["POST /v1/tools/apis", "POST /v1/tools/apis"]);
    expect(sent[0]!.body).toEqual({ name: "Pedidos", description: "Busca un pedido por número", secrets: { "auth.token": "sec_1" } });
    expect(sent[1]!.headers["idempotency-key"]).toBe(sent[0]!.headers["idempotency-key"]);
  });

  it("update is one PATCH with only the sections you change; null removes one", async () => {
    const { fetch, sent } = fakeFetch(ok(API));
    await client(fetch).tools.apis.update("api_1", { response: null, description: "Otra descripción" });
    expect(calls(sent)).toEqual(["PATCH /v1/tools/apis/api_1"]);
    expect(sent[0]!.body).toEqual({ response: null, description: "Otra descripción" });
    expect(sent[0]!.headers["if-match"]).toBeUndefined();
  });

  it("get returns the API of `data`", async () => {
    const { fetch } = fakeFetch(ok(API));
    await expect(client(fetch).tools.apis.get("api_1")).resolves.toEqual(API);
  });

  it("bindSecret is repeated as it is, without a key: binding twice is binding once", async () => {
    const { fetch, sent } = fakeFetch(dropped(), ok(API));
    await client(fetch).tools.apis.bindSecret("api_1", { slot: "auth.token", secretId: "sec_1" });
    expect(calls(sent)).toEqual(["POST /v1/tools/apis/api_1/secrets", "POST /v1/tools/apis/api_1/secrets"]);
    expect(sent[0]!.body).toEqual({ slot: "auth.token", secretId: "sec_1" });
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("test calls the real API once: never retried", async () => {
    const result = { success: true, outcome: "ok", httpStatus: 200 };
    const { fetch, sent } = fakeFetch(ok(result));
    await expect(client(fetch).tools.apis.test("api_1", { input: { order: "1001" } })).resolves.toEqual(result);
    expect(sent[0]!.body).toEqual({ input: { order: "1001" } });
    const failing = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), ok(result));
    await expect(client(failing.fetch).tools.apis.test("api_1")).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(failing.sent).toHaveLength(1);
    expect(failing.sent[0]!.body).toEqual({});
  });

  it("enable returns the tool's id; pause, clone and delete hit their routes", async () => {
    const { fetch, sent } = fakeFetch(ok({ toolId: "tool_1" }));
    await expect(client(fetch).tools.apis.enable("api_1")).resolves.toEqual({ toolId: "tool_1" });
    await client(fetch).tools.apis.pause("api_1");
    await client(fetch).tools.apis.clone("api_1");
    await client(fetch).tools.apis.clone("api_1", { name: "Pedidos 2" });
    await client(fetch).tools.apis.delete("api_1");
    expect(calls(sent)).toEqual([
      "POST /v1/tools/apis/api_1/enable",
      "POST /v1/tools/apis/api_1/pause",
      "POST /v1/tools/apis/api_1/clone",
      "POST /v1/tools/apis/api_1/clone",
      "DELETE /v1/tools/apis/api_1",
    ]);
    expect(sent.map((r) => r.body)).toEqual([undefined, undefined, {}, { name: "Pedidos 2" }, undefined]);
  });

  it("a definition the route refuses lists each issue with its path", async () => {
    const { fetch } = fakeFetch(failWith(400, [{ code: "too_small", path: ["description"], message: "Too short" }]));
    const error = (await client(fetch)
      .tools.apis.create({ name: "x", description: "y" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.issues).toEqual([{ path: ["description"], message: "Too short" }]);
  });

  it("an inline credential is refused with the slot it should go to", async () => {
    const { fetch } = fakeFetch(fail(400, "INLINE_CREDENTIAL", "Put the token in a secret and bind it to auth.token"));
    await expect(client(fetch).tools.apis.create({ name: "x", description: "y" })).rejects.toMatchObject({ code: "INLINE_CREDENTIAL", status: 400 });
  });
});

describe("tools.mcp: MCP servers", () => {
  it("list returns the servers of `data`", async () => {
    const { fetch, sent } = fakeFetch(ok([MCP]));
    const servers = await client(fetch).tools.mcp.list();
    expect(servers).toEqual([MCP]);
    expectTypeOf(servers).toEqualTypeOf<McpServerSummary[]>();
    expect(calls(sent)).toEqual(["GET /v1/tools/mcp"]);
  });

  it("create connects and lists the server's tools; it waits for the server", async () => {
    const { fetch, sent } = fakeFetch(ok(MCP, 201));
    const server = await client(fetch).tools.mcp.create({ name: "Docs", url: "https://mcp.example.com/mcp", tools: ["search"] });
    expect(server.installedTools).toEqual(["search"]);
    expectTypeOf(server).toEqualTypeOf<McpServer>();
    expect(sent[0]!.body).toEqual({ name: "Docs", url: "https://mcp.example.com/mcp", tools: ["search"] });
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
  });

  it("get, update, bindSecret, test and delete hit their routes", async () => {
    const { fetch, sent } = fakeFetch(ok(MCP));
    await client(fetch).tools.mcp.update("mcp_1", { description: "Docs" });
    await client(fetch).tools.mcp.bindSecret("mcp_1", { slot: "auth.token", secretId: "sec_1" });
    await client(fetch).tools.mcp.test("mcp_1");
    await client(fetch).tools.mcp.delete("mcp_1");
    expect(calls(sent)).toEqual(["PATCH /v1/tools/mcp/mcp_1", "POST /v1/tools/mcp/mcp_1/secrets", "POST /v1/tools/mcp/mcp_1/test", "DELETE /v1/tools/mcp/mcp_1"]);
    expect(sent.map((r) => r.body)).toEqual([{ description: "Docs" }, { slot: "auth.token", secretId: "sec_1" }, undefined, undefined]);
    const read = fakeFetch(ok(MCP));
    await expect(client(read.fetch).tools.mcp.get("mcp_1")).resolves.toEqual(MCP);
  });

  it("test is repeated without a key: testing twice is harmless", async () => {
    const { fetch, sent } = fakeFetch(fail(502, "TEMPORARILY_UNAVAILABLE"), ok(MCP));
    await client(fetch).tools.mcp.test("mcp_1");
    expect(sent).toHaveLength(2);
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("startOAuth returns where to authorize", async () => {
    const started = { mcpId: "mcp_1", authorized: false, authorizeIn: "https://app.example.test/oauth/mcp_1", nextStep: "Open authorizeIn" };
    const { fetch, sent } = fakeFetch(ok(started));
    await expect(client(fetch).tools.mcp.startOAuth("mcp_1")).resolves.toEqual(started);
    expect(calls(sent)).toEqual(["POST /v1/tools/mcp/mcp_1/oauth/start"]);
  });

  it("a server without OAuth keeps the route's own code", async () => {
    const { fetch } = fakeFetch(fail(409, "NOT_OAUTH", "This server does not use OAuth"));
    const error = await client(fetch)
      .tools.mcp.startOAuth("mcp_1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: "NOT_OAUTH" });
  });

  it("syncTools sends the complete list of tools to keep installed", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...MCP, installedTools: ["search", "fetch"] }));
    const synced = await client(fetch).tools.mcp.syncTools("mcp_1", { tools: ["search", "fetch"] });
    expect(synced.installedTools).toEqual(["search", "fetch"]);
    expect(calls(sent)).toEqual(["POST /v1/tools/mcp/mcp_1/tools/sync"]);
    expect(sent[0]!.body).toEqual({ tools: ["search", "fetch"] });
  });
});

describe("agents.tools: the tools an agent uses", () => {
  it("list and available return the envelope's data", async () => {
    const available = [{ ...TOOL, isConnected: false, connectionState: null }];
    const { fetch, sent } = fakeFetch(ok([AGENT_TOOL]), ok(available));
    const tools = await client(fetch).agents.tools.list("agent_1");
    const options = await client(fetch).agents.tools.available("agent_1", { kind: "api" });
    expect(tools).toEqual([AGENT_TOOL]);
    expect(options).toEqual(available);
    expectTypeOf(tools).toEqualTypeOf<AgentTool[]>();
    expectTypeOf(options).toEqualTypeOf<AvailableAgentTool[]>();
    expect(calls(sent)).toEqual(["GET /v1/agents/agent_1/tools", "GET /v1/agents/agent_1/tools/available"]);
    expect(sent[1]!.url.searchParams.get("kind")).toBe("api");
  });

  it("connect is one PUT without a body; with a state it sends { state }", async () => {
    const { fetch, sent } = fakeFetch(ok(AGENT_TOOL, 201));
    await expect(client(fetch).agents.tools.connect("agent_1", "tool_1")).resolves.toEqual(AGENT_TOOL);
    await client(fetch).agents.tools.connect("agent_1", "tool_1", { state: "paused" });
    expect(calls(sent)).toEqual(["PUT /v1/agents/agent_1/tools/tool_1", "PUT /v1/agents/agent_1/tools/tool_1"]);
    expect(sent.map((r) => r.body)).toEqual([undefined, { state: "paused" }]);
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("connect is repeated as it is after a lost answer: connecting twice is connecting once", async () => {
    const { fetch, sent } = fakeFetch(dropped(), ok(AGENT_TOOL));
    await client(fetch).agents.tools.connect("agent_1", "tool_1");
    expect(sent).toHaveLength(2);
  });

  it("setState is one PATCH with { state }", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...AGENT_TOOL, state: "paused" }));
    await expect(client(fetch).agents.tools.setState("agent_1", "tool_1", "paused")).resolves.toMatchObject({ state: "paused" });
    expect(calls(sent)).toEqual(["PATCH /v1/agents/agent_1/tools/tool_1"]);
    expect(sent[0]!.body).toEqual({ state: "paused" });
  });

  it("disconnect resolves to nothing on 204 and is sent once", async () => {
    const { fetch, sent } = fakeFetch(noContent());
    await expect(client(fetch).agents.tools.disconnect("agent_1", "tool_1")).resolves.toBeUndefined();
    expect(calls(sent)).toEqual(["DELETE /v1/agents/agent_1/tools/tool_1"]);
    const failing = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), noContent());
    await expect(client(failing.fetch).agents.tools.disconnect("agent_1", "tool_1")).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(failing.sent).toHaveLength(1);
  });

  it("a tool the agent does not have is a NotFoundError", async () => {
    const { fetch } = fakeFetch(fail(404, "AGENT_NOT_FOUND", "Tool not found on this agent"));
    await expect(client(fetch).agents.tools.setState("agent_1", "tool_9", "active")).rejects.toBeInstanceOf(NotFoundError);
  });
});
