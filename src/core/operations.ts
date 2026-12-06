import {
  agentOperations,
  conversationOperations,
  fileOperations,
  supportOperations,
  type AgentOperationTypes,
  type ConversationOperationTypes,
  type FileOperationTypes,
  type OperationSpec,
  type SupportOperationTypes,
} from "../generated/operations.js";
import type { AgentEscalationLinkChange, AgentEscalationLinks } from "./support-contract.js";
import type {
  ApiTool,
  ApiToolDeletion,
  ApiToolSummary,
  ApiToolTestParams,
  ApiToolTestResult,
  AgentTool,
  AgentToolState,
  AvailableAgentTool,
  BindSecretParams,
  CloneApiToolParams,
  ConnectAgentToolParams,
  CreateApiToolRequest,
  CreateMcpServerRequest,
  EnabledApiTool,
  McpServer,
  McpServerDeletion,
  McpServerOAuthStart,
  McpServerSummary,
  SyncMcpServerToolsParams,
  UpdateApiToolRequest,
  UpdateMcpServerRequest,
  WorkspaceTool,
} from "./tools-contract.js";
import type {
  CreateSecretRequest,
  CreateWebhookRequest,
  CreatedSecret,
  Secret,
  SecretDeletion,
  SecretDetail,
  UpdateSecretRequest,
  UpdateWebhookRequest,
  Webhook,
  WebhookDeletion,
  WebhookEventCatalog,
} from "./secrets-contract.js";
import type { AiProvider, ConnectAiProviderParams, UpdateAiProviderParams } from "./ai-providers-contract.js";
import type {
  CreateDatabaseParams,
  Database,
  DatabaseDeletion,
  DatabaseQueryPage,
  DatabaseQueryParams,
  DatabaseSchema,
  DatabaseTestResult,
  UpdateDatabaseParams,
} from "./databases-contract.js";
import type {
  BindFunctionSecretParams,
  CreateFunctionParams,
  CustomFunction,
  FunctionDeletion,
  FunctionPublication,
  FunctionRun,
  FunctionRunResult,
  FunctionSecretBinding,
  FunctionRuntime,
  FunctionUsage,
  FunctionVerifyResult,
  FunctionVersion,
  PublishFunctionParams,
  RunFunctionParams,
  TestFunctionParams,
  UpdateFunctionParams,
  VerifyFunctionParams,
} from "./functions-contract.js";
import type { AgentTemplate, AgentTemplateSetup, InstalledAgentTemplate, UpdateTemplateSetupParams } from "./agent-templates-contract.js";
import type { Chat, ChatSummary, ChatTurn, SendChatRequest } from "./chat-contract.js";
import type { Channel, ChannelConnection, ChannelDeletion, ConnectChannelParams, DisconnectedChannel, RenewChannelLinkParams, UpdateChannelParams } from "./channels-contract.js";
import type { CreateWebChatParams, UpdateWebChatParams, WebChat, WebChatDeletion } from "./webchats-contract.js";
import type {
  BlockClientParams,
  Client,
  ClientConversationsAnswer,
  ClientDetail,
  ClientModerationResult,
  ClientNoteCreation,
  ClientNotesList,
  ClientSearchResult,
  ClientUpdate,
  ClientUpsert,
  CreateClientParams,
  SearchClientsParams,
  TagClientsParams,
  TagClientsResult,
  UpdateClientParams,
} from "./clients-contract.js";
import type {
  RescheduleMessageParams,
  ScheduledMessage,
  SendEmailParams,
  SendMessageParams,
  SendTemplateMessageParams,
  SendTemplateToConversationParams,
  SentEmail,
  SentMessage,
} from "./messages-contract.js";
import type {
  Campaign,
  CampaignAudienceAddition,
  CampaignAudienceInput,
  CampaignAudienceMember,
  CampaignAudienceRemoval,
  CampaignAudienceSource,
  CampaignAudienceSourceResult,
  CampaignAudienceTarget,
  CampaignAudienceTargetResult,
  CampaignDeletion,
  CampaignDetail,
  CampaignFunnel,
  CampaignGoal,
  CampaignGoalCreation,
  CampaignGoalUpdate,
  CampaignReport,
  CampaignRunExport,
  CampaignSendDecisions,
  CampaignSendPreview,
  CampaignSendResult,
  CampaignUpdate,
  CreateCampaignGoalParams,
  CreateCampaignParams,
  SendCampaignParams,
  UpdateCampaignGoalParams,
  UpdateCampaignParams,
} from "./campaigns-contract.js";
import type {
  CreateWhatsAppTemplateParams,
  WhatsAppTemplate,
  WhatsAppTemplateAnalytics,
  WhatsAppTemplateDeletion,
  WhatsAppTemplateDetail,
  WhatsAppTemplateWrite,
  UpdateWhatsAppTemplateParams,
} from "./whatsapp-templates-contract.js";
import type { CreateCustomFieldParams, CreateTagParams, CustomField, CustomFieldDeletion, Tag, TagDeletion, UpdateCustomFieldParams, UpdateTagParams } from "./tags-contract.js";
import type {
  CommentModerationAction,
  CommentModerationResult,
  CommentThread,
  CommentThreadDetail,
  Post,
  PrivateReplyParams,
  PublishCommentParams,
  PublishedComment,
  ReplyToThreadParams,
  SendToAgentResult,
  SentPrivateReply,
  UpdateCommentThreadParams,
  UpdatePostParams,
} from "./posts-contract.js";
import type { SearchConversationsAnswer, SearchConversationsBody } from "./search-contract.js";
import type { UsageActors, UsageConversations, UsageCredentials, UsageMessages, UsagePeriod, UsageQuery, UsageSummary } from "./usage-contract.js";
import type { DocSearchHit, ProductDoc, Workspace } from "./workspaces-contract.js";

/*
 * Every HTTP operation the SDK sends: the ones the four OpenAPI documents generate (agents and evals, files,
 * escalations and cases, and V2 conversations: reads, search, counts and actions) and the
 * ones written here by hand for routes without an OpenAPI yet (deleting an agent, an agent's tools, workspace tools,
 * custom APIs, MCP servers, database connections, custom functions, secrets, AI providers, webhooks, chat, clients,
 * messages, campaigns,
 * templates, tags, custom fields, posts, search, usage, workspaces and docs) or whose OpenAPI the generator does not take yet (channels,
 * web chats and agent templates). Internal: the resources are the public way.
 */

const spec = (
  method: OperationSpec["method"],
  path: string,
  extra: Partial<Pick<OperationSpec, "query" | "body" | "bodyRequired" | "statuses" | "paged">> = {},
): OperationSpec => ({
  method,
  path,
  pathParams: [...path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!),
  query: extra.query ?? [],
  body: extra.body ?? null,
  bodyRequired: extra.bodyRequired ?? false,
  statuses: extra.statuses ?? [200],
  paged: extra.paged ?? false,
});
const optional = (...names: string[]) => names.map((name) => ({ name, required: false }));
const body = (name: string, bodyRequired = true) => ({ body: name, bodyRequired });

/**
 * Routes written by hand from the API's route handlers: the ones without an OpenAPI, and channels, web chats and agent
 * templates, whose OpenAPI documents (`channels-v1.json`, `webchats-v1.json`, `agent-templates-v1.json`; see
 * openapi/SOURCE.md) give the operationIds used here.
 */
