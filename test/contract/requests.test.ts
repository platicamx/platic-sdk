import { describe, expect, it } from "vitest";
import { Platic, type EvalScenarioContent } from "../../src/index.js";
import { operations, policyOf, type OperationId } from "../../src/core/operations.js";
import { fakeFetch, json, noContent, ok, page } from "../unit/fake-fetch.js";

/**
 * Every HTTP operation through its public method: method, path, query, headers and body exactly as the contract
 * says, and what the method returns from the answer. Fails if an operation has no public method.
 */
const LINK = {
  alias: "soporte",
  mode: "delegate" as const,
  enabled: true,
  description: "d",
  delegationCriteria: "dc",
  completionCriteria: "cc",
  oneWayDelegation: false,
};

const agentId = "agent/with space";
const a = `/v1/agents/${encodeURIComponent(agentId)}`;
const scenarioId = "scenario/with space";
const suiteId = "suite/with space";
const launchId = "launch/with space";
const runId = "run/with space";
const trialId = "trial/with space";
const fileId = "file_1";
const uploadId = "up_1";
const enc = encodeURIComponent;
const scenarioContent: EvalScenarioContent = {
  scenarioId,
  title: "Check",
  type: "script",
  user: { steps: ["Hola"] },
  expect: { checks: [{ kind: "assistance_requested", expected: false }] },
};
const suiteBody = { name: "Checks", description: "", members: [{ scenarioId, version: null, nTrials: 1 }], archived: false };
const evals = `${a}/evals`;
const ACCEPTED = { accepted: true, fileId, uploadId, link: null, statusUrl: `/v1/files/${fileId}/jobs/${uploadId}` };
const WEBHOOK = { id: "wh 1", name: "CRM", url: "https://example.com/hook", events: ["message.created"], active: true };
const CHANNEL = { id: "ch 1", prefixedChannelId: "fb-1", name: "Tienda", health: { state: "ok", reason: null, since: null } };
const channelId = "fb-1/x";
const connectionId = "chc 1";
const webchatId = "wc-1/x";
const clientId = "client/with space";
const conversationId = "conversation/with space";
const messageId = "message/with space";
const campaignId = "campaign/with space";
const templateName = "aviso/pedido";
const postId = "post/with space";
const threadId = "thread/with space";
const thread = `/v1/posts/${enc(postId)}/threads/${enc(threadId)}`;
const CLIENT = { id: "c1", name: "Ana", phoneNumber: "5215512345678", status: "active" };
const CONVERSATION = { id: "conv_1", conversationId: "5215512345678", channelId: "wb-1", status: "active" };
const CAMPAIGN = { id: "cmp_1", title: "Venta", category: "MARKETING" };
const TEMPLATE = { name: "aviso", language: "es_MX", status: "APPROVED", category: "UTILITY" };
const TEMPLATE_WRITE = { ...TEMPLATE, id: "m1", status: "PENDING", wabaId: "waba_1", workspaceId: "ws1", nextStep: "Wait for Meta's review." };
const POST = { id: "post_1", platform: "facebook", operation: "automatic" };
const THREAD = { id: "thread_1", status: "open", comments: [] };
const escalationId = "esc/with space";
const caseId = "case/with space";
const escalation = `/v1/escalations/${enc(escalationId)}`;
const supportCase = `/v1/cases/${enc(caseId)}`;
const CLIENT_TOKEN = "0b6f3c1e-4c0a-4f8e-9d55-2b8f1d1c9a77";
const SEARCH_META = {
  mode: "lexical",
  matchCount: 41,
  candidateCount: 41,
  totalFound: 41,
  totalRelation: "exact",
  returnedCount: 1,
  truncated: false,
  fields: ["conversationId"],
  pagination: { currentPage: 2, totalPages: 3, pageSize: 20, hasNextPage: true, hasPreviousPage: true, candidateWindow: 250 },
  tookMs: 12,
};
const SEARCH_ANSWER = { success: true, ...SEARCH_META, results: [{ conversationId: "c1" }], warnings: [] };

const ACTION_META = { fields: ["id", "status"], include: [], requestId: "r", resourceVersion: "v_2", changed: true, effects: {}, replayed: false };
/** The answer of a V2 conversation action and what its method returns: the conversation afterwards and `meta`. */
const acted = (action: string) => {
  const body = { data: { id: "c9", status: "active" }, meta: { ...ACTION_META, action } };
  return { answer: json(200, { status: "success", ...body }), result: body };
};

type Case = {
  call: (platic: Platic) => Promise<unknown>;
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  /** The answer, when it is not `{ status: "success", data: { marker } }`. */
  answer?: Response;
  /** What the method returns, when it is not the `data` of the answer. */
  result?: unknown;
  /** `If-Resource-Version`, when the call sends `expectedVersion`. */
  version?: string;
};

