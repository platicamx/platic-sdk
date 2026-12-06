import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AGENTS_API_CONTRACT_VERSION,
  AGENTS_OPENAPI_SHA256,
  CONVERSATIONS_API_CONTRACT_VERSION,
  CONVERSATIONS_ERROR_STATUS,
  CONVERSATIONS_OPENAPI_SHA256,
  CONVERSATIONS_RETRYABLE_ERRORS,
  MESSAGING_ERROR_STATUS,
  ERROR_STATUS,
  FILE_ERROR_STATUS,
  FILES_API_CONTRACT_VERSION,
  FILES_OPENAPI_SHA256,
  REASONING_EFFORTS,
  SDK_VERSION,
  SUPPORT_API_CONTRACT_VERSION,
  SUPPORT_ERROR_STATUS,
  SUPPORT_OPENAPI_SHA256,
} from "../../src/index.js";
import { agentOperations, conversationOperations, fileOperations, supportOperations, type OperationSpec } from "../../src/generated/operations.js";
import { handOperations, operations, policyOf, type OperationId } from "../../src/core/operations.js";

const root = new URL("../../", import.meta.url);
const load = (file: string) => {
  const text = readFileSync(new URL(file, root), "utf8");
  return { text, spec: JSON.parse(text) };
};
const agents = load("openapi/agents-v1.json");
const files = load("openapi/files-v1.json");
const support = load("openapi/support-v1.json");
const conversations = load("openapi/conversations-v2.json");

/** Every operation of a document, with what the SDK must know of it. */
function fromSpec(spec: any) {
  const resolve = (param: any) => (param.$ref ? spec.components.parameters[param.$ref.split("/").pop()] : param);
  return Object.entries(spec.paths as Record<string, Record<string, any>>).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, op]) => {
      const params = (op.parameters ?? []).map(resolve);
      return {
        id: op.operationId as string,
        line: `${op.operationId} ${method.toUpperCase()} ${path}`,
        method: method.toUpperCase(),
        path,
        // `workspace` is sent by the client on every call, not by the operation.
        query: params.filter((p: any) => p.in === "query" && p.name !== "workspace").map((p: any) => ({ name: p.name, required: Boolean(p.required) })),
        headers: params.filter((p: any) => p.in === "header").map((p: any) => p.name as string),
        bodyRequired: Boolean(op.requestBody?.required),
        hasBody: Boolean(op.requestBody),
        statuses: Object.keys(op.responses)
          .filter((code) => /^2\d\d$/.test(code))
          .map(Number),
      };
    }),
  );
}