export const handOperations = {
  deleteAgent: spec("DELETE", "/v1/agents/{agentId}"),

  listAgentTemplates: spec("GET", "/v1/agent-templates"),
  installAgentTemplate: spec("POST", "/v1/agent-templates/{slug}/install", { statuses: [201] }),
  getAgentTemplateSetup: spec("GET", "/v1/agents/{agentId}/template-setup"),
  updateAgentTemplateSetup: spec("POST", "/v1/agents/{agentId}/template-setup", body("UpdateTemplateSetupParams")),

  listAgentTools: spec("GET", "/v1/agents/{agentId}/tools"),
  listAvailableAgentTools: spec("GET", "/v1/agents/{agentId}/tools/available", { query: optional("kind") }),
  connectAgentTool: spec("PUT", "/v1/agents/{agentId}/tools/{toolId}", { ...body("ConnectAgentToolParams", false), statuses: [200, 201] }),
  setAgentToolState: spec("PATCH", "/v1/agents/{agentId}/tools/{toolId}", body("SetAgentToolStateRequest")),
  disconnectAgentTool: spec("DELETE", "/v1/agents/{agentId}/tools/{toolId}", { statuses: [204] }),

  listTools: spec("GET", "/v1/tools", { query: optional("kind", "mcpId", "integrationId") }),
  getTool: spec("GET", "/v1/tools/{toolId}"),

  listApiTools: spec("GET", "/v1/tools/apis"),
  createApiTool: spec("POST", "/v1/tools/apis", { ...body("CreateApiToolRequest"), statuses: [201] }),
  getApiTool: spec("GET", "/v1/tools/apis/{apiId}"),
  updateApiTool: spec("PATCH", "/v1/tools/apis/{apiId}", body("UpdateApiToolRequest")),
  bindApiToolSecret: spec("POST", "/v1/tools/apis/{apiId}/secrets", body("BindSecretParams")),
  testApiTool: spec("POST", "/v1/tools/apis/{apiId}/test", body("ApiToolTestParams", false)),
  enableApiTool: spec("POST", "/v1/tools/apis/{apiId}/enable"),
  pauseApiTool: spec("POST", "/v1/tools/apis/{apiId}/pause"),
  cloneApiTool: spec("POST", "/v1/tools/apis/{apiId}/clone", { ...body("CloneApiToolParams", false), statuses: [200, 201] }),
  deleteApiTool: spec("DELETE", "/v1/tools/apis/{apiId}"),

  listMcpServers: spec("GET", "/v1/tools/mcp"),
  createMcpServer: spec("POST", "/v1/tools/mcp", { ...body("CreateMcpServerRequest"), statuses: [201] }),
  getMcpServer: spec("GET", "/v1/tools/mcp/{mcpId}"),
  updateMcpServer: spec("PATCH", "/v1/tools/mcp/{mcpId}", body("UpdateMcpServerRequest")),
  bindMcpServerSecret: spec("POST", "/v1/tools/mcp/{mcpId}/secrets", body("BindSecretParams")),
  testMcpServer: spec("POST", "/v1/tools/mcp/{mcpId}/test"),
  startMcpServerOAuth: spec("POST", "/v1/tools/mcp/{mcpId}/oauth/start"),
  syncMcpServerTools: spec("POST", "/v1/tools/mcp/{mcpId}/tools/sync", body("SyncMcpServerToolsParams")),
  deleteMcpServer: spec("DELETE", "/v1/tools/mcp/{mcpId}"),

  listDatabases: spec("GET", "/v1/tools/databases"),
  createDatabase: spec("POST", "/v1/tools/databases", { ...body("CreateDatabaseParams"), statuses: [201] }),
  getDatabase: spec("GET", "/v1/tools/databases/{databaseId}"),
  updateDatabase: spec("PATCH", "/v1/tools/databases/{databaseId}", body("UpdateDatabaseParams")),
  deleteDatabase: spec("DELETE", "/v1/tools/databases/{databaseId}"),
  enableDatabase: spec("POST", "/v1/tools/databases/{databaseId}/enable"),
  pauseDatabase: spec("POST", "/v1/tools/databases/{databaseId}/pause"),
  testDatabase: spec("POST", "/v1/tools/databases/{databaseId}/test"),
  getDatabaseSchema: spec("GET", "/v1/tools/databases/{databaseId}/schema", { query: optional("table") }),
  queryDatabase: spec("POST", "/v1/tools/databases/{databaseId}/query", body("DatabaseQueryParams")),

  listFunctions: spec("GET", "/v1/tools/functions"),
  createFunction: spec("POST", "/v1/tools/functions", { ...body("CreateFunctionParams"), statuses: [201] }),
  getFunctionsRuntime: spec("GET", "/v1/tools/functions/runtime"),
  getFunctionsUsage: spec("GET", "/v1/tools/functions/usage"),
  listWorkspaceFunctionRuns: spec("GET", "/v1/tools/functions/runs", { query: optional("limit", "pageToken"), paged: true }),
  getFunction: spec("GET", "/v1/tools/functions/{functionId}"),
  updateFunction: spec("PATCH", "/v1/tools/functions/{functionId}", body("UpdateFunctionParams")),
  deleteFunction: spec("DELETE", "/v1/tools/functions/{functionId}"),
  verifyFunction: spec("POST", "/v1/tools/functions/{functionId}/verify", body("VerifyFunctionParams", false)),
  testFunction: spec("POST", "/v1/tools/functions/{functionId}/test", body("TestFunctionParams", false)),
  publishFunction: spec("POST", "/v1/tools/functions/{functionId}/publish", body("PublishFunctionParams", false)),
  rollbackFunction: spec("POST", "/v1/tools/functions/{functionId}/rollback", body("RollbackFunctionParams")),
  enableFunction: spec("POST", "/v1/tools/functions/{functionId}/enable"),
  pauseFunction: spec("POST", "/v1/tools/functions/{functionId}/pause"),
  listFunctionVersions: spec("GET", "/v1/tools/functions/{functionId}/versions"),
  getFunctionVersion: spec("GET", "/v1/tools/functions/{functionId}/versions/{version}"),
  runFunction: spec("POST", "/v1/tools/functions/{functionId}/run", body("RunFunctionParams", false)),
  listFunctionRuns: spec("GET", "/v1/tools/functions/{functionId}/runs", { query: optional("limit", "pageToken"), paged: true }),
  bindFunctionSecret: spec("POST", "/v1/tools/functions/{functionId}/secrets", body("BindFunctionSecretParams")),
  unbindFunctionSecret: spec("DELETE", "/v1/tools/functions/{functionId}/secrets/{slot}"),

  listSecrets: spec("GET", "/v1/secrets", { query: optional("limit", "pageToken"), paged: true }),
  createSecret: spec("POST", "/v1/secrets", { ...body("CreateSecretRequest"), statuses: [201] }),
  getSecret: spec("GET", "/v1/secrets/{secretId}"),
  updateSecret: spec("PATCH", "/v1/secrets/{secretId}", body("UpdateSecretRequest")),
  rotateSecret: spec("POST", "/v1/secrets/{secretId}/rotate", body("RotateSecretRequest")),
  revokeSecret: spec("POST", "/v1/secrets/{secretId}/revoke"),
  deleteSecret: spec("DELETE", "/v1/secrets/{secretId}"),

  listAiProviders: spec("GET", "/v1/ai-providers"),
  connectAiProvider: spec("PUT", "/v1/ai-providers/{provider}", body("ConnectAiProviderParams")),
  verifyAiProvider: spec("POST", "/v1/ai-providers/{provider}/verify"),
  updateAiProvider: spec("PATCH", "/v1/ai-providers/{provider}", body("UpdateAiProviderParams")),
  disconnectAiProvider: spec("DELETE", "/v1/ai-providers/{provider}"),

  listWebhookEvents: spec("GET", "/v1/webhooks/events"),
  listWebhooks: spec("GET", "/v1/webhooks"),
  getWebhook: spec("GET", "/v1/webhooks/{webhookId}"),
  createWebhook: spec("POST", "/v1/webhooks", { ...body("CreateWebhookRequest"), statuses: [201] }),
  updateWebhook: spec("PATCH", "/v1/webhooks/{webhookId}", body("UpdateWebhookRequest")),
  bindWebhookSecret: spec("POST", "/v1/webhooks/{webhookId}/secrets", body("BindSecretParams")),
  testWebhook: spec("POST", "/v1/webhooks/{webhookId}/test"),
  deleteWebhook: spec("DELETE", "/v1/webhooks/{webhookId}"),

  sendChat: spec("POST", "/v1/chat", { ...body("SendChatRequest"), statuses: [200, 202] }),
  listChats: spec("GET", "/v1/chat", { query: optional("clientId", "agentId", "limit", "pageToken"), paged: true }),
  getChat: spec("GET", "/v1/chat/{chatId}"),

  listChannels: spec("GET", "/v1/channels"),
  connectChannel: spec("POST", "/v1/channels/connections", { ...body("ConnectChannelRequest"), statuses: [201] }),
  listChannelConnections: spec("GET", "/v1/channels/connections", { query: optional("status", "type", "limit", "pageToken"), paged: true }),
  getChannelConnection: spec("GET", "/v1/channels/connections/{connectionId}"),
  renewChannelConnectionLink: spec("POST", "/v1/channels/connections/{connectionId}/link", body("RenewLinkRequest", false)),
  selectChannelAssets: spec("POST", "/v1/channels/connections/{connectionId}/select", body("SelectChannelAssetsRequest")),
  cancelChannelConnection: spec("DELETE", "/v1/channels/connections/{connectionId}"),
  getChannel: spec("GET", "/v1/channels/{channelId}"),
  updateChannel: spec("PATCH", "/v1/channels/{channelId}", body("UpdateChannelRequest")),
  disconnectChannel: spec("POST", "/v1/channels/{channelId}/disconnect"),
  deleteChannel: spec("DELETE", "/v1/channels/{channelId}"),

  listWebchats: spec("GET", "/v1/webchats"),
  createWebchat: spec("POST", "/v1/webchats", { ...body("CreateWebChatRequest"), statuses: [201] }),
  getWebchat: spec("GET", "/v1/webchats/{webchatId}"),
  updateWebchat: spec("PATCH", "/v1/webchats/{webchatId}", body("UpdateWebChatRequest")),
  deleteWebchat: spec("DELETE", "/v1/webchats/{webchatId}"),
  publishWebchat: spec("POST", "/v1/webchats/{webchatId}/publish"),

  listClients: spec("GET", "/v1/clients", { query: optional("limit", "pageToken", "sortBy", "sortDirection", "status", "tags", "dateFilter", "email") }),
  createClient: spec("POST", "/v1/clients", { ...body("CreateClientParams"), statuses: [200, 201] }),
  getClient: spec("GET", "/v1/clients/{identifier}"),
  updateClient: spec("PATCH", "/v1/clients/{identifier}", body("UpdateClientParams")),
  moderateClient: spec("PATCH", "/v1/clients/{identifier}/moderation", body("ClientModerationRequest")),
  deleteClient: spec("DELETE", "/v1/clients/{identifier}"),
  listClientConversations: spec("GET", "/v1/clients/{clientId}/conversations", { query: optional("limit", "offset", "channelId", "agentId") }),
  searchClients: spec("POST", "/v1/clients/search", body("SearchClientsParams", false)),
  tagClients: spec("POST", "/v1/clients/tags", body("TagClientsParams")),
  listClientNotes: spec("GET", "/v1/clients/{identifier}/notes", { query: optional("limit") }),
  addClientNote: spec("POST", "/v1/clients/{identifier}/notes", { ...body("AddClientNoteParams"), statuses: [201] }),

  sendMessage: spec("POST", "/v1/messages", { ...body("SendMessageParams"), statuses: [200, 202] }),
  sendTemplateMessage: spec("POST", "/v1/messages/template", { ...body("SendTemplateMessageParams"), statuses: [200, 202] }),
  sendEmail: spec("POST", "/v1/messages/email", { ...body("SendEmailParams"), statuses: [200, 201, 202] }),
  listScheduledMessages: spec("GET", "/v1/messages/scheduled", { query: optional("status", "kind", "campaignId", "from", "to", "limit", "pageToken") }),
  getScheduledMessage: spec("GET", "/v1/messages/scheduled/{messageId}"),
  rescheduleMessage: spec("PATCH", "/v1/messages/scheduled/{messageId}", body("RescheduleMessageParams")),
  cancelScheduledMessage: spec("DELETE", "/v1/messages/scheduled/{messageId}"),

  listCampaigns: spec("GET", "/v1/campaigns", { query: optional("limit", "pageToken", "sortBy", "sortDirection"), paged: true }),
  createCampaign: spec("POST", "/v1/campaigns", { ...body("CreateCampaignParams"), statuses: [201] }),
  getCampaign: spec("GET", "/v1/campaigns/{campaignId}"),
  updateCampaign: spec("PATCH", "/v1/campaigns/{campaignId}", body("UpdateCampaignParams")),
  deleteCampaign: spec("DELETE", "/v1/campaigns/{campaignId}"),
  getCampaignAudience: spec("GET", "/v1/campaigns/{campaignId}/audience", { query: optional("limit", "pageToken", "sortBy", "sortDirection"), paged: true }),
  addCampaignAudience: spec("POST", "/v1/campaigns/{campaignId}/audience", body("AddCampaignAudienceRequest")),
  clearCampaignAudience: spec("DELETE", "/v1/campaigns/{campaignId}/audience"),
  removeCampaignAudienceMember: spec("DELETE", "/v1/campaigns/{campaignId}/audience/{phoneNumber}"),
  removeCampaignAudience: spec("POST", "/v1/campaigns/{campaignId}/audience/remove", body("CampaignAudienceTarget")),
  previewCampaignSend: spec("POST", "/v1/campaigns/{campaignId}/send/preview", body("CampaignSendDecisions")),
  sendCampaign: spec("POST", "/v1/campaigns/{campaignId}/send", body("SendCampaignParams")),
  listCampaignGoals: spec("GET", "/v1/campaigns/{campaignId}/goals"),
  createCampaignGoal: spec("POST", "/v1/campaigns/{campaignId}/goals", { ...body("CreateCampaignGoalParams"), statuses: [200, 201] }),
  updateCampaignGoal: spec("PATCH", "/v1/campaigns/{campaignId}/goals/{goalId}", body("UpdateCampaignGoalParams")),
  getCampaignReport: spec("GET", "/v1/campaigns/{campaignId}/report", { query: optional("startDate", "endDate", "include") }),
  getCampaignFunnel: spec("GET", "/v1/campaigns/{campaignId}/funnel", { query: optional("runId", "limit") }),
  exportCampaignRun: spec("POST", "/v1/campaigns/{campaignId}/runs/{runId}/export"),

  listWhatsAppTemplates: spec("GET", "/v1/whatsapp/templates", { query: optional("status", "category", "name", "channelId", "limit", "pageToken"), paged: true }),
  getWhatsAppTemplate: spec("GET", "/v1/whatsapp/templates/{name}", { query: optional("workspace", "language", "wabaId", "channelId") }),
  getWhatsAppTemplateAnalytics: spec("GET", "/v1/whatsapp/templates/{name}/analytics", { query: optional("language", "wabaId", "days", "start", "end") }),
  createWhatsAppTemplate: spec("POST", "/v1/whatsapp/templates", { ...body("CreateWhatsAppTemplateParams"), statuses: [201] }),
  updateWhatsAppTemplate: spec("PATCH", "/v1/whatsapp/templates/{name}", body("UpdateWhatsAppTemplateParams")),
  deleteWhatsAppTemplate: spec("DELETE", "/v1/whatsapp/templates/{name}", { query: optional("language", "wabaId") }),

  listTags: spec("GET", "/v1/tags"),
  createTag: spec("POST", "/v1/tags", { ...body("CreateTagParams"), statuses: [201] }),
  updateTag: spec("PATCH", "/v1/tags/{tagId}", body("UpdateTagParams")),
  deleteTag: spec("DELETE", "/v1/tags/{tagId}"),

  listCustomFields: spec("GET", "/v1/custom-fields"),
  createCustomField: spec("POST", "/v1/custom-fields", { ...body("CreateCustomFieldParams"), statuses: [201] }),
  updateCustomField: spec("PATCH", "/v1/custom-fields/{fieldId}", body("UpdateCustomFieldParams")),
  deleteCustomField: spec("DELETE", "/v1/custom-fields/{fieldId}"),

  listPosts: spec("GET", "/v1/posts", { query: optional("limit", "pageToken", "channelId", "platform", "startDate", "endDate", "sortDirection"), paged: true }),
  getPost: spec("GET", "/v1/posts/{postId}"),
  updatePost: spec("PATCH", "/v1/posts/{postId}", body("UpdatePostParams")),
  publishComment: spec("POST", "/v1/posts/{postId}/comments", { ...body("PublishCommentParams"), statuses: [201] }),
  moderateComment: spec("POST", "/v1/posts/{postId}/comments/{commentId}/moderation", body("ModerateCommentRequest")),
  listCommentThreads: spec("GET", "/v1/posts/{postId}/threads", {
    query: optional("limit", "pageToken", "sortBy", "sortDirection", "status", "needsReply", "operation", "owner"),
    paged: true,
  }),
  getCommentThread: spec("GET", "/v1/posts/{postId}/threads/{threadId}"),
  updateCommentThread: spec("PATCH", "/v1/posts/{postId}/threads/{threadId}", body("UpdateCommentThreadParams")),
  replyToThread: spec("POST", "/v1/posts/{postId}/threads/{threadId}/replies", { ...body("ReplyToThreadParams"), statuses: [201] }),
  sendPrivateReply: spec("POST", "/v1/posts/{postId}/threads/{threadId}/private-replies", { ...body("PrivateReplyParams"), statuses: [201] }),
  sendThreadToAgent: spec("POST", "/v1/posts/{postId}/threads/{threadId}/send-to-agent", body("SendThreadToAgentRequest", false)),

  searchConversations: spec("POST", "/v1/search/conversations", body("SearchConversationsBody")),

  getUsageSummary: spec("GET", "/v1/usage/summary", { query: optional("startDate", "endDate") }),
  getUsagePeriod: spec("GET", "/v1/usage/period"),
  getUsageMessages: spec("GET", "/v1/usage/messages", { query: optional("startDate", "endDate", "groupBy", "mode", "universe") }),
  getUsageConversations: spec("GET", "/v1/usage/conversations", { query: optional("startDate", "endDate", "breakdown") }),
  getUsageActors: spec("GET", "/v1/usage/actors", { query: optional("startDate", "endDate", "universe") }),
  queryUsage: spec("GET", "/v1/usage/query", {
    query: optional(
      "start",
      "end",
      "groupBy",
      "universe",
      "format",
      "origin",
      "channelType",
      "channelId",
      "agent",
      "rootAgent",
      "credential",
      "actingUser",
      "actingVia",
      "status",
      "type",
    ),
  }),
  getUsageCredentials: spec("GET", "/v1/usage/credentials", { query: optional("start", "end") }),

  listWorkspaces: spec("GET", "/v1/workspaces"),

  searchDocs: spec("GET", "/v1/docs/search", { query: [{ name: "q", required: true }, ...optional("limit")] }),
  getDoc: spec("GET", "/v1/docs/{id}", { query: optional("offset") }),
} satisfies Record<string, OperationSpec>;