// One line per operation, so the table reads as a table.
// prettier-ignore
const cases: Record<OperationId, Case> = {
  // --- agents ---
  listAgents: { call: (p) => p.agents.list({ limit: 5, pageToken: "t1" }), path: "/v1/agents", query: { limit: "5", pageToken: "t1" }, answer: page([], "t2"), result: { data: [], nextPageToken: "t2" } },
  createAgent: { call: (p) => p.agents.create({ name: "Ventas", instructions: "Vende", note: "n" }), path: "/v1/agents", body: { name: "Ventas", instructions: "Vende", note: "n" } },
  getAgent: { call: (p) => p.agents.get(agentId), path: a },
  updateIdentity: { call: (p) => p.agents.update(agentId, { status: "inactive" }), path: a, body: { status: "inactive" } },
  deleteAgent: { call: (p) => p.agents.delete(agentId), path: a },
  listAgentTemplates: { call: (p) => p.agentTemplates.list(), path: "/v1/agent-templates", answer: ok([{ marker: "listAgentTemplates" }]), result: [{ marker: "listAgentTemplates" }] },
  installAgentTemplate: {
    call: (p) => p.agentTemplates.install("atencion-a-clientes"),
    path: "/v1/agent-templates/atencion-a-clientes/install",
    answer: json(201, { status: "success", message: "m", data: { marker: "installAgentTemplate" }, nextStep: "Finish its pending items." }),
    result: { marker: "installAgentTemplate", nextStep: "Finish its pending items." },
  },
  getAgentTemplateSetup: { call: (p) => p.agents.templateSetup.get(agentId), path: `${a}/template-setup`, result: { marker: "getAgentTemplateSetup", nextStep: "" } },
  updateAgentTemplateSetup: {
    call: (p) => p.agents.templateSetup.update(agentId, { action: "skip", slotId: "knowledge" }),
    path: `${a}/template-setup`,
    body: { action: "skip", slotId: "knowledge" },
    answer: json(200, { status: "success", message: "m", data: { marker: "updateAgentTemplateSetup" }, nextStep: "Publish it." }),
    result: { marker: "updateAgentTemplateSetup", nextStep: "Publish it." },
  },
  getDraft: { call: (p) => p.agents.draft.get(agentId), path: `${a}/draft` },
  updateDraft: { call: (p) => p.agents.draft.update(agentId, { instructions: "x" }), path: `${a}/draft`, body: { instructions: "x" } },
  replaceDraft: {
    call: (p) => p.agents.draft.replace(agentId, { config: {} as never }),
    path: `${a}/draft`,
    body: { config: {} },
  },
  validateDraft: { call: (p) => p.agents.draft.validate(agentId, { instructions: "x" }), path: `${a}/draft/validate`, body: { instructions: "x" } },
  createSubagent: {
    call: (p) => p.agents.subagents.create(agentId, { child: { name: "Hijo" }, link: LINK }),
    path: `${a}/draft/subagents`,
    body: { child: { name: "Hijo" }, link: LINK },
  },
  setSubagentLink: { call: (p) => p.agents.subagents.link(agentId, "child-1", { link: LINK }), path: `${a}/draft/subagents/child-1`, body: { link: LINK } },
  removeSubagentLink: { call: (p) => p.agents.subagents.unlink(agentId, "child-1"), path: `${a}/draft/subagents/child-1` },
  restoreVersion: { call: (p) => p.agents.draft.restore(agentId, { versionId: "v1" }), path: `${a}/draft/restore`, body: { versionId: "v1" } },
  listVersions: { call: (p) => p.agents.versions.list(agentId, { limit: 2 }), path: `${a}/versions`, query: { limit: "2" }, answer: page([]), result: { data: [], nextPageToken: null } },
  getVersion: { call: (p) => p.agents.versions.get(agentId, "v2"), path: `${a}/versions/v2` },
  compareVersions: { call: (p) => p.agents.versions.compare(agentId, "v2", "v1"), path: `${a}/versions/v2/compare`, query: { with: "v1" } },
  getPublication: { call: (p) => p.agents.publication.get(agentId), path: `${a}/publication` },
  publish: { call: (p) => p.agents.publish(agentId, { versionId: "v3", note: "go" }), path: `${a}/publication`, body: { versionId: "v3", note: "go" } },
  rollback: { call: (p) => p.agents.rollback(agentId, { versionId: "v1" }), path: `${a}/publication/rollback`, body: { versionId: "v1" } },
  listPublications: { call: (p) => p.agents.publications.list(agentId), path: `${a}/publications`, answer: page([]), result: { data: [], nextPageToken: null } },
  copyAgent: {
    call: (p) => p.agents.copy(agentId, { name: "Copia", fromVersionId: "v2", files: { include: true } }),
    path: `${a}/copies`,
    body: { name: "Copia", fromVersionId: "v2", files: { include: true } },
  },

  // --- evals ---
  listEvalProfiles: { call: (p) => p.evals.profiles.list(), path: "/v1/evals/profiles" },
  listEvalScenarios: { call: (p) => p.evals.scenarios.list(), path: "/v1/evals/scenarios" },
  createEvalScenario: { call: (p) => p.evals.scenarios.create({ scenario: scenarioContent }), path: "/v1/evals/scenarios", body: { scenario: scenarioContent } },
  addEvalScenarioVersion: {
    call: (p) => p.evals.scenarios.addVersion(scenarioId, { scenario: { ...scenarioContent, profileId: "general", title: "Changed" } }),
    path: `/v1/evals/scenarios/${enc(scenarioId)}/versions`,
    body: { scenario: { ...scenarioContent, profileId: "general", title: "Changed" } },
  },
  archiveEvalScenario: { call: (p) => p.evals.scenarios.archive(scenarioId), path: `/v1/evals/scenarios/${enc(scenarioId)}/archive` },
  listEvalSuites: { call: (p) => p.evals.suites.list(), path: "/v1/evals/suites" },
  createEvalSuite: { call: (p) => p.evals.suites.create({ name: "Checks", members: [{ scenarioId }] }), path: "/v1/evals/suites", body: { name: "Checks", members: [{ scenarioId }] } },
  updateEvalSuite: { call: (p) => p.evals.suites.update(suiteId, suiteBody), path: `/v1/evals/suites/${enc(suiteId)}`, body: suiteBody },
  listEvalRuns: {
    call: (p) => p.agents.evals.runs.list(agentId, { versionId: "v3", suiteId, pageToken: "token +/", limit: 4 }),
    path: `${evals}/runs`,
    query: { versionId: "v3", suiteId, pageToken: "token +/", limit: "4" },
    answer: page([]),
    result: { data: [], nextPageToken: null },
  },
  startEvalRun: {
    call: (p) => p.agents.evals.runs.start(agentId, { suiteId, versions: ["draft", "published", "v3"] }),
    path: `${evals}/runs`,
    body: { suiteId, versions: ["draft", "published", "v3"] },
  },
  estimateEvalRun: { call: (p) => p.agents.evals.runs.estimate(agentId, { suiteId, versions: ["v2", "v3"] }), path: `${evals}/runs/estimate`, body: { suiteId, versions: ["v2", "v3"] } },
  getEvalRun: { call: (p) => p.agents.evals.runs.get(agentId, launchId), path: `${evals}/runs/${enc(launchId)}` },
  getEvalTrial: {
    call: (p) => p.agents.evals.runs.trial(agentId, launchId, runId, trialId),
    path: `${evals}/runs/${enc(launchId)}/trials/${enc(runId)}/${enc(trialId)}`,
  },
  cancelEvalRun: { call: (p) => p.agents.evals.runs.cancel(agentId, launchId), path: `${evals}/runs/${enc(launchId)}/cancel` },
  compareEvalRuns: { call: (p) => p.agents.evals.compare(agentId, { suiteId, versions: ["v2", "v3"] }), path: `${evals}/compare`, query: { suiteId, versions: "v2,v3" } },
  getEvalOnPublish: { call: (p) => p.agents.evals.onPublish.get(agentId), path: `${evals}/on-publish` },
  setEvalOnPublish: { call: (p) => p.agents.evals.onPublish.set(agentId, { suiteIds: [] }), path: `${evals}/on-publish`, body: { suiteIds: [] } },

  // --- files ---
  listFiles: {
    call: (p) => p.files.list({ limit: 10, pageToken: "t +/", kind: "url", lifecycle: "available" }),
    path: "/v1/files",
    query: { limit: "10", pageToken: "t +/", kind: "url", lifecycle: "available" },
    answer: page([]),
    result: { data: [], nextPageToken: null },
  },
  createFile: {
    call: (p) => p.files.createUrl({ url: "https://example.com/precios", refresh: { intervalHours: 24 } }),
    path: "/v1/files",
    body: { type: "url", url: "https://example.com/precios", refresh: { intervalHours: 24 } },
    answer: ok(ACCEPTED, 202),
    result: ACCEPTED,
  },
  createUpload: {
    call: (p) => p.files.createFile({ data: new Uint8Array(1_048_577).fill(1), fileName: "manual.pdf", title: "Manual" }),
    path: "/v1/files/upload",
    body: { fileName: "manual.pdf", contentType: "application/pdf", byteSize: 1_048_577, title: "Manual" },
    answer: json(202, { status: "success", data: ACCEPTED, upload: null }),
    result: ACCEPTED,
  },
  getFile: {
    call: (p) => p.files.get(fileId, { include: ["affectedAgents", "content"], affectedLimit: 5 }),
    path: `/v1/files/${fileId}`,
    query: { include: "content,affectedAgents", affectedLimit: "5" },
  },
  patchFile: { call: (p) => p.files.update(fileId, { refresh: null }), path: `/v1/files/${fileId}`, body: { refresh: null } },
  deleteFile: { call: (p) => p.files.delete(fileId, { confirmationToken: "tok" }), path: `/v1/files/${fileId}`, body: { confirmationToken: "tok" } },
  getFileJob: { call: (p) => p.files.job(fileId, uploadId), path: `/v1/files/${fileId}/jobs/${uploadId}` },
  listAgentFiles: {
    call: (p) => p.agents.files.list(agentId, { state: "active", fileId, limit: 3, pageToken: "p" }),
    path: `${a}/files`,
    query: { state: "active", fileId, limit: "3", pageToken: "p" },
    answer: page([]),
    result: { data: [], nextPageToken: null },
  },
  getAgentFileJob: { call: (p) => p.agents.files.job(agentId, fileId, uploadId), path: `${a}/files/${fileId}/jobs/${uploadId}` },
  attachFile: { call: (p) => p.agents.files.connect(agentId, fileId), path: `${a}/files/${fileId}` },
  patchLink: { call: (p) => p.agents.files.setState(agentId, fileId, "active"), path: `${a}/files/${fileId}`, body: { state: "active" } },
  unlinkFile: { call: (p) => p.agents.files.disconnect(agentId, fileId), path: `${a}/files/${fileId}`, answer: noContent(), result: undefined },
  reprocessFile: { call: (p) => p.files.reprocess(fileId), path: `/v1/files/${fileId}/reprocess`, body: {} },
  suggestMetadata: { call: (p) => p.files.suggestMetadata(fileId, { fields: ["title"] }), path: `/v1/files/${fileId}/metadata/suggestion`, body: { fields: ["title"] } },

  // --- tools of an agent ---
  listAgentTools: { call: (p) => p.agents.tools.list(agentId), path: `${a}/tools` },
  listAvailableAgentTools: { call: (p) => p.agents.tools.available(agentId, { kind: "mcp" }), path: `${a}/tools/available`, query: { kind: "mcp" } },
  connectAgentTool: { call: (p) => p.agents.tools.connect(agentId, "tool 1", { state: "paused" }), path: `${a}/tools/tool%201`, body: { state: "paused" } },
  setAgentToolState: { call: (p) => p.agents.tools.setState(agentId, "tool 1", "active"), path: `${a}/tools/tool%201`, body: { state: "active" } },
  disconnectAgentTool: { call: (p) => p.agents.tools.disconnect(agentId, "tool 1"), path: `${a}/tools/tool%201`, answer: noContent(), result: undefined },

  // --- workspace tools ---
  listTools: {
    call: (p) => p.tools.list({ kind: "api", integrationId: "int 1" }),
    path: "/v1/tools",
    query: { kind: "api", integrationId: "int 1" },
    answer: ok([{ id: "t1" }]),
    result: [{ id: "t1" }],
  },
  getTool: { call: (p) => p.tools.get("tool 1"), path: "/v1/tools/tool%201", answer: ok({ id: "tool 1" }), result: { id: "tool 1" } },
  listApiTools: { call: (p) => p.tools.apis.list(), path: "/v1/tools/apis", answer: ok([{ id: "api1" }]), result: [{ id: "api1" }] },
  createApiTool: {
    call: (p) => p.tools.apis.create({ name: "Pedidos", description: "Busca un pedido por número" }),
    path: "/v1/tools/apis",
    body: { name: "Pedidos", description: "Busca un pedido por número" },
  },
  getApiTool: { call: (p) => p.tools.apis.get("api 1"), path: "/v1/tools/apis/api%201", answer: ok({ id: "api 1" }), result: { id: "api 1" } },
  updateApiTool: { call: (p) => p.tools.apis.update("api 1", { mapping: null }), path: "/v1/tools/apis/api%201", body: { mapping: null } },
  bindApiToolSecret: {
    call: (p) => p.tools.apis.bindSecret("api 1", { slot: "auth.token", secretId: "sec_1" }),
    path: "/v1/tools/apis/api%201/secrets",
    body: { slot: "auth.token", secretId: "sec_1" },
  },
  testApiTool: { call: (p) => p.tools.apis.test("api 1", { input: { order: "1001" } }), path: "/v1/tools/apis/api%201/test", body: { input: { order: "1001" } } },
  enableApiTool: { call: (p) => p.tools.apis.enable("api 1"), path: "/v1/tools/apis/api%201/enable" },
  pauseApiTool: { call: (p) => p.tools.apis.pause("api 1"), path: "/v1/tools/apis/api%201/pause" },
  cloneApiTool: { call: (p) => p.tools.apis.clone("api 1", { name: "Pedidos (copia)" }), path: "/v1/tools/apis/api%201/clone", body: { name: "Pedidos (copia)" } },
  deleteApiTool: { call: (p) => p.tools.apis.delete("api 1"), path: "/v1/tools/apis/api%201" },
  listMcpServers: { call: (p) => p.tools.mcp.list(), path: "/v1/tools/mcp", answer: ok([{ id: "m1" }]), result: [{ id: "m1" }] },
  createMcpServer: {
    call: (p) => p.tools.mcp.create({ name: "Docs", url: "https://mcp.example.com/mcp", auth: { type: "bearer" } }),
    path: "/v1/tools/mcp",
    body: { name: "Docs", url: "https://mcp.example.com/mcp", auth: { type: "bearer" } },
  },
  getMcpServer: { call: (p) => p.tools.mcp.get("mcp 1"), path: "/v1/tools/mcp/mcp%201", answer: ok({ id: "mcp 1" }), result: { id: "mcp 1" } },
  updateMcpServer: { call: (p) => p.tools.mcp.update("mcp 1", { description: "Docs" }), path: "/v1/tools/mcp/mcp%201", body: { description: "Docs" } },
  bindMcpServerSecret: {
    call: (p) => p.tools.mcp.bindSecret("mcp 1", { slot: "auth.token", secretId: "sec_1" }),
    path: "/v1/tools/mcp/mcp%201/secrets",
    body: { slot: "auth.token", secretId: "sec_1" },
  },
  testMcpServer: { call: (p) => p.tools.mcp.test("mcp 1"), path: "/v1/tools/mcp/mcp%201/test" },
  startMcpServerOAuth: { call: (p) => p.tools.mcp.startOAuth("mcp 1"), path: "/v1/tools/mcp/mcp%201/oauth/start" },
  syncMcpServerTools: { call: (p) => p.tools.mcp.syncTools("mcp 1", { tools: ["search"] }), path: "/v1/tools/mcp/mcp%201/tools/sync", body: { tools: ["search"] } },
  deleteMcpServer: { call: (p) => p.tools.mcp.delete("mcp 1"), path: "/v1/tools/mcp/mcp%201" },
  listDatabases: { call: (p) => p.tools.databases.list(), path: "/v1/tools/databases" },
  createDatabase: {
    call: (p) => p.tools.databases.create({ name: "store", connectionString: "postgres://readonly:synthetic-db-password@db.example.com/store" }),
    path: "/v1/tools/databases",
    body: { name: "store", connectionString: "postgres://readonly:synthetic-db-password@db.example.com/store" },
  },
  getDatabase: { call: (p) => p.tools.databases.get("db 1"), path: "/v1/tools/databases/db%201" },
  updateDatabase: { call: (p) => p.tools.databases.update("db 1", { passwordSecretId: null }), path: "/v1/tools/databases/db%201", body: { passwordSecretId: null } },
  deleteDatabase: { call: (p) => p.tools.databases.delete("db 1"), path: "/v1/tools/databases/db%201" },
  enableDatabase: { call: (p) => p.tools.databases.enable("db 1"), path: "/v1/tools/databases/db%201/enable" },
  pauseDatabase: { call: (p) => p.tools.databases.pause("db 1"), path: "/v1/tools/databases/db%201/pause" },
  testDatabase: { call: (p) => p.tools.databases.test("db 1"), path: "/v1/tools/databases/db%201/test" },
  getDatabaseSchema: { call: (p) => p.tools.databases.schema("db 1", { table: "sales.orders" }), path: "/v1/tools/databases/db%201/schema", query: { table: "sales.orders" } },
  queryDatabase: { call: (p) => p.tools.databases.query("db 1", { cursor: "cursor-1" }), path: "/v1/tools/databases/db%201/query", body: { cursor: "cursor-1" } },
  listFunctions: {
    call: (p) => p.tools.functions.list(),
    path: "/v1/tools/functions",
    answer: json(200, { status: "success", data: [{ id: "fn_1" }], limits: { functions: 20 }, usage: { functions: 1 } }),
    result: { items: [{ id: "fn_1" }], limits: { functions: 20 }, usage: { functions: 1 } },
  },
  createFunction: { call: (p) => p.tools.functions.create({ name: "consulta_rfc", description: "Consulta el RFC" }), path: "/v1/tools/functions", body: { name: "consulta_rfc", description: "Consulta el RFC" } },
  getFunctionsRuntime: { call: (p) => p.tools.functions.runtime(), path: "/v1/tools/functions/runtime" },
  getFunctionsUsage: { call: (p) => p.tools.functions.usage(), path: "/v1/tools/functions/usage" },
  listWorkspaceFunctionRuns: {
    call: (p) => p.tools.functions.runs({ limit: 5, pageToken: "c1" }),
    path: "/v1/tools/functions/runs",
    query: { limit: "5", pageToken: "c1" },
    answer: page([], "c2"),
    result: { data: [], nextPageToken: "c2" },
  },
  getFunction: { call: (p) => p.tools.functions.get("fn 1"), path: "/v1/tools/functions/fn%201" },
  updateFunction: { call: (p) => p.tools.functions.update("fn 1", { timeoutSeconds: 30 }), path: "/v1/tools/functions/fn%201", body: { timeoutSeconds: 30 } },
  deleteFunction: { call: (p) => p.tools.functions.delete("fn 1"), path: "/v1/tools/functions/fn%201" },
  verifyFunction: { call: (p) => p.tools.functions.verify("fn 1"), path: "/v1/tools/functions/fn%201/verify" },
  testFunction: { call: (p) => p.tools.functions.test("fn 1", { input: { rfc: "X" } }), path: "/v1/tools/functions/fn%201/test", body: { input: { rfc: "X" } } },
  publishFunction: { call: (p) => p.tools.functions.publish("fn 1", { notes: "v1" }), path: "/v1/tools/functions/fn%201/publish", body: { notes: "v1" } },
  rollbackFunction: { call: (p) => p.tools.functions.rollback("fn 1", 2), path: "/v1/tools/functions/fn%201/rollback", body: { version: 2 } },
  enableFunction: { call: (p) => p.tools.functions.enable("fn 1"), path: "/v1/tools/functions/fn%201/enable" },
  pauseFunction: { call: (p) => p.tools.functions.pause("fn 1"), path: "/v1/tools/functions/fn%201/pause" },
  listFunctionVersions: { call: (p) => p.tools.functions.versions("fn 1"), path: "/v1/tools/functions/fn%201/versions" },
  getFunctionVersion: { call: (p) => p.tools.functions.versions("fn 1", 3), path: "/v1/tools/functions/fn%201/versions/3" },
  runFunction: { call: (p) => p.tools.functions.run("fn 1", { input: { rfc: "X" } }), path: "/v1/tools/functions/fn%201/run", body: { input: { rfc: "X" } } },
  listFunctionRuns: {
    call: (p) => p.tools.functions.runs({ functionId: "fn 1" }),
    path: "/v1/tools/functions/fn%201/runs",
    answer: json(200, { status: "success", data: [] }),
    result: { data: [], nextPageToken: null },
  },
  bindFunctionSecret: { call: (p) => p.tools.functions.bindSecret("fn 1", { slot: "API_KEY", secretId: "sec_1" }), path: "/v1/tools/functions/fn%201/secrets", body: { slot: "API_KEY", secretId: "sec_1" } },
  unbindFunctionSecret: { call: (p) => p.tools.functions.unbindSecret("fn 1", "API_KEY"), path: "/v1/tools/functions/fn%201/secrets/API_KEY" },

  // --- secrets ---
  listSecrets: { call: (p) => p.secrets.list({ limit: 20, pageToken: "s2" }), path: "/v1/secrets", query: { limit: "20", pageToken: "s2" }, answer: page([]), result: { data: [], nextPageToken: null } },
  createSecret: {
    call: (p) => p.secrets.create({ name: "Pedidos", kind: "api_key", value: "synthetic-value" }),
    path: "/v1/secrets",
    body: { name: "Pedidos", kind: "api_key", value: "synthetic-value" },
  },
  getSecret: { call: (p) => p.secrets.get("sec 1"), path: "/v1/secrets/sec%201" },
  updateSecret: { call: (p) => p.secrets.update("sec 1", { expiresAt: null }), path: "/v1/secrets/sec%201", body: { expiresAt: null } },
  rotateSecret: { call: (p) => p.secrets.rotate("sec 1", "synthetic-value-2"), path: "/v1/secrets/sec%201/rotate", body: { value: "synthetic-value-2" } },
  revokeSecret: { call: (p) => p.secrets.revoke("sec 1"), path: "/v1/secrets/sec%201/revoke" },
  deleteSecret: { call: (p) => p.secrets.delete("sec 1"), path: "/v1/secrets/sec%201" },

  // --- AI providers ---
  listAiProviders: { call: (p) => p.aiProviders.list(), path: "/v1/ai-providers" },
  connectAiProvider: { call: (p) => p.aiProviders.connect("openai", { value: "synthetic-provider-key", fallback: "none" }), path: "/v1/ai-providers/openai", body: { value: "synthetic-provider-key", fallback: "none" } },
  verifyAiProvider: { call: (p) => p.aiProviders.verify("anthropic"), path: "/v1/ai-providers/anthropic/verify" },
  updateAiProvider: { call: (p) => p.aiProviders.update("google", { fallback: "platform" }), path: "/v1/ai-providers/google", body: { fallback: "platform" } },
  disconnectAiProvider: { call: (p) => p.aiProviders.disconnect("xai"), path: "/v1/ai-providers/xai" },

  // --- webhooks ---
  listWebhookEvents: { call: (p) => p.webhooks.events(), path: "/v1/webhooks/events" },
  listWebhooks: {
    call: (p) => p.webhooks.list(),
    path: "/v1/webhooks",
    answer: ok([{ ...WEBHOOK, workspaceId: "ws1" }]),
    result: [{ ...WEBHOOK, workspaceId: "ws1" }],
  },
  getWebhook: {
    call: (p) => p.webhooks.get("wh 1"),
    path: "/v1/webhooks/wh%201",
    answer: ok({ ...WEBHOOK, workspaceId: "ws1" }),
    result: { ...WEBHOOK, workspaceId: "ws1" },
  },
  createWebhook: {
    call: (p) => p.webhooks.create({ name: "CRM", url: "https://example.com/hook", events: ["message.created"] }),
    path: "/v1/webhooks",
    body: { name: "CRM", url: "https://example.com/hook", events: ["message.created"] },
  },
  updateWebhook: { call: (p) => p.webhooks.update("wh 1", { active: false }), path: "/v1/webhooks/wh%201", body: { active: false } },
  bindWebhookSecret: {
    call: (p) => p.webhooks.bindSecret("wh 1", { slot: "webhook.secret", secretId: "sec_1" }),
    path: "/v1/webhooks/wh%201/secrets",
    body: { slot: "webhook.secret", secretId: "sec_1" },
  },
  testWebhook: { call: (p) => p.webhooks.test("wh 1"), path: "/v1/webhooks/wh%201/test" },
  deleteWebhook: { call: (p) => p.webhooks.delete("wh 1"), path: "/v1/webhooks/wh%201" },

  // --- chat ---
  sendChat: {
    call: (p) =>
      p.chat.send({
        conversationId: "chat_1",
        agentId: "agent_2",
        message: "Hola",
        attachments: [{ url: "https://cdn.example.com/a.pdf", mimeType: "application/pdf" }],
        additionalInstructions: "Breve",
        client: { id: "c1", customFields: { plan: "pro" } },
        scheduleAt: new Date("2030-01-02T03:04:05.000Z"),
      }),
    path: "/v1/chat",
    body: {
      conversationId: "chat_1",
      agentId: "agent_2",
      message: "Hola",
      attachments: [{ url: "https://cdn.example.com/a.pdf", mimeType: "application/pdf" }],
      additionalInstructions: "Breve",
      client: { id: "c1", customFields: { plan: "pro" } },
      scheduleAt: "2030-01-02T03:04:05.000Z",
    },
    answer: json(202, { status: "success", message: "Chat turn scheduled", data: { status: "scheduled", marker: "sendChat" } }),
    result: { status: "scheduled", marker: "sendChat" },
  },
  listChats: {
    call: (p) => p.chat.list({ clientId: "c 1", agentId: "agent_2", limit: 20, pageToken: "token 1" }),
    path: "/v1/chat",
    query: { clientId: "c 1", agentId: "agent_2", limit: "20", pageToken: "token 1" },
    answer: page([{ id: "doc_1" }], "token 2"),
    result: { data: [{ id: "doc_1" }], nextPageToken: "token 2" },
  },
  getChat: {
    call: (p) => p.chat.get("chat/with space"),
    path: `/v1/chat/${enc("chat/with space")}`,
    answer: ok({ id: "doc_1", messages: [] }),
    result: { id: "doc_1", messages: [] },
  },

  // --- channels ---
  listChannels: { call: (p) => p.channels.list(), path: "/v1/channels", answer: ok([CHANNEL]), result: [CHANNEL] },
  connectChannel: {
    call: (p) => p.channels.connect({ type: "instagram", agentId: "agent_2", expiresInMinutes: 4320 }),
    path: "/v1/channels/connections",
    body: { type: "instagram", agentId: "agent_2", expiresInMinutes: 4320 },
  },
  listChannelConnections: {
    call: (p) => p.channels.connections.list({ status: "open", type: "whatsapp", limit: 10, pageToken: "chc_previous" }),
    path: "/v1/channels/connections",
    query: { status: "open", type: "whatsapp", limit: "10", pageToken: "chc_previous" },
    answer: page([{ id: "chc_1" }], "chc_next"),
    result: { data: [{ id: "chc_1" }], nextPageToken: "chc_next" },
  },
  getChannelConnection: { call: (p) => p.channels.connections.get(connectionId), path: `/v1/channels/connections/${enc(connectionId)}` },
  renewChannelConnectionLink: {
    call: (p) => p.channels.connections.renewLink(connectionId, { expiresInMinutes: 60 }),
    path: `/v1/channels/connections/${enc(connectionId)}/link`,
    body: { expiresInMinutes: 60 },
  },
  selectChannelAssets: {
    call: (p) => p.channels.connections.select(connectionId, ["page_1", "page_2"] as const),
    path: `/v1/channels/connections/${enc(connectionId)}/select`,
    body: { assets: ["page_1", "page_2"] },
  },
  cancelChannelConnection: { call: (p) => p.channels.connections.cancel(connectionId), path: `/v1/channels/connections/${enc(connectionId)}` },
  getChannel: { call: (p) => p.channels.get(channelId), path: `/v1/channels/${enc(channelId)}`, answer: ok(CHANNEL), result: CHANNEL },
  updateChannel: { call: (p) => p.channels.update(channelId, { defaultAgentId: null, name: "Tienda" }), path: `/v1/channels/${enc(channelId)}`, body: { defaultAgentId: null, name: "Tienda" } },
  disconnectChannel: { call: (p) => p.channels.disconnect(channelId), path: `/v1/channels/${enc(channelId)}/disconnect` },
  deleteChannel: { call: (p) => p.channels.delete(channelId), path: `/v1/channels/${enc(channelId)}` },

  // --- web chats (every answer in the envelope; the list is its data) ---
  listWebchats: { call: (p) => p.webchats.list(), path: "/v1/webchats", answer: ok([{ marker: "listWebchats" }]), result: [{ marker: "listWebchats" }] },
  createWebchat: {
    call: (p) => p.webchats.create({ name: "Soporte", agentId: "agent_2", mode: "embed", allowedDomains: ["example.com"], config: { appearance: { primary: "#00C577" } } }),
    path: "/v1/webchats",
    body: { name: "Soporte", agentId: "agent_2", mode: "embed", allowedDomains: ["example.com"], config: { appearance: { primary: "#00C577" } } },
  },
  getWebchat: { call: (p) => p.webchats.get(webchatId), path: `/v1/webchats/${enc(webchatId)}` },
  updateWebchat: {
    call: (p) => p.webchats.update(webchatId, { agentId: null, config: { content: { assistantImage: null }, enabled: false } }),
    path: `/v1/webchats/${enc(webchatId)}`,
    body: { agentId: null, config: { content: { assistantImage: null }, enabled: false } },
  },
  deleteWebchat: { call: (p) => p.webchats.delete(webchatId), path: `/v1/webchats/${enc(webchatId)}` },
  publishWebchat: { call: (p) => p.webchats.publish(webchatId), path: `/v1/webchats/${enc(webchatId)}/publish` },

  // --- clients (the list answers grouped by workspace, without the envelope; one contact answers in it) ---
  listClients: {
    call: (p) =>
      p.clients.list({
        limit: 2,
        pageToken: "t 1",
        sortBy: "creationDate",
        sortDirection: "desc",
        status: "blocked",
        tags: ["vip", "nuevo"],
        dateFilter: { type: "range", startDate: "2030-01-01", endDate: "2030-01-31" },
        email: "ana@example.com",
      }),
    path: "/v1/clients",
    query: {
      limit: "2",
      pageToken: "t 1",
      sortBy: "creationDate",
      sortDirection: "desc",
      status: "blocked",
      tags: "vip,nuevo",
      dateFilter: '{"type":"range","startDate":"2030-01-01","endDate":"2030-01-31"}',
      email: "ana@example.com",
    },
    answer: json(200, { workspaces: [{ id: "ws1", name: "Main", clients: [CLIENT], clientsCount: 1 }], nextPageToken: "t2" }),
    result: { data: [{ ...CLIENT, workspaceId: "ws1" }], nextPageToken: "t2" },
  },
  createClient: { call: (p) => p.clients.create({ phoneNumber: "5215512345678", name: "Ana", tags: ["vip"] }), path: "/v1/clients", body: { phoneNumber: "5215512345678", name: "Ana", tags: ["vip"] } },
  getClient: {
    call: (p) => p.clients.get(clientId),
    path: `/v1/clients/${enc(clientId)}`,
    answer: json(200, { status: "success", data: CLIENT }),
    result: CLIENT,
  },
  updateClient: {
    call: (p) => p.clients.update("+52 1/55", { customFields: { plan: "pro" }, status: "active" }),
    path: `/v1/clients/${enc("+52 1/55")}`,
    body: { customFields: { plan: "pro" }, status: "active" },
  },
  moderateClient: {
    call: (p) => p.clients.block(clientId, { reason: "abuse", resetStrikes: true }),
    path: `/v1/clients/${enc(clientId)}/moderation`,
    body: { status: "blocked", reason: "abuse", resetStrikes: true },
  },
  deleteClient: { call: (p) => p.clients.delete(clientId), path: `/v1/clients/${enc(clientId)}`, answer: json(200, { status: "success", message: "Client deleted" }), result: undefined },
  listClientConversations: {
    call: (p) => p.clients.conversations(clientId, { limit: 5, pageToken: "o:10", channelId: "wb-1", agentId: "agent_2" }),
    path: `/v1/clients/${enc(clientId)}/conversations`,
    query: { limit: "5", offset: "10", channelId: "wb-1", agentId: "agent_2" },
    answer: json(200, {
      clientId,
      workspaces: [{ id: "ws1", name: "Main", conversationsCount: 1, pagination: { limit: 5, offset: 10, hasMore: true }, conversations: [CONVERSATION] }],
    }),
    result: { data: [{ ...CONVERSATION, workspaceId: "ws1" }], nextPageToken: "o:15" },
  },
  searchClients: {
    call: (p) => p.clients.search({ query: "Ana", tags: ["vip"], whatsappStatus: "active", customFieldFilter: { fieldId: "f1", operator: "contains", value: "CDMX" }, page: 2, perPage: 50 }),
    path: "/v1/clients/search",
    body: { query: "Ana", tags: ["vip"], whatsappStatus: "active", customFieldFilter: { fieldId: "f1", operator: "contains", value: "CDMX" }, page: 2, perPage: 50 },
  },
  tagClients: {
    call: (p) => p.clients.tag({ operation: "remove", tags: ["vip"], searchId: "s1", topN: 10 }),
    path: "/v1/clients/tags",
    body: { operation: "remove", tags: ["vip"], searchId: "s1", topN: 10 },
  },
  listClientNotes: {
    call: (p) => p.clients.notes.list(clientId, { limit: 5 }),
    path: `/v1/clients/${enc(clientId)}/notes`,
    query: { limit: "5" },
  },
  addClientNote: {
    call: (p) => p.clients.notes.add(clientId, "Prefers a call after 6 pm"),
    path: `/v1/clients/${enc(clientId)}/notes`,
    body: { note: "Prefers a call after 6 pm" },
    answer: json(201, { status: "success", data: { marker: "addClientNote" } }),
    result: { marker: "addClientNote" },
  },

  // --- conversations ---
  listConversationsV2: {
    call: (p) =>
      p.conversations.list({ limit: 3, pageToken: "c1", channelId: "wb-1", platform: "email", sortBy: "createdAt", sortDirection: "asc", status: ["active", "spam"], operation: ["supervised"], tags: ["vip", "a b"], fields: ["status", "cases"], include: ["agents"] }),
    path: "/v2/conversations",
    query: { limit: "3", pageToken: "c1", channelId: "wb-1", platform: "email", sortBy: "createdAt", sortDirection: "asc", status: "active,spam", operation: "supervised", tags: "vip,a b", fields: "status,cases", include: "agents" },
    answer: json(200, { status: "success", data: [{ id: "c9", status: "active" }], nextPageToken: null, pagination: { limit: 3, returnedCount: 1, hasMore: false }, meta: { fields: ["id", "status"], include: ["agents"], requestId: "r" }, included: { agents: [] } }),
    result: { data: [{ id: "c9", status: "active" }], nextPageToken: null, pagination: { limit: 3, returnedCount: 1, hasMore: false }, meta: { fields: ["id", "status"], include: ["agents"], requestId: "r" }, included: { agents: [] } },
  },
  getConversationV2: {
    call: (p) => p.conversations.get(conversationId, { fields: ["topic"], include: ["channels"] }),
    path: `/v2/conversations/${enc(conversationId)}`,
    query: { fields: "topic", include: "channels" },
    answer: json(200, { status: "success", data: { id: "c9", topic: null }, meta: { fields: ["id", "topic"], include: ["channels"], requestId: "r" } }),
    result: { data: { id: "c9", topic: null }, meta: { fields: ["id", "topic"], include: ["channels"], requestId: "r" } },
  },
  listConversationMessagesV2: {
    call: (p) => p.conversations.messages.list(conversationId, { limit: 2, pageToken: "m1", sortDirection: "asc", fields: ["content"] }),
    path: `/v2/conversations/${enc(conversationId)}/messages`,
    query: { limit: "2", pageToken: "m1", sortDirection: "asc", fields: "content" },
    answer: json(200, { status: "success", data: [], nextPageToken: "m2", pagination: { limit: 2, returnedCount: 0, hasMore: true }, meta: { fields: ["id", "content"], include: [], requestId: "r" } }),
    result: { data: [], nextPageToken: "m2", pagination: { limit: 2, returnedCount: 0, hasMore: true }, meta: { fields: ["id", "content"], include: [], requestId: "r" } },
  },
  getConversationMessageV2: {
    call: (p) => p.conversations.messages.get(conversationId, "msg/1"),
    path: `/v2/conversations/${enc(conversationId)}/messages/msg%2F1`,
    query: {},
    answer: json(200, { status: "success", data: { id: "msg/1", role: "user" }, meta: { fields: ["id", "role"], include: [], requestId: "r" } }),
    result: { data: { id: "msg/1", role: "user" }, meta: { fields: ["id", "role"], include: [], requestId: "r" } },
  },
  searchConversationsV2: {
    call: (p) =>
      p.conversations.search({ query: "refund", semanticQueries: ["money back"], mode: "hybrid", kind: "chat", filters: { statuses: ["active"], tags: { any: ["vip"] }, assigneeIds: ["team"], dateField: "createdAt", from: "2030-01-01T00:00:00Z" }, ranking: { lexicalWeight: 0.7, semanticWeight: 0.3, rrfK: 60, semanticThreshold: 0.6 }, candidateLimit: 500, limit: 20, pageToken: "s1", fields: ["contactName", "snippet", "score"], include: ["agents"] }),
    path: "/v2/conversations/search",
    query: {},
    body: { query: "refund", semanticQueries: ["money back"], mode: "hybrid", kind: "chat", filters: { statuses: ["active"], tags: { any: ["vip"] }, assigneeIds: ["team"], dateField: "createdAt", from: "2030-01-01T00:00:00Z" }, ranking: { lexicalWeight: 0.7, semanticWeight: 0.3, rrfK: 60, semanticThreshold: 0.6 }, candidateLimit: 500, limit: 20, pageToken: "s1", fields: ["contactName", "snippet", "score"], include: ["agents"] },
    answer: json(200, { status: "success", data: [{ id: "c9", snippet: "a refund", score: 0.03 }], nextPageToken: "s2", pagination: { limit: 20, returnedCount: 1, hasMore: true }, meta: { fields: ["id", "contactName", "snippet", "score"], include: ["agents"], requestId: "r", search: { mode: "hybrid", totalRelation: "candidate_window", candidateWindow: 500, engines: { lexical: { status: "ok", candidates: 1, found: 1 }, semantic: { status: "ok", candidates: 1 } } } }, included: { agents: [] } }),
    result: { data: [{ id: "c9", snippet: "a refund", score: 0.03 }], nextPageToken: "s2", pagination: { limit: 20, returnedCount: 1, hasMore: true }, meta: { fields: ["id", "contactName", "snippet", "score"], include: ["agents"], requestId: "r", search: { mode: "hybrid", totalRelation: "candidate_window", candidateWindow: 500, engines: { lexical: { status: "ok", candidates: 1, found: 1 }, semantic: { status: "ok", candidates: 1 } } } }, included: { agents: [] } },
  },
  countConversationsV2: {
    call: (p) => p.conversations.counts({ contactId: "cli 1", channelId: "wb-1", agentId: "ag1", platform: "whatsapp", status: ["active", "finished"], operation: ["supervised"], tags: ["vip", "a b"], assigneeId: "u1", kind: "all", groupBy: ["operation", "agent"] }),
    path: "/v2/conversations/counts",
    query: { contactId: "cli 1", channelId: "wb-1", agentId: "ag1", platform: "whatsapp", status: "active,finished", operation: "supervised", tags: "vip,a b", assigneeId: "u1", kind: "all", groupBy: "operation,agent" },
    answer: json(200, { status: "success", data: { total: 3, totalRelation: "exact", byOperation: { supervised: 3 }, byAgent: { ag1: 3 } }, meta: { requestId: "r" } }),
    result: { data: { total: 3, totalRelation: "exact", byOperation: { supervised: 3 }, byAgent: { ag1: 3 } }, meta: { requestId: "r" } },
  },
  updateConversationV2: {
    call: (p) => p.conversations.update(conversationId, { topic: "Refund", title: "Order 1042" }, { fields: ["topic", "title"], include: ["assignees"], expectedVersion: "v_1" }),
    path: `/v2/conversations/${enc(conversationId)}`,
    query: { fields: "topic,title", include: "assignees" },
    body: { topic: "Refund", title: "Order 1042" },
    version: "v_1",
    answer: json(200, { status: "success", data: { id: "c9", topic: "Refund" }, included: { assignees: [] }, meta: { ...ACTION_META, action: "update", effects: { updatedFields: ["topic", "title"] } } }),
    result: { data: { id: "c9", topic: "Refund" }, included: { assignees: [] }, meta: { ...ACTION_META, action: "update", effects: { updatedFields: ["topic", "title"] } } },
  },
  setConversationTagsV2: { call: (p) => p.conversations.tags.set(conversationId, { tags: ["vip", "a b"] }, { expectedVersion: "v_1" }), path: `/v2/conversations/${enc(conversationId)}/tags`, body: { tags: ["vip", "a b"] }, version: "v_1", ...acted("tags") },
  patchConversationTagsV2: { call: (p) => p.conversations.tags.update(conversationId, { add: ["vip"], remove: ["lead"] }), path: `/v2/conversations/${enc(conversationId)}/tags`, body: { add: ["vip"], remove: ["lead"] }, ...acted("tags") },
  setConversationAssigneesV2: { call: (p) => p.conversations.assignees.set(conversationId, { assigneeIds: ["ana@example.com"], assignedToTeam: true }, { expectedVersion: "v_1" }), path: `/v2/conversations/${enc(conversationId)}/assignees`, body: { assigneeIds: ["ana@example.com"], assignedToTeam: true }, version: "v_1", ...acted("assignees") },
  patchConversationAssigneesV2: { call: (p) => p.conversations.assignees.update(conversationId, { add: ["luis@example.com"], assignedToTeam: false }), path: `/v2/conversations/${enc(conversationId)}/assignees`, body: { add: ["luis@example.com"], assignedToTeam: false }, ...acted("assignees") },
  pauseConversationV2: { call: (p) => p.conversations.pause(conversationId, { fields: ["operation"] }), path: `/v2/conversations/${enc(conversationId)}/pause`, query: { fields: "operation" }, ...acted("pause") },
  resumeConversationV2: { call: (p) => p.conversations.resume(conversationId, { instruction: "Offer the Monday appointment." }), path: `/v2/conversations/${enc(conversationId)}/resume`, body: { instruction: "Offer the Monday appointment." }, ...acted("resume") },
  waitConversationV2: { call: (p) => p.conversations.wait(conversationId, { instruction: "The refund was approved." }), path: `/v2/conversations/${enc(conversationId)}/wait`, body: { instruction: "The refund was approved." }, ...acted("wait") },
  finishConversationV2: { call: (p) => p.conversations.finish(conversationId), path: `/v2/conversations/${enc(conversationId)}/finish`, ...acted("finish") },
  archiveConversationV2: { call: (p) => p.conversations.archive(conversationId), path: `/v2/conversations/${enc(conversationId)}/archive`, ...acted("archive") },
  reopenConversationV2: { call: (p) => p.conversations.reopen(conversationId, { include: ["channels"] }), path: `/v2/conversations/${enc(conversationId)}/reopen`, query: { include: "channels" }, ...acted("reopen") },
  setConversationAgentV2: { call: (p) => p.conversations.setAgent(conversationId, "agent 2"), path: `/v2/conversations/${enc(conversationId)}/agent`, body: { agentId: "agent 2" }, ...acted("agent") },
  setConversationSpamV2: { call: (p) => p.conversations.setSpam(conversationId, { spam: true, blockContact: true }), path: `/v2/conversations/${enc(conversationId)}/spam`, body: { spam: true, blockContact: true }, ...acted("spam") },
  bulkConversationActionV2: {
    call: (p) => p.conversations.bulk({ action: "assignees", conversationIds: ["c1", "c2"], input: { mode: "replace", assigneeIds: ["ana@example.com"] } }),
    path: "/v2/conversations/bulk",
    body: { action: "assignees", conversationIds: ["c1", "c2"], input: { mode: "replace", assigneeIds: ["ana@example.com"] } },
    answer: json(200, { status: "success", data: { results: [{ id: "c1", ok: true, changed: true, effects: {} }, { id: "c2", ok: false, error: { code: "CONVERSATION_ARCHIVED", message: "Archived" } }] }, meta: { requestId: "r", action: "assignees", replayed: false } }),
    result: { data: { results: [{ id: "c1", ok: true, changed: true, effects: {} }, { id: "c2", ok: false, error: { code: "CONVERSATION_ARCHIVED", message: "Archived" } }] }, meta: { requestId: "r", action: "assignees", replayed: false } },
  },

  // --- escalations and cases ---
  listEscalations: { call: (p) => p.escalations.list({ ids: [escalationId, "e2"], includeArchived: true }), path: "/v1/escalations", query: { ids: `${escalationId},e2`, includeArchived: "true" } },
  createEscalation: { call: (p) => p.escalations.create({ name: "Facturación", description: "Cobros", prefix: "FAC" }), path: "/v1/escalations", body: { name: "Facturación", description: "Cobros", prefix: "FAC" } },
  getEscalation: { call: (p) => p.escalations.get(escalationId), path: escalation },
  updateEscalation: { call: (p) => p.escalations.update(escalationId, { defaultPriority: "urgent" }), path: escalation, body: { defaultPriority: "urgent" } },
  archiveEscalation: { call: (p) => p.escalations.archive(escalationId), path: `${escalation}/archive` },
  listCases: {
    call: (p) => p.cases.list({ status: "open", escalationId, contactId: "c1", conversationId: "conv1", threadId, assigneeId: "ana@example.com", priority: "high", limit: 10, pageToken: "e2" }),
    path: "/v1/cases",
    query: { status: "open", escalationId, contactId: "c1", conversationId: "conv1", threadId, assigneeId: "ana@example.com", priority: "high", limit: "10", pageToken: "e2" },
    answer: page([{ id: "e1" }], "e3"),
    result: { data: [{ id: "e1" }], nextPageToken: "e3" },
  },
  openCase: { call: (p) => p.cases.create({ escalationId, conversationId: "conv1", fields: { invoice: "A-1" } }), path: "/v1/cases", body: { escalationId, conversationId: "conv1", fields: { invoice: "A-1" } } },
  getCase: { call: (p) => p.cases.get(caseId), path: supportCase },
  updateCase: { call: (p) => p.cases.update(caseId, { priority: "urgent", fields: { invoice: null } }), path: supportCase, body: { priority: "urgent", fields: { invoice: null } } },
  acceptCase: { call: (p) => p.cases.accept(caseId, { userId: "ana@example.com", notifyCustomer: true }), path: `${supportCase}/accept`, body: { userId: "ana@example.com", notifyCustomer: true } },
  addCaseNote: { call: (p) => p.cases.addNote(caseId, { text: "Llamé" }), path: `${supportCase}/notes`, body: { text: "Llamé" } },
  closeCase: { call: (p) => p.cases.close(caseId, { reason: "discarded", note: "Duplicada", returnToAgent: true }), path: `${supportCase}/close`, body: { reason: "discarded", note: "Duplicada", returnToAgent: true } },
  listCaseEvents: { call: (p) => p.cases.listEvents(caseId), path: `${supportCase}/events` },
  listAgentEscalations: { call: (p) => p.agents.escalations.list(agentId), path: `${a}/escalations` },
  connectAgentEscalation: { call: (p) => p.agents.escalations.connect(agentId, escalationId, { enabled: false }), path: `${a}/escalations/${enc(escalationId)}`, body: { enabled: false } },
  disconnectAgentEscalation: { call: (p) => p.agents.escalations.disconnect(agentId, escalationId), path: `${a}/escalations/${enc(escalationId)}` },

  // --- messages ---
  sendMessage: {
    call: (p) => p.messages.send({ channelId: "wb-1", conversationId: "5215512345678", content: "Hola", delay: 60_000 }),
    path: "/v1/messages",
    body: { channelId: "wb-1", conversationId: "5215512345678", content: "Hola", delay: 60_000 },
  },
  sendTemplateMessage: {
    call: (p) => p.messages.sendTemplate({ channelId: "wb-1", conversationId: "5215512345678", template: { name: "aviso", params: ["1001"] }, responderAgentId: null }),
    path: "/v1/messages/template",
    body: { channelId: "wb-1", conversationId: "5215512345678", template: { name: "aviso", params: ["1001"] }, responderAgentId: null },
  },
  sendEmail: {
    call: (p) =>
      p.messages.sendEmail({
        channelId: "em-sales@example.com",
        to: "ana@example.com",
        subject: "Tu cotización",
        html: "<p>Hola</p>",
        attachments: [{ url: "https://example.com/c.pdf", filename: "c.pdf" }],
        agentId: "agent_2",
        client: { name: "Ana" },
        scheduleTime: "2030-01-15T16:00:00Z",
      }),
    path: "/v1/messages/email",
    body: {
      channelId: "em-sales@example.com",
      to: "ana@example.com",
      subject: "Tu cotización",
      html: "<p>Hola</p>",
      attachments: [{ url: "https://example.com/c.pdf", filename: "c.pdf" }],
      agentId: "agent_2",
      client: { name: "Ana" },
      scheduleTime: "2030-01-15T16:00:00Z",
    },
  },
  listScheduledMessages: {
    call: (p) => p.messages.scheduled.list({ status: ["scheduled", "failed"], kind: "template", campaignId: "cmp 1", from: "2030-01-01T00:00:00Z", to: "2030-02-01T00:00:00Z", limit: 10, pageToken: "s1" }),
    path: "/v1/messages/scheduled",
    query: { status: "scheduled,failed", kind: "template", campaignId: "cmp 1", from: "2030-01-01T00:00:00Z", to: "2030-02-01T00:00:00Z", limit: "10", pageToken: "s1" },
    answer: json(200, { messages: [{ messageId: "m1" }], count: 1, nextPageToken: "s2" }),
    result: { data: [{ messageId: "m1" }], nextPageToken: "s2" },
  },
  getScheduledMessage: { call: (p) => p.messages.scheduled.get(messageId), path: `/v1/messages/scheduled/${enc(messageId)}` },
  rescheduleMessage: { call: (p) => p.messages.scheduled.reschedule(messageId, { delay: 30_000 }), path: `/v1/messages/scheduled/${enc(messageId)}`, body: { delay: 30_000 } },
  cancelScheduledMessage: { call: (p) => p.messages.scheduled.cancel(messageId), path: `/v1/messages/scheduled/${enc(messageId)}` },

  // --- campaigns ---
  listCampaigns: {
    call: (p) => p.campaigns.list({ limit: 4, pageToken: "k1", sortBy: "title", sortDirection: "asc" }),
    path: "/v1/campaigns",
    query: { limit: "4", pageToken: "k1", sortBy: "title", sortDirection: "asc" },
    answer: page([CAMPAIGN], "k2"),
    result: { data: [CAMPAIGN], nextPageToken: "k2" },
  },
  createCampaign: { call: (p) => p.campaigns.create({ title: "Venta", category: "marketing", templateName: "venta" }), path: "/v1/campaigns", body: { title: "Venta", category: "marketing", templateName: "venta" } },
  getCampaign: {
    call: (p) => p.campaigns.get(campaignId),
    path: `/v1/campaigns/${enc(campaignId)}`,
    answer: ok(CAMPAIGN),
    result: CAMPAIGN,
  },
  updateCampaign: { call: (p) => p.campaigns.update(campaignId, { title: "Venta final" }), path: `/v1/campaigns/${enc(campaignId)}`, body: { title: "Venta final" } },
  deleteCampaign: { call: (p) => p.campaigns.delete(campaignId), path: `/v1/campaigns/${enc(campaignId)}` },
  getCampaignAudience: {
    call: (p) => p.campaigns.audience.get(campaignId, { limit: 500, pageToken: "a1", sortBy: "name", sortDirection: "desc" }),
    path: `/v1/campaigns/${enc(campaignId)}/audience`,
    query: { limit: "500", pageToken: "a1", sortBy: "name", sortDirection: "desc" },
    answer: page([{ id: "c1", phoneNumber: "5215512345678" }], null),
    result: { data: [{ id: "c1", phoneNumber: "5215512345678" }], nextPageToken: null },
  },
  addCampaignAudience: {
    call: (p) => p.campaigns.audience.add(campaignId, [{ phoneNumber: "5215512345678", name: "Ana" }]),
    path: `/v1/campaigns/${enc(campaignId)}/audience`,
    body: { clients: [{ phoneNumber: "5215512345678", name: "Ana" }] },
  },
  clearCampaignAudience: { call: (p) => p.campaigns.audience.clear(campaignId), path: `/v1/campaigns/${enc(campaignId)}/audience` },
  removeCampaignAudienceMember: {
    call: (p) => p.campaigns.audience.remove(campaignId, "+52 1"),
    path: `/v1/campaigns/${enc(campaignId)}/audience/${enc("+52 1")}`,
  },
  removeCampaignAudience: {
    call: (p) => p.campaigns.audience.removeMany(campaignId, { searchId: "s1", topN: 5 }),
    path: `/v1/campaigns/${enc(campaignId)}/audience/remove`,
    body: { searchId: "s1", topN: 5 },
  },
  previewCampaignSend: {
    call: (p) =>
      p.campaigns.previewSend(campaignId, { replyHandling: "agent", responderAgentId: "agent_2", senderChannelId: "wb-1", variables: ["client_firstname"], scheduledDates: ["2030-01-02T10:00:00Z"] }),
    path: `/v1/campaigns/${enc(campaignId)}/send/preview`,
    body: { replyHandling: "agent", responderAgentId: "agent_2", senderChannelId: "wb-1", variables: ["client_firstname"], scheduledDates: ["2030-01-02T10:00:00Z"] },
  },
  sendCampaign: {
    call: (p) => p.campaigns.send(campaignId, { confirmation: "tok-1", replyHandling: "none", senderChannelId: "wb-1", sendToProblematic: false }),
    path: `/v1/campaigns/${enc(campaignId)}/send`,
    body: { confirmation: "tok-1", replyHandling: "none", senderChannelId: "wb-1", sendToProblematic: false },
  },
  listCampaignGoals: {
    call: (p) => p.campaigns.goals.list(campaignId),
    path: `/v1/campaigns/${enc(campaignId)}/goals`,
    answer: ok({ goals: [{ id: "g1", name: "Asked for a quote", criteria: "Asks for a price", status: "active" }] }),
    result: [{ id: "g1", name: "Asked for a quote", criteria: "Asks for a price", status: "active" }],
  },
  createCampaignGoal: {
    call: (p) => p.campaigns.goals.create(campaignId, { name: "Asked for a quote", criteria: "Asks for a price" }),
    path: `/v1/campaigns/${enc(campaignId)}/goals`,
    body: { name: "Asked for a quote", criteria: "Asks for a price" },
  },
  updateCampaignGoal: {
    call: (p) => p.campaigns.goals.update(campaignId, "goal/1", { criteria: "Asks for a price or a quote" }),
    path: `/v1/campaigns/${enc(campaignId)}/goals/${enc("goal/1")}`,
    body: { criteria: "Asks for a price or a quote" },
  },
  getCampaignReport: {
    call: (p) => p.campaigns.report(campaignId, { startDate: "2026-11-01", endDate: "2026-11-30", include: ["metrics", "goals"] }),
    path: `/v1/campaigns/${enc(campaignId)}/report`,
    query: { startDate: "2026-11-01", endDate: "2026-11-30", include: "metrics,goals" },
  },
  getCampaignFunnel: {
    call: (p) => p.campaigns.funnel(campaignId, { runId: "run 1", limit: 3 }),
    path: `/v1/campaigns/${enc(campaignId)}/funnel`,
    query: { runId: "run 1", limit: "3" },
  },
  exportCampaignRun: {
    call: (p) => p.campaigns.runs.export(campaignId, "run/1"),
    path: `/v1/campaigns/${enc(campaignId)}/runs/${enc("run/1")}/export`,
  },

  // --- templates ---
  listWhatsAppTemplates: {
    call: (p) => p.whatsapp.templates.list({ status: ["APPROVED", "PAUSED"], category: "UTILITY", name: "pedido", channelId: "wb-1" }),
    path: "/v1/whatsapp/templates",
    query: { status: "APPROVED,PAUSED", category: "UTILITY", name: "pedido", channelId: "wb-1", limit: "100" },
    answer: json(200, { status: "success", data: [TEMPLATE] }),
    result: { templates: [TEMPLATE], warnings: [] },
  },
  getWhatsAppTemplate: {
    call: (p) => p.whatsapp.templates.get(templateName, { workspace: "ws2", language: "en_US", wabaId: "waba 1", channelId: "wb-1" }),
    path: `/v1/whatsapp/templates/${enc(templateName)}`,
    query: { workspace: "ws2", language: "en_US", wabaId: "waba 1", channelId: "wb-1" },
    answer: ok({ ...TEMPLATE, wabaId: "waba 1", languages: ["en_US", "es_MX"], workspaceId: "ws2" }),
    result: { ...TEMPLATE, wabaId: "waba 1", languages: ["en_US", "es_MX"], workspaceId: "ws2" },
  },
  getWhatsAppTemplateAnalytics: {
    call: (p) => p.whatsapp.templates.analytics(templateName, { language: "es_MX", wabaId: "waba_1", start: "2026-10-01", end: "2026-10-31" }),
    path: `/v1/whatsapp/templates/${enc(templateName)}/analytics`,
    query: { language: "es_MX", wabaId: "waba_1", start: "2026-10-01", end: "2026-10-31" },
  },
  createWhatsAppTemplate: {
    call: (p) => p.whatsapp.templates.create({ name: "aviso", language: "es_MX", category: "UTILITY", components: [{ type: "BODY", text: "Hola" }] }),
    path: "/v1/whatsapp/templates",
    body: { name: "aviso", language: "es_MX", category: "UTILITY", components: [{ type: "BODY", text: "Hola" }] },
    answer: ok(TEMPLATE_WRITE, 201),
    result: TEMPLATE_WRITE,
  },
  updateWhatsAppTemplate: {
    call: (p) => p.whatsapp.templates.update(templateName, { components: [{ type: "BODY", text: "Hola" }], category: "MARKETING" }),
    path: `/v1/whatsapp/templates/${enc(templateName)}`,
    body: { components: [{ type: "BODY", text: "Hola" }], category: "MARKETING" },
    answer: ok(TEMPLATE_WRITE),
    result: TEMPLATE_WRITE,
  },
  deleteWhatsAppTemplate: {
    call: (p) => p.whatsapp.templates.delete(templateName, { language: "es_MX", wabaId: "waba 1" }),
    path: `/v1/whatsapp/templates/${enc(templateName)}`,
    query: { language: "es_MX", wabaId: "waba 1" },
  },

  // --- tags and custom fields ---
  listTags: {
    call: (p) => p.tags.list(),
    path: "/v1/tags",
    answer: ok([{ id: "t1", name: "vip" }]),
    result: [{ id: "t1", name: "vip" }],
  },
  createTag: { call: (p) => p.tags.create({ name: "vip", automatic: true }), path: "/v1/tags", body: { name: "vip", automatic: true } },
  updateTag: { call: (p) => p.tags.update("tag 1", { criteria: "Compra" }), path: "/v1/tags/tag%201", body: { criteria: "Compra" } },
  deleteTag: { call: (p) => p.tags.delete("tag 1"), path: "/v1/tags/tag%201", answer: ok({ id: "tag 1", deleted: true }), result: { id: "tag 1", deleted: true } },
  listCustomFields: {
    call: (p) => p.customFields.list(),
    path: "/v1/custom-fields",
    answer: json(200, { status: "success", data: [{ id: "plan", name: "Plan" }], defaultFields: [{ id: "email", name: "Correo" }] }),
    result: { customFields: [{ id: "plan", name: "Plan" }], defaultFields: [{ id: "email", name: "Correo" }] },
  },
  createCustomField: {
    call: (p) => p.customFields.create({ name: "Plan", type: "select", options: [{ label: "Pro" }] }),
    path: "/v1/custom-fields",
    body: { name: "Plan", type: "select", options: [{ label: "Pro" }] },
  },
  updateCustomField: { call: (p) => p.customFields.update("plan 1", { overwritable: false }), path: "/v1/custom-fields/plan%201", body: { overwritable: false } },
  deleteCustomField: { call: (p) => p.customFields.delete("plan 1"), path: "/v1/custom-fields/plan%201" },

  // --- posts ---
  listPosts: {
    call: (p) => p.posts.list({ limit: 6, pageToken: "p1", channelId: "fb-1", platform: "facebook", startDate: "2030-01-01", endDate: "2030-01-31", sortDirection: "asc" }),
    path: "/v1/posts",
    query: { limit: "6", pageToken: "p1", channelId: "fb-1", platform: "facebook", startDate: "2030-01-01", endDate: "2030-01-31", sortDirection: "asc" },
    answer: page([POST], "p2"),
    result: { data: [POST], nextPageToken: "p2" },
  },
  getPost: { call: (p) => p.posts.get(postId), path: `/v1/posts/${enc(postId)}`, answer: ok(POST), result: POST },
  updatePost: { call: (p) => p.posts.update(postId, { agentId: null }), path: `/v1/posts/${enc(postId)}`, body: { agentId: null }, answer: ok(POST), result: POST },
  publishComment: {
    call: (p) => p.posts.comments.publish(postId, { message: "Gracias", clientToken: CLIENT_TOKEN }),
    path: `/v1/posts/${enc(postId)}/comments`,
    body: { message: "Gracias", clientToken: CLIENT_TOKEN },
  },
  moderateComment: { call: (p) => p.posts.comments.moderate(postId, "cm 1", "spam"), path: `/v1/posts/${enc(postId)}/comments/cm%201/moderation`, body: { action: "spam" } },
  listCommentThreads: {
    call: (p) =>
      p.posts.threads.list(postId, { limit: 7, pageToken: "h1", sortBy: "lastCommentAt", sortDirection: "desc", status: "open", needsReply: true, operation: "assistance", owner: "ana@example.com" }),
    path: `/v1/posts/${enc(postId)}/threads`,
    query: { limit: "7", pageToken: "h1", sortBy: "lastCommentAt", sortDirection: "desc", status: "open", needsReply: "true", operation: "assistance", owner: "ana@example.com" },
    answer: page([THREAD], null),
    result: { data: [THREAD], nextPageToken: null },
  },
  getCommentThread: { call: (p) => p.posts.threads.get(postId, threadId), path: thread, answer: ok(THREAD), result: THREAD },
  updateCommentThread: {
    call: (p) => p.posts.threads.update(postId, threadId, { operation: null, status: "resolved" }),
    path: thread,
    body: { operation: null, status: "resolved" },
    answer: ok(THREAD),
    result: THREAD,
  },
  replyToThread: {
    call: (p) => p.posts.threads.reply(postId, threadId, { message: "Hola", parentCommentId: "cm 2" }),
    path: `${thread}/replies`,
    body: { message: "Hola", parentCommentId: "cm 2" },
  },
  sendPrivateReply: {
    call: (p) => p.posts.threads.privateReply(postId, threadId, { message: "Te escribimos", publicNotice: "Te enviamos un mensaje" }),
    path: `${thread}/private-replies`,
    body: { message: "Te escribimos", publicNotice: "Te enviamos un mensaje" },
  },
  sendThreadToAgent: { call: (p) => p.posts.threads.sendToAgent(postId, threadId, { dryRun: true }), path: `${thread}/send-to-agent`, body: { dryRun: true } },

  // --- search ---
  searchConversations: {
    call: (p) =>
      p.search.conversations({ query: "reembolso", mode: "lexical", filters: { tags: { any: ["vip"] }, channelIds: "wb-1" }, limit: 20, pageToken: "p:2" }),
    path: "/v1/search/conversations",
    body: { query: "reembolso", mode: "lexical", filters: { tags: { any: ["vip"] }, channel_ids: "wb-1" }, page: 2, page_size: 20 },
    answer: json(200, SEARCH_ANSWER),
    result: {
      data: [{ conversationId: "c1" }],
      nextPageToken: "p:3",
      total: 41,
      totalIsExact: true,
      csv: null,
      warnings: [],
      meta: { ...SEARCH_META },
    },
  },

  // --- usage (one workspace's metrics in `data`) ---
  getUsageSummary: {
    call: (p) => p.usage.summary({ startDate: "2030-01-01T00:00:00-06:00", endDate: "2030-01-31T23:59:59-06:00" }),
    path: "/v1/usage/summary",
    query: { startDate: "2030-01-01T00:00:00-06:00", endDate: "2030-01-31T23:59:59-06:00" },
    answer: ok({ workspaceId: "ws1", messages: { total: 3 } }),
    result: { workspaceId: "ws1", messages: { total: 3 } },
  },
  getUsagePeriod: {
    call: (p) => p.usage.period(),
    path: "/v1/usage/period",
    answer: ok({ workspaceId: "ws1", plan: "pro" }),
    result: { workspaceId: "ws1", plan: "pro" },
  },
  getUsageMessages: {
    call: (p) => p.usage.messages({ startDate: "2030-01-01T00:00:00Z", groupBy: "country", mode: "full", universe: "billable" }),
    path: "/v1/usage/messages",
    query: { startDate: "2030-01-01T00:00:00Z", groupBy: "country", mode: "full", universe: "billable" },
    answer: ok({ workspaceId: "ws1", groupBy: "country", daily: [] }),
    result: { workspaceId: "ws1", groupBy: "country", daily: [] },
  },
  getUsageConversations: {
    call: (p) => p.usage.conversations({ breakdown: "tag" }),
    path: "/v1/usage/conversations",
    query: { breakdown: "tag" },
    answer: ok({ workspaceId: "ws1", breakdown: "tag", total: 4 }),
    result: { workspaceId: "ws1", breakdown: "tag", total: 4 },
  },
  getUsageActors: {
    call: (p) => p.usage.actors({ endDate: "2030-01-31T23:59:59Z", universe: "billable" }),
    path: "/v1/usage/actors",
    query: { endDate: "2030-01-31T23:59:59Z", universe: "billable" },
    answer: ok({ workspaceId: "ws1", byKind: [] }),
    result: { workspaceId: "ws1", byKind: [] },
  },
  queryUsage: {
    call: (p) => p.usage.query({ start: "2030-01-01", end: "2030-01-31", groupBy: ["day", "origin"], universe: "billable", filters: { origin: ["api", "agent"] } }),
    path: "/v1/usage/query",
    query: { start: "2030-01-01", end: "2030-01-31", groupBy: "day,origin", universe: "billable", origin: "api,agent" },
    answer: ok({ workspaceId: "ws1", rows: [], total: 0 }),
    result: { workspaceId: "ws1", rows: [], total: 0 },
  },
  getUsageCredentials: {
    call: (p) => p.usage.credentials({ start: "2030-01-01", end: "2030-01-31T23:59:59-06:00" }),
    path: "/v1/usage/credentials",
    query: { start: "2030-01-01", end: "2030-01-31T23:59:59-06:00" },
    answer: ok({ workspaceId: "ws1", restrictedTo: null, credentials: [] }),
    result: { workspaceId: "ws1", restrictedTo: null, credentials: [] },
  },

  // --- workspaces and docs ---
  listWorkspaces: {
    call: (p) => p.workspaces.list(),
    path: "/v1/workspaces",
    answer: json(200, { status: "success", data: [{ id: "ws1", name: "Main" }], active: "ws1", requires_workspace_argument: false, credential: { type: "apiKey" } }),
    result: { active: "ws1", requires_workspace_argument: false, credential: { type: "apiKey" }, workspaces: [{ id: "ws1", name: "Main" }] },
  },
  searchDocs: {
    call: (p) => p.docs.search("conectar WhatsApp", { limit: 3 }),
    path: "/v1/docs/search",
    query: { q: "conectar WhatsApp", limit: "3" },
    answer: ok([{ id: "guias/whatsapp" }]),
    result: [{ id: "guias/whatsapp" }],
  },
  getDoc: { call: (p) => p.docs.get("guias/whatsapp", { offset: 2000 }), path: `/v1/docs/${enc("guias/whatsapp")}`, query: { offset: "2000" } },
};