describe("the SDK is the public /v1 OpenAPI", () => {
  it("the generated files are exactly what the vendored OpenAPI gives", () => {
    const out = execFileSync(process.execPath, ["scripts/generate.mjs", "--check"], { cwd: root, encoding: "utf8" });
    expect(out).toContain("up to date");
  });

  it("records which documents it was generated from", () => {
    expect(AGENTS_OPENAPI_SHA256).toBe(createHash("sha256").update(agents.text).digest("hex"));
    expect(FILES_OPENAPI_SHA256).toBe(createHash("sha256").update(files.text).digest("hex"));
    expect(AGENTS_API_CONTRACT_VERSION).toBe(agents.spec.info.version);
    expect(FILES_API_CONTRACT_VERSION).toBe(files.spec.info.version);
    expect(SUPPORT_OPENAPI_SHA256).toBe(createHash("sha256").update(support.text).digest("hex"));
    expect(SUPPORT_API_CONTRACT_VERSION).toBe(support.spec.info.version);
    expect(CONVERSATIONS_OPENAPI_SHA256).toBe(createHash("sha256").update(conversations.text).digest("hex"));
    expect(CONVERSATIONS_API_CONTRACT_VERSION).toBe(conversations.spec.info.version);
    const source = readFileSync(new URL("openapi/SOURCE.md", root), "utf8");
    expect(source).toContain(AGENTS_OPENAPI_SHA256);
    expect(source).toContain(FILES_OPENAPI_SHA256);
    expect(source).toContain(SUPPORT_OPENAPI_SHA256);
    expect(source).toContain(CONVERSATIONS_OPENAPI_SHA256);
  });

  for (const [name, source, generated, count] of [
    ["agents and evals", agents.spec, agentOperations, 37],
    ["files", files.spec, fileOperations, 14],
    ["escalations and cases", support.spec, supportOperations, 16],
    ["conversations (V2)", conversations.spec, conversationOperations, 20],
  ] as const) {
    it(`has every operation of ${name} with its method, path, query, body and statuses`, () => {
      const ops = fromSpec(source);
      const sdk = generated as Record<string, OperationSpec>;
      expect(
        Object.entries(sdk)
          .map(([id, op]) => `${id} ${op.method} ${op.path}`)
          .sort(),
      ).toEqual(ops.map((op) => op.line).sort());
      expect(ops).toHaveLength(count);
      for (const op of ops) {
        const actual = sdk[op.id]!;
        expect([op.id, actual.query]).toEqual([op.id, op.query]);
        expect([op.id, actual.bodyRequired, actual.body !== null]).toEqual([op.id, op.bodyRequired, op.hasBody]);
        expect([op.id, actual.statuses]).toEqual([op.id, op.statuses]);
        expect([op.id, op.headers]).toEqual([op.id, [...(actual.headers ?? [])]]);
      }
    });
  }

  it("the public documents carry no ETag, If-Match, Idempotency-Key or revision", () => {
    for (const text of [agents.text, files.text, support.text]) expect(text).not.toMatch(/"(ETag|If-Match|Idempotency-Key)"/i);
    for (const text of [agents.text, files.text]) expect(text).not.toMatch(/"(etag|revision|currentEtag|expectedVersion)"\s*:/);
    // Escalations and cases: only what is sent to webhooks keeps `revision`; no answer refers to those schemas.
    const webhookOnly = ["CaseWebhookPayload", "CaseRecord", "CaseEventRecord"];
    const answers = Object.fromEntries(Object.entries(support.spec.components.schemas).filter(([name]) => !webhookOnly.includes(name)));
    expect(JSON.stringify({ paths: support.spec.paths, answers })).not.toMatch(/"(etag|revision|currentEtag|expectedVersion)"\s*:/);
    expect(JSON.stringify(support.spec.paths)).not.toMatch(/CaseWebhookPayload|CaseRecord|CaseEventRecord/);
  });

  it("the V2 conversations document takes Idempotency-Key and If-Resource-Version on its actions only", () => {
    const ops = fromSpec(conversations.spec);
    for (const op of ops) {
      if (op.method === "GET" || op.id === "searchConversationsV2") expect([op.id, op.headers]).toEqual([op.id, []]);
      else expect([op.id, op.headers[0]]).toEqual([op.id, "Idempotency-Key"]);
    }
    expect(
      ops
        .filter((op) => op.headers.includes("If-Resource-Version"))
        .map((op) => op.id)
        .sort(),
    ).toEqual(["setConversationAssigneesV2", "setConversationTagsV2", "updateConversationV2"]);
    expect(conversations.text).not.toMatch(/"(ETag|If-Match)"/i);
  });

  it("knows the HTTP status and retryability of every error code the V2 conversations document names", () => {
    const named = new Map<string, number>();
    for (const methods of Object.values(conversations.spec.paths as Record<string, Record<string, any>>)) {
      for (const op of Object.values(methods)) {
        for (const [status, response] of Object.entries(op.responses as Record<string, { description: string }>)) {
          if (!/^[45]\d\d$/.test(status)) continue;
          for (const [, code] of response.description.matchAll(/`([A-Z][A-Z0-9_]{3,})`/g)) named.set(code!, Number(status));
        }
      }
    }
    // The codes every route has, and the ones of another table.
    const shared: Record<string, number> = { INVALID_REQUEST: 400, FORBIDDEN: 403, CONVERSATION_NOT_FOUND: MESSAGING_ERROR_STATUS.CONVERSATION_NOT_FOUND };
    expect(named.size).toBeGreaterThan(25);
    for (const [code, status] of named) {
      const known = (CONVERSATIONS_ERROR_STATUS as Record<string, number>)[code] ?? shared[code];
      expect([code, known]).toEqual([code, status]);
    }
    // Every code of the table is one the document names, with the same status.
    for (const code of Object.keys(CONVERSATIONS_ERROR_STATUS)) expect([code, named.has(code)]).toEqual([code, true]);
    const retryable = conversations.spec.components.schemas.Error.properties.details.properties.retryable.description as string;
    expect([...CONVERSATIONS_RETRYABLE_ERRORS].sort()).toEqual([...retryable.matchAll(/`([A-Z_]+)`/g)].map((m) => m[1]).sort());
    for (const code of CONVERSATIONS_RETRYABLE_ERRORS) expect([code, CONVERSATIONS_ERROR_STATUS[code]]).toEqual([code, 503]);
  });

  it("knows the HTTP status of every error code of both documents", () => {
    const codes = (spec: any) => [...spec.components.schemas.ErrorResponse.properties.details.properties.code.enum].sort();
    expect(Object.keys(ERROR_STATUS).sort()).toEqual(codes(agents.spec));
    expect(Object.keys(FILE_ERROR_STATUS).sort()).toEqual(codes(files.spec));
    const supportCodes = support.spec.components.schemas.ErrorResponse.properties.details.anyOf.find((part: any) => part.type === "object").properties.code.enum;
    expect(Object.keys(SUPPORT_ERROR_STATUS).sort()).toEqual([...supportCodes, "INVALID_ESCALATION", "SUPPORT_SERVICE_UNAVAILABLE"].sort());
  });

  it("REASONING_EFFORTS are the efforts the agents document lists for model, in its order", () => {
    const schemas = agents.spec.components.schemas;
    for (const schema of [schemas.AgentConfig, schemas.CreateAgentRequest, schemas.UpdateDraftRequest, schemas.ValidateDraftRequest]) {
      const listed = /\(((?:[a-z]+, )+)([a-z]+) or ([a-z]+), among the ones that model accepts\)/.exec(schema.properties.model.description);
      expect(listed, "model lists the efforts").not.toBeNull();
      expect([...listed![1]!.split(", ").filter(Boolean), listed![2], listed![3]]).toEqual([...REASONING_EFFORTS]);
    }
    const details = agents.spec.components.schemas.ErrorResponse.properties.details.properties;
    expect([details.model.type, details.effort.type, details.supportedEfforts.items.type]).toEqual(["string", "string", "string"]);
  });

  it("keeps SDK_VERSION equal to package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
    expect(SDK_VERSION).toBe(pkg.version);
  });
});