/** Every operation, by the SDK's name. */
export const operations = {
  ...agentOperations,
  ...fileOperations,
  ...supportOperations,
  ...conversationOperations,
  ...handOperations,
} satisfies Record<string, OperationSpec>;
export type OperationId = keyof typeof operations;

/**
 * `{ workspaces: [...] }`, the shape of the reads of clients and conversations (no envelope): one group per workspace,
 * with its items under `K`. `error` when the API could not read that workspace. `nextPageToken` on the lists that page.
 */
export interface WorkspaceGroups<K extends string, T, Extra = unknown> {
  workspaces: Array<{ id: string; name: string; error?: string; warning?: string } & { [P in K]: T[] } & Extra>;
  nextPageToken?: string | null;
}

/** The answer of a change that carries no `data`: `{ status: "success", message }`. */
export interface MessageOnly {
  status: "success";
  message: string;
}

/**
 * Request body and `data` of each hand-written operation (for the answers without envelope, the whole body). For a
 * paged list, `data` is the page's items: `nextPageToken` and any other field next to `data` (`defaultFields`,
 * `warnings`, `limits`…) are read by the resource from the whole body.
 */
export interface HandOperationTypes {
  deleteAgent: { body: undefined; data: { id: string; deleted: true } };
  listAgentTools: { body: undefined; data: AgentTool[] };
  listAvailableAgentTools: { body: undefined; data: AvailableAgentTool[] };
  connectAgentTool: { body: ConnectAgentToolParams; data: AgentTool };
  setAgentToolState: { body: { state: AgentToolState }; data: AgentTool };
  disconnectAgentTool: { body: undefined; data: null };
  listTools: { body: undefined; data: WorkspaceTool[] };
  getTool: { body: undefined; data: WorkspaceTool };
  listApiTools: { body: undefined; data: ApiToolSummary[] };
  createApiTool: { body: CreateApiToolRequest; data: ApiTool };
  getApiTool: { body: undefined; data: ApiTool };
  updateApiTool: { body: UpdateApiToolRequest; data: ApiTool };
  bindApiToolSecret: { body: BindSecretParams; data: ApiTool };
  testApiTool: { body: ApiToolTestParams; data: ApiToolTestResult };
  enableApiTool: { body: undefined; data: EnabledApiTool };
  pauseApiTool: { body: undefined; data: ApiTool };
  cloneApiTool: { body: CloneApiToolParams; data: ApiTool };
  deleteApiTool: { body: undefined; data: ApiToolDeletion };
  listMcpServers: { body: undefined; data: McpServerSummary[] };
  createMcpServer: { body: CreateMcpServerRequest; data: McpServer };
  getMcpServer: { body: undefined; data: McpServer };
  updateMcpServer: { body: UpdateMcpServerRequest; data: McpServer };
  bindMcpServerSecret: { body: BindSecretParams; data: McpServer };
  testMcpServer: { body: undefined; data: McpServer };
  startMcpServerOAuth: { body: undefined; data: McpServerOAuthStart };
  syncMcpServerTools: { body: SyncMcpServerToolsParams; data: McpServer };
  deleteMcpServer: { body: undefined; data: McpServerDeletion };
  listDatabases: { body: undefined; data: Database[] };
  createDatabase: { body: CreateDatabaseParams; data: Database };
  getDatabase: { body: undefined; data: Database };
  updateDatabase: { body: UpdateDatabaseParams; data: Database };
  deleteDatabase: { body: undefined; data: DatabaseDeletion };
  enableDatabase: { body: undefined; data: Database };
  pauseDatabase: { body: undefined; data: Database };
  testDatabase: { body: undefined; data: DatabaseTestResult };
  getDatabaseSchema: { body: undefined; data: DatabaseSchema };
  queryDatabase: { body: DatabaseQueryParams; data: DatabaseQueryPage };
  listFunctions: { body: undefined; data: CustomFunction[] };
  createFunction: { body: CreateFunctionParams; data: CustomFunction };
  getFunctionsRuntime: { body: undefined; data: FunctionRuntime };
  getFunctionsUsage: { body: undefined; data: FunctionUsage };
  listWorkspaceFunctionRuns: { body: undefined; data: FunctionRun[] };
  getFunction: { body: undefined; data: CustomFunction };
  updateFunction: { body: UpdateFunctionParams; data: CustomFunction };
  deleteFunction: { body: undefined; data: FunctionDeletion };
  verifyFunction: { body: VerifyFunctionParams; data: FunctionVerifyResult };
  testFunction: { body: TestFunctionParams; data: FunctionRunResult };
  publishFunction: { body: PublishFunctionParams; data: FunctionPublication };
  rollbackFunction: { body: { version: number }; data: CustomFunction };
  enableFunction: { body: undefined; data: CustomFunction };
  pauseFunction: { body: undefined; data: CustomFunction };
  listFunctionVersions: { body: undefined; data: FunctionVersion[] };
  getFunctionVersion: { body: undefined; data: FunctionVersion };
  runFunction: { body: RunFunctionParams; data: FunctionRunResult };
  listFunctionRuns: { body: undefined; data: FunctionRun[] };
  bindFunctionSecret: { body: BindFunctionSecretParams; data: CustomFunction | FunctionSecretBinding };
  unbindFunctionSecret: { body: undefined; data: CustomFunction | FunctionSecretBinding };
  listSecrets: { body: undefined; data: Secret[] };
  createSecret: { body: CreateSecretRequest; data: CreatedSecret };
  getSecret: { body: undefined; data: SecretDetail };
  updateSecret: { body: UpdateSecretRequest; data: Secret };
  rotateSecret: { body: { value: string }; data: Secret };
  revokeSecret: { body: undefined; data: Secret };
  deleteSecret: { body: undefined; data: SecretDeletion };
  listAgentTemplates: { body: undefined; data: AgentTemplate[] };
  installAgentTemplate: { body: undefined; data: Omit<InstalledAgentTemplate, "nextStep"> };
  getAgentTemplateSetup: { body: undefined; data: Omit<AgentTemplateSetup, "nextStep"> };
  updateAgentTemplateSetup: { body: UpdateTemplateSetupParams; data: Omit<AgentTemplateSetup, "nextStep"> };
  listAiProviders: { body: undefined; data: AiProvider[] };
  connectAiProvider: { body: ConnectAiProviderParams; data: AiProvider };
  verifyAiProvider: { body: undefined; data: AiProvider };
  updateAiProvider: { body: UpdateAiProviderParams; data: AiProvider };
  disconnectAiProvider: { body: undefined; data: AiProvider };
  listWebhookEvents: { body: undefined; data: WebhookEventCatalog };
  listWebhooks: { body: undefined; data: Webhook[] };
  getWebhook: { body: undefined; data: Webhook };
  createWebhook: { body: CreateWebhookRequest; data: Webhook };
  updateWebhook: { body: UpdateWebhookRequest; data: Webhook };
  bindWebhookSecret: { body: BindSecretParams; data: Webhook };
  testWebhook: { body: undefined; data: Webhook };
  deleteWebhook: { body: undefined; data: WebhookDeletion };
  sendChat: { body: SendChatRequest; data: ChatTurn };
  listChats: { body: undefined; data: ChatSummary[] };
  getChat: { body: undefined; data: Chat };
  listChannels: { body: undefined; data: Channel[] };
  connectChannel: { body: ConnectChannelParams; data: ChannelConnection };
  listChannelConnections: { body: undefined; data: ChannelConnection[] };
  getChannelConnection: { body: undefined; data: ChannelConnection };
  renewChannelConnectionLink: { body: RenewChannelLinkParams; data: ChannelConnection };
  selectChannelAssets: { body: { assets: string[] }; data: ChannelConnection };
  cancelChannelConnection: { body: undefined; data: ChannelConnection };
  getChannel: { body: undefined; data: Channel };
  updateChannel: { body: UpdateChannelParams; data: Channel };
  disconnectChannel: { body: undefined; data: DisconnectedChannel };
  deleteChannel: { body: undefined; data: ChannelDeletion };
  listWebchats: { body: undefined; data: WebChat[] };
  createWebchat: { body: CreateWebChatParams; data: WebChat };
  getWebchat: { body: undefined; data: WebChat };
  updateWebchat: { body: UpdateWebChatParams; data: WebChat };
  deleteWebchat: { body: undefined; data: WebChatDeletion };
  publishWebchat: { body: undefined; data: WebChat };
  listClients: { body: undefined; data: WorkspaceGroups<"clients", Client> };
  createClient: { body: CreateClientParams; data: ClientUpsert };
  getClient: { body: undefined; data: ClientDetail };
  updateClient: { body: UpdateClientParams; data: ClientUpdate };
  moderateClient: { body: { status?: "active" | "blocked" } & BlockClientParams; data: ClientModerationResult };
  deleteClient: { body: undefined; data: MessageOnly };
  listClientConversations: { body: undefined; data: ClientConversationsAnswer };
  searchClients: { body: SearchClientsParams; data: ClientSearchResult };
  tagClients: { body: TagClientsParams; data: TagClientsResult };
  listClientNotes: { body: undefined; data: ClientNotesList };
  addClientNote: { body: { note: string }; data: ClientNoteCreation };
  sendMessage: { body: SendMessageParams; data: SentMessage };
  sendTemplateMessage: { body: SendTemplateMessageParams | SendTemplateToConversationParams; data: SentMessage };
  sendEmail: { body: SendEmailParams; data: SentEmail };
  listScheduledMessages: { body: undefined; data: { messages: ScheduledMessage[]; count: number; nextPageToken?: string } };
  getScheduledMessage: { body: undefined; data: ScheduledMessage };
  rescheduleMessage: { body: RescheduleMessageParams; data: ScheduledMessage };
  cancelScheduledMessage: { body: undefined; data: ScheduledMessage };
  listCampaigns: { body: undefined; data: Campaign[] };
  createCampaign: { body: CreateCampaignParams; data: Campaign };
  getCampaign: { body: undefined; data: CampaignDetail };
  updateCampaign: { body: UpdateCampaignParams; data: CampaignUpdate };
  deleteCampaign: { body: undefined; data: CampaignDeletion };
  getCampaignAudience: { body: undefined; data: CampaignAudienceMember[] };
  addCampaignAudience: { body: { clients: CampaignAudienceInput[] } | CampaignAudienceSource; data: CampaignAudienceAddition | CampaignAudienceSourceResult };
  clearCampaignAudience: { body: undefined; data: CampaignAudienceRemoval };
  removeCampaignAudienceMember: { body: undefined; data: CampaignAudienceRemoval };
  removeCampaignAudience: { body: CampaignAudienceTarget; data: CampaignAudienceTargetResult };
  previewCampaignSend: { body: CampaignSendDecisions; data: CampaignSendPreview };
  sendCampaign: { body: SendCampaignParams; data: CampaignSendResult };
  listCampaignGoals: { body: undefined; data: { goals: CampaignGoal[] } };
  createCampaignGoal: { body: CreateCampaignGoalParams; data: CampaignGoalCreation };
  updateCampaignGoal: { body: UpdateCampaignGoalParams; data: CampaignGoalUpdate };
  getCampaignReport: { body: undefined; data: CampaignReport };
  getCampaignFunnel: { body: undefined; data: CampaignFunnel };
  exportCampaignRun: { body: undefined; data: CampaignRunExport };
  listWhatsAppTemplates: { body: undefined; data: WhatsAppTemplate[] };
  getWhatsAppTemplate: { body: undefined; data: WhatsAppTemplateDetail };
  getWhatsAppTemplateAnalytics: { body: undefined; data: WhatsAppTemplateAnalytics };
  createWhatsAppTemplate: { body: CreateWhatsAppTemplateParams; data: WhatsAppTemplateWrite };
  updateWhatsAppTemplate: { body: UpdateWhatsAppTemplateParams; data: WhatsAppTemplateWrite };
  deleteWhatsAppTemplate: { body: undefined; data: WhatsAppTemplateDeletion };
  listTags: { body: undefined; data: Tag[] };
  createTag: { body: CreateTagParams; data: { id: string } };
  updateTag: { body: UpdateTagParams; data: { id: string } };
  deleteTag: { body: undefined; data: TagDeletion };
  listCustomFields: { body: undefined; data: CustomField[] };
  createCustomField: { body: CreateCustomFieldParams; data: { id: string } };
  updateCustomField: { body: UpdateCustomFieldParams; data: { id: string } };
  deleteCustomField: { body: undefined; data: CustomFieldDeletion };
  listPosts: { body: undefined; data: Post[] };
  getPost: { body: undefined; data: Post };
  updatePost: { body: UpdatePostParams; data: Post };
  publishComment: { body: PublishCommentParams; data: PublishedComment };
  moderateComment: { body: { action: CommentModerationAction }; data: CommentModerationResult };
  listCommentThreads: { body: undefined; data: CommentThread[] };
  getCommentThread: { body: undefined; data: CommentThreadDetail };
  updateCommentThread: { body: UpdateCommentThreadParams; data: CommentThreadDetail };
  replyToThread: { body: ReplyToThreadParams; data: PublishedComment };
  sendPrivateReply: { body: PrivateReplyParams; data: SentPrivateReply };
  sendThreadToAgent: { body: { dryRun?: boolean }; data: SendToAgentResult };
  searchConversations: { body: SearchConversationsBody; data: SearchConversationsAnswer };
  getUsageSummary: { body: undefined; data: UsageSummary };
  getUsagePeriod: { body: undefined; data: UsagePeriod };
  getUsageMessages: { body: undefined; data: UsageMessages };
  getUsageConversations: { body: undefined; data: UsageConversations };
  getUsageActors: { body: undefined; data: UsageActors };
  queryUsage: { body: undefined; data: UsageQuery };
  getUsageCredentials: { body: undefined; data: UsageCredentials };
  listWorkspaces: { body: undefined; data: Workspace[] };
  searchDocs: { body: undefined; data: DocSearchHit[] };
  getDoc: { body: undefined; data: ProductDoc };
}