describe("every operation has a public method that sends exactly the contract", () => {
  it("covers all operations", () => {
    expect(Object.keys(cases).sort()).toEqual(Object.keys(operations).sort());
  });

  for (const [operationId, testCase] of Object.entries(cases) as Array<[OperationId, Case]>) {
    it(operationId, async () => {
      const spec = operations[operationId];
      const data = { marker: operationId };
      const { fetch, sent } = fakeFetch(testCase.answer ?? ok(data, spec.statuses[0]));
      const platic = new Platic({ apiKey: "pl_key_abc_secret", baseUrl: "https://api.example.test/", fetch });

      await expect(testCase.call(platic)).resolves.toEqual("result" in testCase ? testCase.result : data);

      expect(sent).toHaveLength(1);
      const request = sent[0]!;
      expect(request.method).toBe(spec.method);
      expect(request.url.origin + request.url.pathname).toBe(`https://api.example.test${testCase.path}`);
      expect(Object.fromEntries(request.url.searchParams)).toEqual(testCase.query ?? {});
      expect(request.headers.authorization).toBe("Bearer pl_key_abc_secret");
      expect(request.headers.accept).toBe("application/json");
      expect(request.headers["user-agent"]).toMatch(/^platic-sdk\/\d+\.\d+\.\d+/);
      expect(request.body).toEqual(testCase.body);
      expect(request.headers["content-type"]).toBe(testCase.body === undefined ? undefined : "application/json");
      expect(request.headers["if-match"]).toBeUndefined();
      if (policyOf(operationId).retry === "key") expect(request.headers["idempotency-key"]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
      else expect(request.headers["idempotency-key"]).toBeUndefined();
      expect(request.headers["if-resource-version"]).toBe(testCase.version);
      const known = new Set(["authorization", "accept", "user-agent", "content-type", "idempotency-key", "if-resource-version"]);
      expect(Object.keys(request.headers).filter((name) => !known.has(name))).toEqual([]);
    });
  }

  it("sends ?workspace= on every call when the client has a workspace", async () => {
    const { fetch, sent } = fakeFetch(page([]));
    const platic = new Platic({ apiKey: "pl_at_t_s", baseUrl: "https://api.example.test", workspace: "ws-2", fetch });
    await platic.agents.list();
    await platic.agents.versions.list("a1");
    await platic.agents.evals.runs.list("a1");
    await platic.files.list();
    await platic.agents.files.list("a1");
    await platic.secrets.list();
    expect(sent.map((r) => r.url.searchParams.get("workspace"))).toEqual(Array(6).fill("ws-2"));
  });

  it("the client has no generic request method: the resources are the way", () => {
    expect((new Platic({ apiKey: "k" }) as unknown as Record<string, unknown>).request).toBeUndefined();
  });
});