describe("the routes without OpenAPI are written by hand", () => {
  it("are exactly the deletion of an agent, agent templates, its tools, /v1/tools, /v1/tools/databases, /v1/tools/functions, /v1/secrets, /v1/ai-providers, /v1/webhooks, /v1/chat, /v1/channels, /v1/webchats and the routes of openapi/routes-v1.json", () => {
    const lines = Object.entries(handOperations).map(([id, op]) => `${id} ${op.method} ${op.path}`);
    expect(lines).toEqual([
      "deleteAgent DELETE /v1/agents/{agentId}",
      "listAgentTemplates GET /v1/agent-templates",
      "installAgentTemplate POST /v1/agent-templates/{slug}/install",
      "getAgentTemplateSetup GET /v1/agents/{agentId}/template-setup",
      "updateAgentTemplateSetup POST /v1/agents/{agentId}/template-setup",
      "listAgentTools GET /v1/agents/{agentId}/tools",
      "listAvailableAgentTools GET /v1/agents/{agentId}/tools/available",
      "connectAgentTool PUT /v1/agents/{agentId}/tools/{toolId}",
      "setAgentToolState PATCH /v1/agents/{agentId}/tools/{toolId}",
      "disconnectAgentTool DELETE /v1/agents/{agentId}/tools/{toolId}",
      "listTools GET /v1/tools",
      "getTool GET /v1/tools/{toolId}",
      "listApiTools GET /v1/tools/apis",
      "createApiTool POST /v1/tools/apis",
      "getApiTool GET /v1/tools/apis/{apiId}",
      "updateApiTool PATCH /v1/tools/apis/{apiId}",
      "bindApiToolSecret POST /v1/tools/apis/{apiId}/secrets",
      "testApiTool POST /v1/tools/apis/{apiId}/test",
      "enableApiTool POST /v1/tools/apis/{apiId}/enable",
      "pauseApiTool POST /v1/tools/apis/{apiId}/pause",
      "cloneApiTool POST /v1/tools/apis/{apiId}/clone",
      "deleteApiTool DELETE /v1/tools/apis/{apiId}",
      "listMcpServers GET /v1/tools/mcp",
      "createMcpServer POST /v1/tools/mcp",
      "getMcpServer GET /v1/tools/mcp/{mcpId}",
      "updateMcpServer PATCH /v1/tools/mcp/{mcpId}",
      "bindMcpServerSecret POST /v1/tools/mcp/{mcpId}/secrets",
      "testMcpServer POST /v1/tools/mcp/{mcpId}/test",
      "startMcpServerOAuth POST /v1/tools/mcp/{mcpId}/oauth/start",
      "syncMcpServerTools POST /v1/tools/mcp/{mcpId}/tools/sync",
      "deleteMcpServer DELETE /v1/tools/mcp/{mcpId}",
      "listDatabases GET /v1/tools/databases",
      "createDatabase POST /v1/tools/databases",
      "getDatabase GET /v1/tools/databases/{databaseId}",
      "updateDatabase PATCH /v1/tools/databases/{databaseId}",
      "deleteDatabase DELETE /v1/tools/databases/{databaseId}",
      "enableDatabase POST /v1/tools/databases/{databaseId}/enable",
      "pauseDatabase POST /v1/tools/databases/{databaseId}/pause",
      "testDatabase POST /v1/tools/databases/{databaseId}/test",
      "getDatabaseSchema GET /v1/tools/databases/{databaseId}/schema",
      "queryDatabase POST /v1/tools/databases/{databaseId}/query",
      "listFunctions GET /v1/tools/functions",
      "createFunction POST /v1/tools/functions",
      "getFunctionsRuntime GET /v1/tools/functions/runtime",
      "getFunctionsUsage GET /v1/tools/functions/usage",
      "listWorkspaceFunctionRuns GET /v1/tools/functions/runs",
      "getFunction GET /v1/tools/functions/{functionId}",
      "updateFunction PATCH /v1/tools/functions/{functionId}",
      "deleteFunction DELETE /v1/tools/functions/{functionId}",
      "verifyFunction POST /v1/tools/functions/{functionId}/verify",
      "testFunction POST /v1/tools/functions/{functionId}/test",
      "publishFunction POST /v1/tools/functions/{functionId}/publish",
      "rollbackFunction POST /v1/tools/functions/{functionId}/rollback",
      "enableFunction POST /v1/tools/functions/{functionId}/enable",
      "pauseFunction POST /v1/tools/functions/{functionId}/pause",
      "listFunctionVersions GET /v1/tools/functions/{functionId}/versions",
      "getFunctionVersion GET /v1/tools/functions/{functionId}/versions/{version}",
      "runFunction POST /v1/tools/functions/{functionId}/run",
      "listFunctionRuns GET /v1/tools/functions/{functionId}/runs",
      "bindFunctionSecret POST /v1/tools/functions/{functionId}/secrets",
      "unbindFunctionSecret DELETE /v1/tools/functions/{functionId}/secrets/{slot}",
      "listSecrets GET /v1/secrets",
      "createSecret POST /v1/secrets",
      "getSecret GET /v1/secrets/{secretId}",
      "updateSecret PATCH /v1/secrets/{secretId}",
      "rotateSecret POST /v1/secrets/{secretId}/rotate",
      "revokeSecret POST /v1/secrets/{secretId}/revoke",
      "deleteSecret DELETE /v1/secrets/{secretId}",
      "listAiProviders GET /v1/ai-providers",
      "connectAiProvider PUT /v1/ai-providers/{provider}",
      "verifyAiProvider POST /v1/ai-providers/{provider}/verify",
      "updateAiProvider PATCH /v1/ai-providers/{provider}",
      "disconnectAiProvider DELETE /v1/ai-providers/{provider}",
      "listWebhookEvents GET /v1/webhooks/events",
      "listWebhooks GET /v1/webhooks",
      "getWebhook GET /v1/webhooks/{webhookId}",
      "createWebhook POST /v1/webhooks",
      "updateWebhook PATCH /v1/webhooks/{webhookId}",
      "bindWebhookSecret POST /v1/webhooks/{webhookId}/secrets",
      "testWebhook POST /v1/webhooks/{webhookId}/test",
      "deleteWebhook DELETE /v1/webhooks/{webhookId}",
      "sendChat POST /v1/chat",
      "listChats GET /v1/chat",
      "getChat GET /v1/chat/{chatId}",
      // The operationIds of the API's channels-v1.json (openapi/SOURCE.md).
      "listChannels GET /v1/channels",
      "connectChannel POST /v1/channels/connections",
      "listChannelConnections GET /v1/channels/connections",
      "getChannelConnection GET /v1/channels/connections/{connectionId}",
      "renewChannelConnectionLink POST /v1/channels/connections/{connectionId}/link",
      "selectChannelAssets POST /v1/channels/connections/{connectionId}/select",
      "cancelChannelConnection DELETE /v1/channels/connections/{connectionId}",
      "getChannel GET /v1/channels/{channelId}",
      "updateChannel PATCH /v1/channels/{channelId}",
      "disconnectChannel POST /v1/channels/{channelId}/disconnect",
      "deleteChannel DELETE /v1/channels/{channelId}",
      // The operationIds of the API's webchats-v1.json, in its order.
      "listWebchats GET /v1/webchats",
      "createWebchat POST /v1/webchats",
      "getWebchat GET /v1/webchats/{webchatId}",
      "updateWebchat PATCH /v1/webchats/{webchatId}",
      "deleteWebchat DELETE /v1/webchats/{webchatId}",
      "publishWebchat POST /v1/webchats/{webchatId}/publish",
      // Routes listed only in openapi/routes-v1.json, without request or answer schemas: their contracts are the
      // hand-written src/core/*-contract.ts, and test/contract/api-routes.test.ts keeps them in step with the file.
      "listClients GET /v1/clients",
      "createClient POST /v1/clients",
      "getClient GET /v1/clients/{identifier}",
      "updateClient PATCH /v1/clients/{identifier}",
      "moderateClient PATCH /v1/clients/{identifier}/moderation",
      "deleteClient DELETE /v1/clients/{identifier}",
      "listClientConversations GET /v1/clients/{clientId}/conversations",
      "searchClients POST /v1/clients/search",
      "tagClients POST /v1/clients/tags",
      "listClientNotes GET /v1/clients/{identifier}/notes",
      "addClientNote POST /v1/clients/{identifier}/notes",
      "sendMessage POST /v1/messages",
      "sendTemplateMessage POST /v1/messages/template",
      "sendEmail POST /v1/messages/email",
      "listScheduledMessages GET /v1/messages/scheduled",
      "getScheduledMessage GET /v1/messages/scheduled/{messageId}",
      "rescheduleMessage PATCH /v1/messages/scheduled/{messageId}",
      "cancelScheduledMessage DELETE /v1/messages/scheduled/{messageId}",
      "listCampaigns GET /v1/campaigns",
      "createCampaign POST /v1/campaigns",
      "getCampaign GET /v1/campaigns/{campaignId}",
      "updateCampaign PATCH /v1/campaigns/{campaignId}",
      "deleteCampaign DELETE /v1/campaigns/{campaignId}",
      "getCampaignAudience GET /v1/campaigns/{campaignId}/audience",
      "addCampaignAudience POST /v1/campaigns/{campaignId}/audience",
      "clearCampaignAudience DELETE /v1/campaigns/{campaignId}/audience",
      "removeCampaignAudienceMember DELETE /v1/campaigns/{campaignId}/audience/{phoneNumber}",
      "removeCampaignAudience POST /v1/campaigns/{campaignId}/audience/remove",
      "previewCampaignSend POST /v1/campaigns/{campaignId}/send/preview",
      "sendCampaign POST /v1/campaigns/{campaignId}/send",
      "listCampaignGoals GET /v1/campaigns/{campaignId}/goals",
      "createCampaignGoal POST /v1/campaigns/{campaignId}/goals",
      "updateCampaignGoal PATCH /v1/campaigns/{campaignId}/goals/{goalId}",
      "getCampaignReport GET /v1/campaigns/{campaignId}/report",
      "getCampaignFunnel GET /v1/campaigns/{campaignId}/funnel",
      "exportCampaignRun POST /v1/campaigns/{campaignId}/runs/{runId}/export",
      "listWhatsAppTemplates GET /v1/whatsapp/templates",
      "getWhatsAppTemplate GET /v1/whatsapp/templates/{name}",
      "getWhatsAppTemplateAnalytics GET /v1/whatsapp/templates/{name}/analytics",
      "createWhatsAppTemplate POST /v1/whatsapp/templates",
      "updateWhatsAppTemplate PATCH /v1/whatsapp/templates/{name}",
      "deleteWhatsAppTemplate DELETE /v1/whatsapp/templates/{name}",
      "listTags GET /v1/tags",
      "createTag POST /v1/tags",
      "updateTag PATCH /v1/tags/{tagId}",
      "deleteTag DELETE /v1/tags/{tagId}",
      "listCustomFields GET /v1/custom-fields",
      "createCustomField POST /v1/custom-fields",
      "updateCustomField PATCH /v1/custom-fields/{fieldId}",
      "deleteCustomField DELETE /v1/custom-fields/{fieldId}",
      "listPosts GET /v1/posts",
      "getPost GET /v1/posts/{postId}",
      "updatePost PATCH /v1/posts/{postId}",
      "publishComment POST /v1/posts/{postId}/comments",
      "moderateComment POST /v1/posts/{postId}/comments/{commentId}/moderation",
      "listCommentThreads GET /v1/posts/{postId}/threads",
      "getCommentThread GET /v1/posts/{postId}/threads/{threadId}",
      "updateCommentThread PATCH /v1/posts/{postId}/threads/{threadId}",
      "replyToThread POST /v1/posts/{postId}/threads/{threadId}/replies",
      "sendPrivateReply POST /v1/posts/{postId}/threads/{threadId}/private-replies",
      "sendThreadToAgent POST /v1/posts/{postId}/threads/{threadId}/send-to-agent",
      "searchConversations POST /v1/search/conversations",
      "getUsageSummary GET /v1/usage/summary",
      "getUsagePeriod GET /v1/usage/period",
      "getUsageMessages GET /v1/usage/messages",
      "getUsageConversations GET /v1/usage/conversations",
      "getUsageActors GET /v1/usage/actors",
      "queryUsage GET /v1/usage/query",
      "getUsageCredentials GET /v1/usage/credentials",
      "listWorkspaces GET /v1/workspaces",
      "searchDocs GET /v1/docs/search",
      "getDoc GET /v1/docs/{id}",
    ]);
  });

  it("channels take a body where the API reads one, and starting a connection answers 201", () => {
    const bodies = Object.fromEntries(
      Object.entries(handOperations)
        .filter(([id]) => /Channel/.test(id))
        .map(([id, op]) => [id, [op.body, op.bodyRequired, op.statuses]]),
    );
    expect(bodies).toEqual({
      listChannels: [null, false, [200]],
      connectChannel: ["ConnectChannelRequest", true, [201]],
      listChannelConnections: [null, false, [200]],
      getChannelConnection: [null, false, [200]],
      renewChannelConnectionLink: ["RenewLinkRequest", false, [200]],
      selectChannelAssets: ["SelectChannelAssetsRequest", true, [200]],
      cancelChannelConnection: [null, false, [200]],
      getChannel: [null, false, [200]],
      updateChannel: ["UpdateChannelRequest", true, [200]],
      disconnectChannel: [null, false, [200]],
      deleteChannel: [null, false, [200]],
    });
  });

  it("web chats take a body only to create and change one, and creating answers 201", () => {
    const bodies = Object.fromEntries(
      Object.entries(handOperations)
        .filter(([id]) => /Webchat/.test(id))
        .map(([id, op]) => [id, [op.body, op.bodyRequired, op.statuses]]),
    );
    expect(bodies).toEqual({
      listWebchats: [null, false, [200]],
      createWebchat: ["CreateWebChatRequest", true, [201]],
      getWebchat: [null, false, [200]],
      updateWebchat: ["UpdateWebChatRequest", true, [200]],
      deleteWebchat: [null, false, [200]],
      publishWebchat: [null, false, [200]],
    });
  });

  it("none of them is also in a document, and together they are every operation", () => {
    const documented = new Set(
      [...fromSpec(agents.spec), ...fromSpec(files.spec), ...fromSpec(support.spec), ...fromSpec(conversations.spec)].map((op) => `${op.method} ${op.path}`),
    );
    for (const op of Object.values(handOperations)) expect(documented.has(`${op.method} ${op.path}`)).toBe(false);
    expect(Object.keys(operations)).toHaveLength(37 + 14 + 16 + 20 + 153 + 20);
  });
});