type DataOf<R> = R extends { data: infer D } ? D : null;
type FileTypes = { [K in keyof FileOperationTypes]: { body: FileOperationTypes[K]["body"]; data: DataOf<FileOperationTypes[K]["response"]> } };

/** The answers of an agent's escalations, which the support OpenAPI leaves open, typed by hand. */
type SupportTypes = Omit<SupportOperationTypes, "listAgentEscalations" | "connectAgentEscalation" | "disconnectAgentEscalation"> & {
  listAgentEscalations: { body: undefined; data: AgentEscalationLinks };
  connectAgentEscalation: { body: SupportOperationTypes["connectAgentEscalation"]["body"]; data: AgentEscalationLinkChange };
  disconnectAgentEscalation: { body: undefined; data: AgentEscalationLinkChange | null };
};

/** Conversations V2: the `data` of each answer. The resources read `included`, `pagination` and `meta` from the whole body. */
type ConversationTypes = { [K in keyof ConversationOperationTypes]: { body: ConversationOperationTypes[K]["body"]; data: ConversationOperationTypes[K]["data"] } };

/** Request body and `data` of every operation (`null` for 204). */
export type OperationTypes = AgentOperationTypes & FileTypes & SupportTypes & ConversationTypes & HandOperationTypes;

/**
 * How a call may be retried after a network failure, a timeout, 408, 429, 500, 502, 503 or 504:
 * - `key`: a change; the SDK sends an internal retry key (the same on every attempt) so the API applies it once.
 * - `idempotent`: repeating it gives the same result, so it is retried without a key (reads among them).
 * - `once`: never retried (it costs a model call, a repeat would make a second one that the API takes no key for, or
 *   a repeat would answer differently).
 */
export type RetryPolicy = "key" | "idempotent" | "once";

interface Policy {
  retry: RetryPolicy;
  /** Each attempt waits at least this long unless the call passes its own `timeoutMs`: the API waits on an outside server or an agent. */
  minTimeoutMs?: number;
}

const OUTSIDE_CALL_MS = 120_000;
/**
 * A chat turn waits for the agent, its tools and subagents included: the API gives up on it after 500 s (504) and the
 * function that serves it stops at 540 s. The SDK waits a little longer so the API's answer arrives, not a timeout.
 */
const CHAT_TURN_MS = 550_000;
/**
 * Choosing a connection's assets, disconnecting and deleting a channel wait on Platic, which talks to the provider
 * (Meta's subscriptions, a mailbox): the API gives it 120 s. The SDK waits a little longer, as for a chat turn.
 */
const CHANNEL_PROVIDER_MS = 130_000;
/**
 * A web chat change waits on Platic, which calls the web chat service (up to 12 s a call, and up to three calls to
 * turn a web chat on again): the API gives it 60 s. The SDK waits a little longer, so what reaches it is the API's
 * answer, which says whether the change could be confirmed, and not a timeout of its own that could not tell.
 */
const WEBCHAT_SERVICE_MS = 70_000;
/**
 * Publishing, replying, replying privately, moderating a comment and sending a thread to the agent wait on Platic,
 * which talks to Meta: the API gives it 60 s. The SDK waits a little longer, as for a web chat.
 */