describe("how each operation is retried", () => {
  const policy = (id: OperationId) => policyOf(id).retry;
  const ids = Object.keys(operations) as OperationId[];

  it("every read is repeated as it is, without a key", () => {
    for (const id of ids) if (operations[id].method === "GET") expect([id, policy(id)]).toEqual([id, "idempotent"]);
  });

  it("a change that could happen twice carries one key for all its attempts", () => {
    // A copy, a file and a launch can answer 503 with the work half done: only the same key finishes it instead of
    // making a second one.
    for (const id of ["copyAgent", "createFile", "createUpload", "patchFile", "startEvalRun", "createAgent", "publish", "updateDraft"] as const) {
      expect([id, policy(id)]).toEqual([id, "key"]);
    }
  });

  it("what costs on every attempt or cannot be undone is sent once", () => {
    expect(ids.filter((id) => policy(id) === "once").sort()).toEqual(
      [
        "deleteAgent",
        // Each install creates another agent.
        "installAgentTemplate",
        "deleteSecret",
        // Each test of an AI provider's key spends tokens of the workspace's account and one of its 10 tests per hour.
        "connectAiProvider",
        "verifyAiProvider",
        "disconnectAgentTool",
        "estimateEvalRun",
        "revokeSecret",
        "rotateSecret",
        "sendChat",
        "suggestMetadata",
        "testApiTool",
        "connectChannel",
        "selectChannelAssets",
        "createWebchat",
        // What reaches a contact, Meta or a person, and what makes a second one when repeated.
        "sendMessage",
        "sendTemplateMessage",
        "sendEmail",
        "createCampaign",
        "deleteCampaign",
        "sendCampaign",
        "createWhatsAppTemplate",
        "updateWhatsAppTemplate",
        "deleteWhatsAppTemplate",
        "createTag",
        // A repeated delete answers 404 TAG_NOT_FOUND although the first one worked.
        "deleteTag",
        "createCustomField",
        "deleteCustomField",
        "publishComment",
        "moderateComment",
        "replyToThread",
        "sendPrivateReply",
        "sendThreadToAgent",
        // A second note, and an escalation change the API saves over the current version.
        "addCaseNote",
        "addClientNote",
        "updateEscalation",
        // A repeated create answers NAME_TAKEN although the first one worked, a password sent again may be stored as
        // another secret, and a repeated delete answers 404.
        "createDatabase",
        "updateDatabase",
        "deleteDatabase",
        // A repeated create answers NAME_TAKEN, a repeated delete 404, publishing makes another version, and testing
        // and running execute the code again: its HTTP calls go out again and count toward the quota.
        "createFunction",
        "deleteFunction",
        "publishFunction",
        "testFunction",
        "runFunction",
      ].sort(),
    );
  });

  it("every V2 conversation action carries a key, the same on every attempt: the API reads it on each one", () => {
    const actions = (Object.keys(conversationOperations) as OperationId[]).filter((id) => (operations[id] as OperationSpec).headers?.includes("Idempotency-Key"));
    expect(actions).toHaveLength(14);
    for (const id of actions) expect([id, policyOf(id)]).toEqual([id, { retry: "key" }]);
    // The reads, the search and the counts take no key.
    for (const id of Object.keys(conversationOperations) as OperationId[]) if (!actions.includes(id)) expect([id, policy(id)]).toEqual([id, "idempotent"]);
  });

  it("no change of the routes of routes-v1.json carries a key: none of them reads one", () => {
    // The posts routes go further and answer 400 to an Idempotency-Key that is not a UUID, such as the SDK's.
    const handFromRoutes = Object.keys(handOperations).slice(Object.keys(handOperations).indexOf("listClients")) as OperationId[];
    expect(handFromRoutes).toHaveLength(72);
    for (const id of handFromRoutes) expect([id, policy(id)]).not.toEqual([id, "key"]);
    expect(handFromRoutes.filter((id) => operations[id].method !== "GET" && policy(id) === "idempotent").sort()).toEqual(
      [
        // The same contact (by phone number), status or tag set again, an audience that already has the contact.
        "createClient",
        "updateClient",
        "moderateClient",
        "deleteClient",
        "rescheduleMessage",
        "cancelScheduledMessage",
        "updateCampaign",
        "addCampaignAudience",
        "clearCampaignAudience",
        "removeCampaignAudienceMember",
        // The same contacts out of the audience again.
        "removeCampaignAudience",
        // A preview sends nothing: a repeat answers another `confirmation`, and each one authorizes one send.
        "previewCampaignSend",
        // A goal with the same name is answered again (`alreadyExisted: true`).
        "createCampaignGoal",
        "updateCampaignGoal",
        // Another file with the same rows, behind a new URL.
        "exportCampaignRun",
        // Tagged contacts again: they count as `unchangedCount`.
        "tagClients",
        "updateTag",
        "updateCustomField",
        "updatePost",
        "updateCommentThread",
        // A search only reads; it is a POST for its body.
        "searchConversations",
        "searchClients",
      ].sort(),
    );
  });

  it("no custom function change carries a key: the API takes none on /v1/tools/functions", () => {
    const functionOps = ids.filter((id) => operations[id].path.startsWith("/v1/tools/functions"));
    expect(functionOps).toHaveLength(20);
    expect(Object.fromEntries(functionOps.filter((id) => operations[id].method !== "GET").map((id) => [id, policy(id)]))).toEqual({
      createFunction: "once",
      // The same fields, the same verification, the same live version, the same status or secret set again.
      updateFunction: "idempotent",
      deleteFunction: "once",
      verifyFunction: "idempotent",
      testFunction: "once",
      publishFunction: "once",
      rollbackFunction: "idempotent",
      enableFunction: "idempotent",
      pauseFunction: "idempotent",
      runFunction: "once",
      bindFunctionSecret: "idempotent",
      unbindFunctionSecret: "idempotent",
    });
  });

  it("no channel change carries a key: the API takes none on /v1/channels", () => {
    const channelOps = ids.filter((id) => operations[id].path.startsWith("/v1/channels"));
    expect(channelOps).toHaveLength(11);
    expect(Object.fromEntries(channelOps.map((id) => [id, policy(id)]))).toEqual({
      listChannels: "idempotent",
      connectChannel: "once",
      listChannelConnections: "idempotent",
      getChannelConnection: "idempotent",
      // A repeat replaces the link again: the connection keeps one link that works, the one it answers.
      renewChannelConnectionLink: "idempotent",
      selectChannelAssets: "once",
      cancelChannelConnection: "idempotent",
      getChannel: "idempotent",
      updateChannel: "idempotent",
      disconnectChannel: "idempotent",
      // Deleting a deleted channel answers `{ id, deleted: true }` again.
      deleteChannel: "idempotent",
    });
  });

  it("no web chat change carries a key either: only creating one is sent once", () => {
    const webchatOps = ids.filter((id) => operations[id].path.startsWith("/v1/webchats"));
    expect(webchatOps).toHaveLength(6);
    expect(Object.fromEntries(webchatOps.map((id) => [id, policy(id)]))).toEqual({
      listWebchats: "idempotent",
      // A 503, a timeout or a lost answer cannot tell whether it was created: list before creating again.
      createWebchat: "once",
      getWebchat: "idempotent",
      // A repeated change finds nothing to change; publishing again publishes the same (and finishes turning one on);
      // deleting a deleted web chat answers `{ id, deleted: true }` again.
      updateWebchat: "idempotent",
      deleteWebchat: "idempotent",
      publishWebchat: "idempotent",
    });
  });

  it("no agent template change carries a key: installing is sent once, an action on its setup is repeated as it is", () => {
    const templateOps = ids.filter((id) => operations[id].path.startsWith("/v1/agent-templates") || operations[id].path.endsWith("/template-setup"));
    expect(Object.fromEntries(templateOps.map((id) => [id, policy(id)]))).toEqual({
      listAgentTemplates: "idempotent",
      installAgentTemplate: "once",
      getAgentTemplateSetup: "idempotent",
      // Skipping a skipped item, or completing or dismissing a closed list, answers the list as it is.
      updateAgentTemplateSetup: "idempotent",
    });
  });

  it("no AI provider change carries a key: the API takes none on /v1/ai-providers", () => {
    const providerOps = ids.filter((id) => operations[id].path.startsWith("/v1/ai-providers"));
    expect(Object.fromEntries(providerOps.map((id) => [id, policy(id)]))).toEqual({
      listAiProviders: "idempotent",
      connectAiProvider: "once",
      verifyAiProvider: "once",
      // The same fallback set again; disconnecting a provider without a key changes nothing.
      updateAiProvider: "idempotent",
      disconnectAiProvider: "idempotent",
    });
  });

  it("no database connection change carries a key: the API takes none on /v1/tools/databases", () => {
    const databaseOps = ids.filter((id) => operations[id].path.startsWith("/v1/tools/databases"));
    expect(Object.fromEntries(databaseOps.map((id) => [id, policy(id)]))).toEqual({
      listDatabases: "idempotent",
      createDatabase: "once",
      getDatabase: "idempotent",
      updateDatabase: "once",
      deleteDatabase: "once",
      // Enabling an enabled connection or pausing a paused one changes nothing; a test saves its newest result; a query
      // only reads.
      enableDatabase: "idempotent",
      pauseDatabase: "idempotent",
      testDatabase: "idempotent",
      getDatabaseSchema: "idempotent",
      queryDatabase: "idempotent",
    });
  });

  it("calls that reach outside get more time than an attempt, and a chat turn longer than the API waits for the agent", () => {
    expect(ids.filter((id) => policyOf(id).minTimeoutMs !== undefined).sort()).toEqual(
      [
        "connectAiProvider",
        "verifyAiProvider",
        "installAgentTemplate",
        "createMcpServer",
        "createWebhook",
        "sendChat",
        "testApiTool",
        "testMcpServer",
        "testWebhook",
        "updateWebhook",
        "selectChannelAssets",
        "disconnectChannel",
        "deleteChannel",
        "createWebchat",
        "updateWebchat",
        "publishWebchat",
        "deleteWebchat",
        "previewCampaignSend",
        "sendCampaign",
        "addCampaignAudience",
        "removeCampaignAudience",
        "listCampaignGoals",
        "createCampaignGoal",
        "updateCampaignGoal",
        "getCampaignReport",
        "getCampaignFunnel",
        "exportCampaignRun",
        "searchClients",
        "searchConversations",
        "searchConversationsV2",
        "publishComment",
        "moderateComment",
        "replyToThread",
        "sendPrivateReply",
        "sendThreadToAgent",
        "testDatabase",
        "getDatabaseSchema",
        "queryDatabase",
        "testFunction",
        "runFunction",
        "publishFunction",
        "rollbackFunction",
      ].sort(),
    );
    // The API gives the function runtime 90 s to test or run a function and 150 s to deploy a version.
    for (const id of ["testFunction", "runFunction"] as const) expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 80_000]);
    for (const id of ["publishFunction", "rollbackFunction"] as const) expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 160_000]);
    expect(policyOf("testApiTool").minTimeoutMs).toBe(120_000);
    // The API gives Platic 120 s to plan a campaign send (preview and send) and to resolve an audience change by source.
    for (const id of ["previewCampaignSend", "sendCampaign", "addCampaignAudience", "removeCampaignAudience"] as const) {
      expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 130_000]);
    }
    // The API gives Platic 60 s for a campaign's goals, report and funnel, and for the contact search.
    for (const id of ["listCampaignGoals", "createCampaignGoal", "updateCampaignGoal", "getCampaignReport", "getCampaignFunnel", "searchClients"] as const) {
      expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 70_000]);
    }
    // The API gives Platic 300 s to write a run's CSV.
    expect(policyOf("exportCampaignRun").minTimeoutMs).toBe(310_000);
    // Installing a template waits on Platic, the agents service and Platic again, up to 60 s each.
    expect(policyOf("installAgentTemplate").minTimeoutMs).toBe(120_000);
    // The API gives the backend's search 120 s.
    expect(policyOf("searchConversations").minTimeoutMs).toBe(130_000);
    // The V2 conversation search gets the same time, and is retried without a key: it only reads.
    expect(policyOf("searchConversationsV2")).toEqual({ retry: "idempotent", minTimeoutMs: 130_000 });
    // The API gives Platic 200 s to test an AI provider's key, one short generation per model.
    for (const id of ["connectAiProvider", "verifyAiProvider"] as const) expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 210_000]);
    // The API waits up to 60 s for the backend (and Meta) on a comment action.
    for (const id of ["publishComment", "moderateComment", "replyToThread", "sendPrivateReply", "sendThreadToAgent"] as const) {
      expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 70_000]);
    }
    // The API abandons the agent's turn at 500 s (504), and its function stops at 540 s.
    expect(policyOf("sendChat").minTimeoutMs).toBe(550_000);
    // The API gives the backend 120 s to install, disconnect or delete a channel.
    for (const id of ["selectChannelAssets", "disconnectChannel", "deleteChannel"] as const) expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 130_000]);
    // The API gives the backend 60 s for a web chat change (up to three calls to the web chat service).
    for (const id of ["createWebchat", "updateWebchat", "publishWebchat", "deleteWebchat"] as const) expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 70_000]);
    // The API gives Platic 60 s to reach the database (a test, its schema or a page of a query).
    for (const id of ["testDatabase", "getDatabaseSchema", "queryDatabase"] as const) expect([id, policyOf(id).minTimeoutMs]).toEqual([id, 70_000]);
  });
});