const COMMENT_ACTION_MS = 70_000;
/**
 * A search waits on Platic's search service: the API gives it 120 s. The SDK waits a little longer, as for a channel.
 * The V2 conversation search gets the same time.
 */
const SEARCH_MS = 130_000;
/**
 * Testing a database connection, reading its schema and querying it wait on Platic, which opens a connection to the
 * workspace's database: the API gives it 60 s. The SDK waits a little longer, as for a web chat.
 */
const DATABASE_MS = 70_000;
/**
 * Connecting or verifying an AI provider's key waits on Platic, which tests it with one short generation per model of
 * the provider: the API gives it 200 s. The SDK waits a little longer, as for a channel.
 */
const AI_PROVIDER_TEST_MS = 210_000;
/**
 * Testing and running a custom function wait on Platic, which resolves the secrets and gives the function runtime
 * about 55 s to deploy (a test) and run it: the API gives Platic 70 s. Publishing and rolling back deploy a version and
 * point the live alias at it: the API gives them 150 s. The SDK waits a little longer, so that the caller sees the
 * API's own error (`OPERATION_UNCONFIRMED`: the run may have happened and counted) and not a timeout of its own.
 */
const FUNCTION_RUN_MS = 80_000;
const FUNCTION_DEPLOY_MS = 160_000;
/**
 * A campaign send, its preview and the audience changes from a search, a tag or ids (and their removal) wait on
 * Platic, which plans the send or resolves the contacts: the API gives it 120 s. The SDK waits a little longer, as for
 * a channel.
 */
const CAMPAIGN_PLAN_MS = 130_000;
/**
 * A campaign's goals, report and funnel, and the contact search, wait on Platic: the API gives it 60 s. The SDK waits a
 * little longer, as for a web chat.
 */
const CAMPAIGN_RESULTS_MS = 70_000;
/** Exporting a run's recipients waits on Platic, which writes the CSV: the API gives it 300 s. */
const RUN_EXPORT_MS = 310_000;

/*
 * Channels: the API takes no retry key on `/v1/channels` (it does not pass one to Platic), so no channel change
 * is keyed. Changing a channel, cancelling a connection, disconnecting a channel and deleting it end in the same state
 * and answer the same when repeated (deleting a deleted channel answers `{ id, deleted: true }` again): repeated as
 * they are. Renewing a connection's shareable link replaces it each time, and the earlier link stops working: a repeat
 * after a lost answer leaves the connection with one link that works, the one it answers, so it is repeated as it is.
 * Starting a connection makes a new one each time and choosing assets starts installing (a repeat finds it
 * `installing` or `connected`): sent once.
 *
 * Web chats: the API takes no retry key on `/v1/webchats` either. After a 503 on a change the API asks to read the
 * web chat before trying again, because the change may have been applied. Changing, publishing and deleting a web chat
 * end in the same state when repeated (a repeated change finds nothing to change, publishing again publishes the same
 * and also finishes turning on one that a 503 left half on, deleting a deleted one answers `{ id, deleted: true }`
 * again), so reading first would not change what a repeat does: they are repeated as they are. Creating makes a new
 * web chat each time, so after a 503, a timeout or a lost answer it may already exist: sent once, never retried.
 */
/*
 * Escalations and cases: the API takes the retry key on creating an escalation, opening a case and connecting or
 * disconnecting an agent's escalation (it passes it on to the services behind it), so those are keyed.
 * Archiving an escalation, changing, taking and closing a case end in the same state when repeated (they answer
 * `unchanged`, `already_accepted` or `already_closed`), as the API itself repeats them: repeated as they are.
 * Adding a note adds another, and an escalation change is saved over the current version by the API: sent once.
 */
/*
 * Agent templates: installing creates another agent each time, and the API's own key toward the agents service is new
 * on each request: sent once, never retried. It waits on Platic, the agents service and Platic again (up to 60 s each), so
 * it gets the time of an outside call. The actions on an agent's template setup end in the same state when repeated
 * (skipping a skipped item, or completing or dismissing a closed list, answers the list as it is): repeated as they are.
 */
/*
 * AI providers: the API takes no retry key on `/v1/ai-providers`. Changing the fallback and disconnecting end in the
 * same state when repeated (disconnecting a provider without a key changes nothing): repeated as they are. Connecting
 * stores the key as a new secret and tests it, and verifying tests it again; each test spends tokens of the
 * workspace's account and counts toward the API's 10 per hour: sent once.
 */
/*
 * Database connections: the API takes no retry key on `/v1/tools/databases`. Enabling, pausing, testing (it saves the
 * outcome as the last test) and querying (one SELECT in a read-only transaction, a read sent as POST) end in the same
 * state when repeated: repeated as they are. Creating answers `NAME_TAKEN` on a repeat although the first one worked,
 * changing may store a password sent again as another secret, and deleting answers 404 on a repeat: sent once.
 */
/*
 * Custom functions: the API takes no retry key on `/v1/tools/functions` (it does not pass one to the
 * function runtime), so none is keyed. Changing the draft, verifying, rolling back to a version, enabling,
 * pausing and binding a secret end in the same state when repeated: repeated as they are. Creating answers
 * `NAME_TAKEN` on a repeat although the first one worked, deleting answers 404, publishing makes another version, and
 * testing and running execute the code again (its HTTP calls go out again and count toward the quota): sent once.
 */
/*
 * V2 conversation actions (`/v2/conversations/{conversationId}/…` and `/v2/conversations/bulk`): the API takes the retry
 * key on every one, so each is keyed, with the same key on every attempt. A repeat after a lost answer returns the
 * first outcome (`meta.replayed: true`) instead of acting again: resuming never makes the agent reply twice, and a bulk
 * action is not run twice on any conversation.
 */
/*
 * Clients, messages, campaigns, templates, tags, custom fields, posts and search: the API takes no
 * retry key on any of them (posts take their own, `clientToken`, which the SDK leaves to you), so none is keyed.
 *
 * Repeated as they are, because a repeat ends in the same state: creating a client (the phone number is the key, so a
 * repeat updates the same contact), changing, moderating or deleting one (a deleted contact is kept, emptied, so
 * deleting it again answers the same), moving or cancelling a scheduled message (cancelling a
 * cancelled one answers it again), changing a campaign, adding to its audience (by phone number), removing from it or
 * clearing it, changing a tag, changing a custom field, changing a post or a thread, and searching (a read sent as
 * POST).
 *
 * Also repeated as they are: previewing a campaign send (it sends nothing and writes nothing of the campaign; a repeat
 * answers another `confirmation`, and each one authorizes a single send), adding or changing a campaign goal (a goal
 * with the same name is answered again, `alreadyExisted: true`), removing contacts from an audience by search, ids or
 * phone numbers, exporting a run (another file with the same rows, behind a new URL), searching contacts and tagging or
 * untagging them in bulk (a repeat finds them tagged: `unchangedCount`).
 *
 * Sent once, never retried: sending a message, a template or a campaign, publishing, replying, replying privately,
 * moderating a comment and sending a thread to the agent (each reaches a person or Meta), creating, changing and
 * deleting a template (Meta reviews it), creating a campaign or a tag (the API does not check names, so a repeat makes
 * a second one), and deleting a campaign or a tag or creating or deleting a custom field (a repeat answers 404 or 409
 * although the first one worked).
 */
const IDEMPOTENT: ReadonlySet<OperationId> = new Set<OperationId>([
  "validateDraft",
  "connectAgentTool",
  "setAgentToolState",
  "bindApiToolSecret",
  "bindMcpServerSecret",
  "bindWebhookSecret",
  "updateSecret",
  "updateAiProvider",
  "disconnectAiProvider",
  "enableDatabase",
  "pauseDatabase",
  "testDatabase",
  "queryDatabase",
  "updateFunction",
  "verifyFunction",
  "rollbackFunction",
  "enableFunction",
  "pauseFunction",
  "bindFunctionSecret",
  "unbindFunctionSecret",
  "updateAgentTemplateSetup",
  "startMcpServerOAuth",
  "testMcpServer",
  "updateChannel",
  "renewChannelConnectionLink",
  "cancelChannelConnection",
  "disconnectChannel",
  "deleteChannel",
  "updateWebchat",
  "publishWebchat",
  "deleteWebchat",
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
  "removeCampaignAudience",
  "previewCampaignSend",
  "createCampaignGoal",
  "updateCampaignGoal",
  "exportCampaignRun",
  "searchClients",
  "tagClients",
  "updateTag",
  "updateCustomField",
  "updatePost",
  "updateCommentThread",
  "searchConversations",
  // A read sent as POST: repeating it returns the same page. `503 SEARCH_UNAVAILABLE` is retried like any other 503.
  "searchConversationsV2",
  "archiveEscalation",
  "updateCase",
  "acceptCase",
  "closeCase",
]);

const ONCE: ReadonlySet<OperationId> = new Set<OperationId>([
  "estimateEvalRun",
  "suggestMetadata",
  "testApiTool",
  "rotateSecret",
  "revokeSecret",
  "deleteSecret",
  "connectAiProvider",
  "verifyAiProvider",
  "createDatabase",
  "updateDatabase",
  "deleteDatabase",
  "createFunction",
  "deleteFunction",
  "testFunction",
  "runFunction",
  "publishFunction",
  "deleteAgent",
  "installAgentTemplate",
  "disconnectAgentTool",
  "sendChat",
  "connectChannel",
  "selectChannelAssets",
  "createWebchat",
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
  "deleteTag",
  "createCustomField",
  "deleteCustomField",
  "publishComment",
  "moderateComment",
  "replyToThread",
  "sendPrivateReply",
  "sendThreadToAgent",
  "updateEscalation",
  "addCaseNote",
  "addClientNote",
]);

const SLOW: ReadonlySet<OperationId> = new Set<OperationId>([
  "testApiTool",
  "createMcpServer",
  "testMcpServer",
  "createWebhook",
  "updateWebhook",
  "testWebhook",
  "installAgentTemplate",
]);
const CHANNEL_PROVIDER: ReadonlySet<OperationId> = new Set<OperationId>(["selectChannelAssets", "disconnectChannel", "deleteChannel"]);
const WEBCHAT_SERVICE: ReadonlySet<OperationId> = new Set<OperationId>(["createWebchat", "updateWebchat", "publishWebchat", "deleteWebchat"]);
const COMMENT_ACTION: ReadonlySet<OperationId> = new Set<OperationId>(["publishComment", "moderateComment", "replyToThread", "sendPrivateReply", "sendThreadToAgent"]);
const AI_PROVIDER_TEST: ReadonlySet<OperationId> = new Set<OperationId>(["connectAiProvider", "verifyAiProvider"]);
const DATABASE: ReadonlySet<OperationId> = new Set<OperationId>(["testDatabase", "getDatabaseSchema", "queryDatabase"]);
const FUNCTION_RUN: ReadonlySet<OperationId> = new Set<OperationId>(["testFunction", "runFunction"]);
const FUNCTION_DEPLOY: ReadonlySet<OperationId> = new Set<OperationId>(["publishFunction", "rollbackFunction"]);
const CAMPAIGN_PLAN: ReadonlySet<OperationId> = new Set<OperationId>(["previewCampaignSend", "sendCampaign", "addCampaignAudience", "removeCampaignAudience"]);
const CAMPAIGN_RESULTS: ReadonlySet<OperationId> = new Set<OperationId>([
  "listCampaignGoals",
  "createCampaignGoal",
  "updateCampaignGoal",
  "getCampaignReport",
  "getCampaignFunnel",
  "searchClients",
]);

/**
 * The answers without `data`: the lists and reads of clients grouped by workspace, conversations, `messages.send` and
 * `sendTemplate`, the list of scheduled messages, and search (deleting a client answers `{ status, message }`). Either
 * form is taken. Every other route answers `{ status: "success", data }`, `clients.get`, `messages.sendEmail` and the
 * read, reschedule and cancel of a scheduled message included.
 */
export const BARE: ReadonlySet<OperationId> = new Set<OperationId>([
  "listClients",
  "deleteClient",
  "listClientConversations",
  "sendMessage",
  "sendTemplateMessage",
  "listScheduledMessages",
  "searchConversations",
]);

/**
 * The secret values a call's body carries, kept out of any error it ends in (see `redact.ts`): a secret's `value`, an AI
 * provider's key (`value`), a webhook's signing `secret`, the header values of webhooks, MCP servers and custom
 * APIs (one may be a credential), and a database's `password` and `connectionString` with the password inside it.
 */
export function secretValuesOf(operationId: OperationId, body: unknown): unknown[] {
  if (typeof body !== "object" || body === null) return [];
  const fields = body as {
    value?: unknown;
    secret?: unknown;
    headers?: unknown;
    request?: { headers?: unknown };
    password?: unknown;
    connectionString?: unknown;
  };
  const valuesOf = (headers: unknown): unknown[] => (typeof headers === "object" && headers !== null && !Array.isArray(headers) ? Object.values(headers) : []);
  const rowsOf = (rows: unknown): unknown[] => (Array.isArray(rows) ? rows.map((row) => (row as { value?: unknown } | null)?.value) : []);
  switch (operationId) {
    case "createSecret":
    case "rotateSecret":
    case "connectAiProvider":
      return [fields.value];
    case "createWebhook":
    case "updateWebhook":
      return [fields.secret, ...valuesOf(fields.headers)];
    case "createMcpServer":
    case "updateMcpServer":
      return valuesOf(fields.headers);
    case "createApiTool":
    case "updateApiTool":
      return rowsOf(fields.request?.headers);
    case "createDatabase":
    case "updateDatabase":
      return [fields.password, fields.connectionString, ...passwordsIn(fields.connectionString)];
    default:
      return [];
  }
}

/** The password inside a connection string (`postgres://user:password@host/db`), as written and decoded. */
function passwordsIn(connectionString: unknown): string[] {
  if (typeof connectionString !== "string") return [];
  try {
    const { password } = new URL(connectionString);
    if (!password) return [];
    try {
      return [password, decodeURIComponent(password)];
    } catch {
      return [password];
    }
  } catch {
    return [];
  }
}

export function policyOf(operationId: OperationId): Policy {
  const method = operations[operationId].method;
  const retry: RetryPolicy = ONCE.has(operationId) ? "once" : method === "GET" || IDEMPOTENT.has(operationId) ? "idempotent" : "key";
  if (operationId === "sendChat") return { retry, minTimeoutMs: CHAT_TURN_MS };
  if (CHANNEL_PROVIDER.has(operationId)) return { retry, minTimeoutMs: CHANNEL_PROVIDER_MS };
  if (WEBCHAT_SERVICE.has(operationId)) return { retry, minTimeoutMs: WEBCHAT_SERVICE_MS };
  if (COMMENT_ACTION.has(operationId)) return { retry, minTimeoutMs: COMMENT_ACTION_MS };
  if (operationId === "searchConversations" || operationId === "searchConversationsV2") return { retry, minTimeoutMs: SEARCH_MS };
  if (AI_PROVIDER_TEST.has(operationId)) return { retry, minTimeoutMs: AI_PROVIDER_TEST_MS };
  if (DATABASE.has(operationId)) return { retry, minTimeoutMs: DATABASE_MS };
  if (FUNCTION_RUN.has(operationId)) return { retry, minTimeoutMs: FUNCTION_RUN_MS };
  if (FUNCTION_DEPLOY.has(operationId)) return { retry, minTimeoutMs: FUNCTION_DEPLOY_MS };
  if (CAMPAIGN_PLAN.has(operationId)) return { retry, minTimeoutMs: CAMPAIGN_PLAN_MS };
  if (CAMPAIGN_RESULTS.has(operationId)) return { retry, minTimeoutMs: CAMPAIGN_RESULTS_MS };
  if (operationId === "exportCampaignRun") return { retry, minTimeoutMs: RUN_EXPORT_MS };
  return SLOW.has(operationId) ? { retry, minTimeoutMs: OUTSIDE_CALL_MS } : { retry };
}
