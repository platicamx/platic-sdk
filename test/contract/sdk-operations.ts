import type { Platic } from "../../src/index.js";
import type { OperationId } from "../../src/core/operations.js";

/*
 * The SDK method and a minimal example for every HTTP operation. `npm run typecheck` checks the examples,
 * test/contract/sdk-operations.test.ts runs each one against a fake API, and scripts/sdk-operations.mjs writes them,
 * with the method and path of each operation, as the table of operations. Keep only `import type` here: the script
 * reads this file without the rest of the SDK.
 */

export interface SdkOperation {
  /** The method, from the client: `agents.draft.update`. */
  sdk: string;
  /** Minimal code that sends the operation; `platic` is a client. Its body is the example of the table. */
  example: (platic: Platic) => Promise<void>;
}

// One line per operation, so the table reads as a table.
// prettier-ignore
export const sdkOperations: Record<OperationId, SdkOperation> = {
  // Agents
  listAgents: { sdk: "agents.list", example: async (platic) => { await platic.agents.list(); } },
  createAgent: { sdk: "agents.create", example: async (platic) => { await platic.agents.create({ name: "Support", instructions: "Answer in Spanish." }); } },
  getAgent: { sdk: "agents.get", example: async (platic) => { await platic.agents.get("agent_123"); } },
  updateIdentity: { sdk: "agents.update", example: async (platic) => { await platic.agents.update("agent_123", { status: "inactive" }); } },
  deleteAgent: { sdk: "agents.delete", example: async (platic) => { await platic.agents.delete("agent_123"); } },
  listAgentTemplates: { sdk: "agentTemplates.list", example: async (platic) => { await platic.agentTemplates.list(); } },
  installAgentTemplate: { sdk: "agentTemplates.install", example: async (platic) => { await platic.agentTemplates.install("atencion-a-clientes"); } },
  getAgentTemplateSetup: { sdk: "agents.templateSetup.get", example: async (platic) => { await platic.agents.templateSetup.get("agent_123"); } },
  updateAgentTemplateSetup: { sdk: "agents.templateSetup.update", example: async (platic) => { await platic.agents.templateSetup.update("agent_123", { action: "complete" }); } },
  copyAgent: { sdk: "agents.copy", example: async (platic) => { await platic.agents.copy("agent_123", { name: "Support (copy)" }); } },
  publish: { sdk: "agents.publish", example: async (platic) => { await platic.agents.publish("agent_123"); } },
  rollback: { sdk: "agents.rollback", example: async (platic) => { await platic.agents.rollback("agent_123", { versionId: "v3" }); } },
  getDraft: { sdk: "agents.draft.get", example: async (platic) => { await platic.agents.draft.get("agent_123"); } },
  updateDraft: { sdk: "agents.draft.update", example: async (platic) => { await platic.agents.draft.update("agent_123", { instructions: "Answer in Spanish." }); } },
  replaceDraft: {
    sdk: "agents.draft.replace",
    example: async (platic) => {
      const { config } = await platic.agents.draft.get("agent_123");
      const { outOfServiceBehavior } = config.schedule;
      // An older config may read back `queue`, the former value: the API now takes `limited` in its place.
      const schedule = { ...config.schedule, outOfServiceBehavior: outOfServiceBehavior === "queue" ? "limited" : outOfServiceBehavior };
      await platic.agents.draft.replace("agent_123", { config: { ...config, schedule } });
    },
  },
  validateDraft: { sdk: "agents.draft.validate", example: async (platic) => { await platic.agents.draft.validate("agent_123", { instructions: "Answer in Spanish." }); } },
  restoreVersion: { sdk: "agents.draft.restore", example: async (platic) => { await platic.agents.draft.restore("agent_123", { versionId: "v3" }); } },
  createSubagent: {
    sdk: "agents.subagents.create",
    example: async (platic) => {
      await platic.agents.subagents.create("agent_123", {
        child: { name: "Billing", instructions: "Answer questions about invoices." },
        link: {
          alias: "billing",
          mode: "delegate",
          enabled: true,
          description: "Questions about invoices",
          delegationCriteria: "The customer asks about an invoice",
          completionCriteria: "The invoice question is answered",
          oneWayDelegation: false,
        },
      });
    },
  },
  setSubagentLink: {
    sdk: "agents.subagents.link",
    example: async (platic) => {
      await platic.agents.subagents.link("agent_123", "agent_456", {
        link: {
          alias: "billing",
          mode: "assist",
          enabled: true,
          description: "Questions about invoices",
          delegationCriteria: "The customer asks about an invoice",
          completionCriteria: "The invoice question is answered",
          oneWayDelegation: false,
        },
      });
    },
  },
  removeSubagentLink: { sdk: "agents.subagents.unlink", example: async (platic) => { await platic.agents.subagents.unlink("agent_123", "agent_456"); } },
  listVersions: { sdk: "agents.versions.list", example: async (platic) => { await platic.agents.versions.list("agent_123"); } },
  getVersion: { sdk: "agents.versions.get", example: async (platic) => { await platic.agents.versions.get("agent_123", "v3"); } },
  compareVersions: { sdk: "agents.versions.compare", example: async (platic) => { await platic.agents.versions.compare("agent_123", "v3", "v5"); } },
  getPublication: { sdk: "agents.publication.get", example: async (platic) => { await platic.agents.publication.get("agent_123"); } },
  listPublications: { sdk: "agents.publications.list", example: async (platic) => { await platic.agents.publications.list("agent_123"); } },

  // Files of an agent
  listAgentFiles: { sdk: "agents.files.list", example: async (platic) => { await platic.agents.files.list("agent_123"); } },
  attachFile: { sdk: "agents.files.connect", example: async (platic) => { await platic.agents.files.connect("agent_123", "file_123"); } },
  patchLink: { sdk: "agents.files.setState", example: async (platic) => { await platic.agents.files.setState("agent_123", "file_123", "paused"); } },
  unlinkFile: { sdk: "agents.files.disconnect", example: async (platic) => { await platic.agents.files.disconnect("agent_123", "file_123"); } },
  getAgentFileJob: { sdk: "agents.files.job", example: async (platic) => { await platic.agents.files.job("agent_123", "file_123", "upload_123"); } },

  // Tools of an agent
  listAgentTools: { sdk: "agents.tools.list", example: async (platic) => { await platic.agents.tools.list("agent_123"); } },
  listAvailableAgentTools: { sdk: "agents.tools.available", example: async (platic) => { await platic.agents.tools.available("agent_123"); } },
  connectAgentTool: { sdk: "agents.tools.connect", example: async (platic) => { await platic.agents.tools.connect("agent_123", "tool_123"); } },
  setAgentToolState: { sdk: "agents.tools.setState", example: async (platic) => { await platic.agents.tools.setState("agent_123", "tool_123", "paused"); } },
  disconnectAgentTool: { sdk: "agents.tools.disconnect", example: async (platic) => { await platic.agents.tools.disconnect("agent_123", "tool_123"); } },

  // Evaluations of an agent
  listEvalRuns: { sdk: "agents.evals.runs.list", example: async (platic) => { await platic.agents.evals.runs.list("agent_123"); } },
  startEvalRun: { sdk: "agents.evals.runs.start", example: async (platic) => { await platic.agents.evals.runs.start("agent_123", { suiteId: "suite_123", versions: ["draft"] }); } },
  estimateEvalRun: { sdk: "agents.evals.runs.estimate", example: async (platic) => { await platic.agents.evals.runs.estimate("agent_123", { suiteId: "suite_123", versions: ["draft"] }); } },
  getEvalRun: { sdk: "agents.evals.runs.get", example: async (platic) => { await platic.agents.evals.runs.get("agent_123", "launch_123"); } },
  getEvalTrial: { sdk: "agents.evals.runs.trial", example: async (platic) => { await platic.agents.evals.runs.trial("agent_123", "launch_123", "run_123", "trial_123"); } },
  cancelEvalRun: { sdk: "agents.evals.runs.cancel", example: async (platic) => { await platic.agents.evals.runs.cancel("agent_123", "launch_123"); } },
  compareEvalRuns: { sdk: "agents.evals.compare", example: async (platic) => { await platic.agents.evals.compare("agent_123", { suiteId: "suite_123", versions: ["v2", "v3"] }); } },
  getEvalOnPublish: { sdk: "agents.evals.onPublish.get", example: async (platic) => { await platic.agents.evals.onPublish.get("agent_123"); } },
  setEvalOnPublish: { sdk: "agents.evals.onPublish.set", example: async (platic) => { await platic.agents.evals.onPublish.set("agent_123", { suiteIds: ["suite_123"] }); } },

  // Evaluations of the workspace
  listEvalProfiles: { sdk: "evals.profiles.list", example: async (platic) => { await platic.evals.profiles.list(); } },
  listEvalScenarios: { sdk: "evals.scenarios.list", example: async (platic) => { await platic.evals.scenarios.list(); } },
  createEvalScenario: {
    sdk: "evals.scenarios.create",
    example: async (platic) => {
      await platic.evals.scenarios.create({
        scenario: {
          scenarioId: "greets",
          title: "Greets the customer",
          type: "script",
          user: { steps: ["Hola"] },
          expect: { checks: [{ kind: "message_contains", text: "Hola", role: "agent" }] },
        },
      });
    },
  },
  addEvalScenarioVersion: {
    sdk: "evals.scenarios.addVersion",
    example: async (platic) => {
      await platic.evals.scenarios.addVersion("greets", {
        scenario: {
          scenarioId: "greets",
          profileId: "general",
          title: "Greets the customer by name",
          type: "script",
          user: { steps: ["Hola, soy Ana"] },
          expect: { checks: [{ kind: "message_contains", text: "Ana", role: "agent" }] },
        },
      });
    },
  },
  archiveEvalScenario: { sdk: "evals.scenarios.archive", example: async (platic) => { await platic.evals.scenarios.archive("greets"); } },
  listEvalSuites: { sdk: "evals.suites.list", example: async (platic) => { await platic.evals.suites.list(); } },
  createEvalSuite: { sdk: "evals.suites.create", example: async (platic) => { await platic.evals.suites.create({ name: "Smoke", members: [{ scenarioId: "greets" }] }); } },
  updateEvalSuite: {
    sdk: "evals.suites.update",
    example: async (platic) => { await platic.evals.suites.update("suite_123", { name: "Smoke", members: [{ scenarioId: "greets" }], archived: false }); },
  },

  // Files
  listFiles: { sdk: "files.list", example: async (platic) => { await platic.files.list(); } },
  createFile: { sdk: "files.createText", example: async (platic) => { await platic.files.createText({ text: "We ship in five business days." }); } },
  createUpload: { sdk: "files.createFile", example: async (platic) => { await platic.files.createFile({ data: new Uint8Array(2_000_000), fileName: "catalog.pdf" }); } },
  getFile: { sdk: "files.get", example: async (platic) => { await platic.files.get("file_123"); } },
  patchFile: { sdk: "files.update", example: async (platic) => { await platic.files.update("file_123", { title: "Prices 2027" }); } },
  deleteFile: { sdk: "files.delete", example: async (platic) => { await platic.files.delete("file_123"); } },
  getFileJob: { sdk: "files.job", example: async (platic) => { await platic.files.job("file_123", "upload_123"); } },
  reprocessFile: { sdk: "files.reprocess", example: async (platic) => { await platic.files.reprocess("file_123"); } },
  suggestMetadata: { sdk: "files.suggestMetadata", example: async (platic) => { await platic.files.suggestMetadata("file_123"); } },

  // Tools
  listTools: { sdk: "tools.list", example: async (platic) => { await platic.tools.list(); } },
  getTool: { sdk: "tools.get", example: async (platic) => { await platic.tools.get("tool_123"); } },
  listApiTools: { sdk: "tools.apis.list", example: async (platic) => { await platic.tools.apis.list(); } },
  createApiTool: { sdk: "tools.apis.create", example: async (platic) => { await platic.tools.apis.create({ name: "order_status", description: "Looks up an order by its number." }); } },
  getApiTool: { sdk: "tools.apis.get", example: async (platic) => { await platic.tools.apis.get("api_123"); } },
  updateApiTool: { sdk: "tools.apis.update", example: async (platic) => { await platic.tools.apis.update("api_123", { description: "Looks up an order and its shipping status." }); } },
  bindApiToolSecret: { sdk: "tools.apis.bindSecret", example: async (platic) => { await platic.tools.apis.bindSecret("api_123", { slot: "auth.token", secretId: "secret_123" }); } },
  testApiTool: { sdk: "tools.apis.test", example: async (platic) => { await platic.tools.apis.test("api_123"); } },
  enableApiTool: { sdk: "tools.apis.enable", example: async (platic) => { await platic.tools.apis.enable("api_123"); } },
  pauseApiTool: { sdk: "tools.apis.pause", example: async (platic) => { await platic.tools.apis.pause("api_123"); } },
  cloneApiTool: { sdk: "tools.apis.clone", example: async (platic) => { await platic.tools.apis.clone("api_123"); } },
  deleteApiTool: { sdk: "tools.apis.delete", example: async (platic) => { await platic.tools.apis.delete("api_123"); } },
  listMcpServers: { sdk: "tools.mcp.list", example: async (platic) => { await platic.tools.mcp.list(); } },
  createMcpServer: { sdk: "tools.mcp.create", example: async (platic) => { await platic.tools.mcp.create({ name: "Docs", url: "https://mcp.example.com/mcp" }); } },
  getMcpServer: { sdk: "tools.mcp.get", example: async (platic) => { await platic.tools.mcp.get("mcp_123"); } },
  updateMcpServer: { sdk: "tools.mcp.update", example: async (platic) => { await platic.tools.mcp.update("mcp_123", { description: "Product documentation" }); } },
  bindMcpServerSecret: { sdk: "tools.mcp.bindSecret", example: async (platic) => { await platic.tools.mcp.bindSecret("mcp_123", { slot: "auth.token", secretId: "secret_123" }); } },
  testMcpServer: { sdk: "tools.mcp.test", example: async (platic) => { await platic.tools.mcp.test("mcp_123"); } },
  startMcpServerOAuth: { sdk: "tools.mcp.startOAuth", example: async (platic) => { await platic.tools.mcp.startOAuth("mcp_123"); } },
  syncMcpServerTools: { sdk: "tools.mcp.syncTools", example: async (platic) => { await platic.tools.mcp.syncTools("mcp_123", { tools: ["search_docs"] }); } },
  deleteMcpServer: { sdk: "tools.mcp.delete", example: async (platic) => { await platic.tools.mcp.delete("mcp_123"); } },
  listDatabases: { sdk: "tools.databases.list", example: async (platic) => { await platic.tools.databases.list(); } },
  createDatabase: { sdk: "tools.databases.create", example: async (platic) => { await platic.tools.databases.create({ name: "store", engine: "postgres", host: "db.example.com", database: "store", user: "readonly", password: "your-db-password" }); } },
  getDatabase: { sdk: "tools.databases.get", example: async (platic) => { await platic.tools.databases.get("db_123"); } },
  updateDatabase: { sdk: "tools.databases.update", example: async (platic) => { await platic.tools.databases.update("db_123", { hiddenColumns: ["customers.phone"] }); } },
  deleteDatabase: { sdk: "tools.databases.delete", example: async (platic) => { await platic.tools.databases.delete("db_123"); } },
  enableDatabase: { sdk: "tools.databases.enable", example: async (platic) => { await platic.tools.databases.enable("db_123"); } },
  pauseDatabase: { sdk: "tools.databases.pause", example: async (platic) => { await platic.tools.databases.pause("db_123"); } },
  testDatabase: { sdk: "tools.databases.test", example: async (platic) => { await platic.tools.databases.test("db_123"); } },
  getDatabaseSchema: { sdk: "tools.databases.schema", example: async (platic) => { await platic.tools.databases.schema("db_123", { table: "orders" }); } },
  queryDatabase: { sdk: "tools.databases.query", example: async (platic) => { await platic.tools.databases.query("db_123", { sql: "SELECT id, total FROM orders ORDER BY id" }); } },
  listFunctions: { sdk: "tools.functions.list", example: async (platic) => { await platic.tools.functions.list(); } },
  createFunction: { sdk: "tools.functions.create", example: async (platic) => { await platic.tools.functions.create({ name: "consulta_rfc", description: "Busca la razón social de un cliente por su RFC.", allowedDomains: ["api.example.com"] }); } },
  getFunctionsRuntime: { sdk: "tools.functions.runtime", example: async (platic) => { await platic.tools.functions.runtime(); } },
  getFunctionsUsage: { sdk: "tools.functions.usage", example: async (platic) => { await platic.tools.functions.usage(); } },
  listWorkspaceFunctionRuns: { sdk: "tools.functions.runs", example: async (platic) => { await platic.tools.functions.runs({ limit: 20 }); } },
  getFunction: { sdk: "tools.functions.get", example: async (platic) => { await platic.tools.functions.get("fn_123"); } },
  updateFunction: { sdk: "tools.functions.update", example: async (platic) => { await platic.tools.functions.update("fn_123", { timeoutSeconds: 30 }); } },
  deleteFunction: { sdk: "tools.functions.delete", example: async (platic) => { await platic.tools.functions.delete("fn_123"); } },
  verifyFunction: { sdk: "tools.functions.verify", example: async (platic) => { await platic.tools.functions.verify("fn_123"); } },
  testFunction: { sdk: "tools.functions.test", example: async (platic) => { await platic.tools.functions.test("fn_123", { input: { rfc: "XAXX010101000" } }); } },
  publishFunction: { sdk: "tools.functions.publish", example: async (platic) => { await platic.tools.functions.publish("fn_123", { notes: "First version" }); } },
  rollbackFunction: { sdk: "tools.functions.rollback", example: async (platic) => { await platic.tools.functions.rollback("fn_123", 1); } },
  enableFunction: { sdk: "tools.functions.enable", example: async (platic) => { await platic.tools.functions.enable("fn_123"); } },
  pauseFunction: { sdk: "tools.functions.pause", example: async (platic) => { await platic.tools.functions.pause("fn_123"); } },
  listFunctionVersions: { sdk: "tools.functions.versions", example: async (platic) => { await platic.tools.functions.versions("fn_123"); } },
  getFunctionVersion: { sdk: "tools.functions.versions", example: async (platic) => { await platic.tools.functions.versions("fn_123", 1); } },
  runFunction: { sdk: "tools.functions.run", example: async (platic) => { await platic.tools.functions.run("fn_123", { input: { rfc: "XAXX010101000" } }); } },
  listFunctionRuns: { sdk: "tools.functions.runs", example: async (platic) => { await platic.tools.functions.runs({ functionId: "fn_123" }); } },
  bindFunctionSecret: { sdk: "tools.functions.bindSecret", example: async (platic) => { await platic.tools.functions.bindSecret("fn_123", { slot: "API_KEY", secretId: "sec_123" }); } },

  unbindFunctionSecret: { sdk: "tools.functions.unbindSecret", example: async (platic) => { await platic.tools.functions.unbindSecret("fn_123", "API_KEY"); } },

  // Secrets
  listSecrets: { sdk: "secrets.list", example: async (platic) => { await platic.secrets.list(); } },
  createSecret: { sdk: "secrets.create", example: async (platic) => { await platic.secrets.create({ name: "Orders API", kind: "api_key", value: "your-api-key" }); } },
  getSecret: { sdk: "secrets.get", example: async (platic) => { await platic.secrets.get("secret_123"); } },
  updateSecret: { sdk: "secrets.update", example: async (platic) => { await platic.secrets.update("secret_123", { name: "Orders API (production)" }); } },
  rotateSecret: { sdk: "secrets.rotate", example: async (platic) => { await platic.secrets.rotate("secret_123", "your-new-api-key"); } },
  revokeSecret: { sdk: "secrets.revoke", example: async (platic) => { await platic.secrets.revoke("secret_123"); } },
  deleteSecret: { sdk: "secrets.delete", example: async (platic) => { await platic.secrets.delete("secret_123"); } },

  // AI providers
  listAiProviders: { sdk: "aiProviders.list", example: async (platic) => { await platic.aiProviders.list(); } },
  connectAiProvider: { sdk: "aiProviders.connect", example: async (platic) => { await platic.aiProviders.connect("openai", { value: "your-openai-key" }); } },
  verifyAiProvider: { sdk: "aiProviders.verify", example: async (platic) => { await platic.aiProviders.verify("openai"); } },
  updateAiProvider: { sdk: "aiProviders.update", example: async (platic) => { await platic.aiProviders.update("openai", { fallback: "none" }); } },
  disconnectAiProvider: { sdk: "aiProviders.disconnect", example: async (platic) => { await platic.aiProviders.disconnect("openai"); } },

  // Webhooks
  listWebhookEvents: { sdk: "webhooks.events", example: async (platic) => { await platic.webhooks.events(); } },
  listWebhooks: { sdk: "webhooks.list", example: async (platic) => { await platic.webhooks.list(); } },
  getWebhook: { sdk: "webhooks.get", example: async (platic) => { await platic.webhooks.get("webhook_123"); } },
  createWebhook: {
    sdk: "webhooks.create",
    example: async (platic) => { await platic.webhooks.create({ name: "CRM", url: "https://example.com/hooks/platica", events: ["message.created"] }); },
  },
  updateWebhook: { sdk: "webhooks.update", example: async (platic) => { await platic.webhooks.update("webhook_123", { active: false }); } },
  bindWebhookSecret: { sdk: "webhooks.bindSecret", example: async (platic) => { await platic.webhooks.bindSecret("webhook_123", { slot: "webhook.secret", secretId: "secret_123" }); } },
  testWebhook: { sdk: "webhooks.test", example: async (platic) => { await platic.webhooks.test("webhook_123"); } },
  deleteWebhook: { sdk: "webhooks.delete", example: async (platic) => { await platic.webhooks.delete("webhook_123"); } },

  // Chat
  sendChat: { sdk: "chat.send", example: async (platic) => { await platic.chat.send({ agentId: "agent_123", message: "Which plan fits a team of 25?" }); } },
  listChats: { sdk: "chat.list", example: async (platic) => { await platic.chat.list({ clientId: "client_123" }); } },
  getChat: { sdk: "chat.get", example: async (platic) => { await platic.chat.get("chat_123"); } },

  // Channels
  listChannels: { sdk: "channels.list", example: async (platic) => { await platic.channels.list(); } },
  connectChannel: { sdk: "channels.connect", example: async (platic) => { await platic.channels.connect({ type: "messenger", agentId: "agent_123" }); } },
  listChannelConnections: { sdk: "channels.connections.list", example: async (platic) => { await platic.channels.connections.list({ status: "open" }); } },
  getChannelConnection: { sdk: "channels.connections.get", example: async (platic) => { await platic.channels.connections.get("connection_123"); } },
  renewChannelConnectionLink: { sdk: "channels.connections.renewLink", example: async (platic) => { await platic.channels.connections.renewLink("connection_123", { expiresInMinutes: 4320 }); } },
  selectChannelAssets: { sdk: "channels.connections.select", example: async (platic) => { await platic.channels.connections.select("connection_123", ["page_123"]); } },
  cancelChannelConnection: { sdk: "channels.connections.cancel", example: async (platic) => { await platic.channels.connections.cancel("connection_123"); } },
  getChannel: { sdk: "channels.get", example: async (platic) => { await platic.channels.get("channel_123"); } },
  updateChannel: { sdk: "channels.update", example: async (platic) => { await platic.channels.update("channel_123", { defaultAgentId: "agent_123" }); } },
  disconnectChannel: { sdk: "channels.disconnect", example: async (platic) => { await platic.channels.disconnect("channel_123"); } },
  deleteChannel: { sdk: "channels.delete", example: async (platic) => { await platic.channels.delete("channel_123"); } },

  // Web chats
  listWebchats: { sdk: "webchats.list", example: async (platic) => { await platic.webchats.list(); } },
  createWebchat: { sdk: "webchats.create", example: async (platic) => { await platic.webchats.create({ name: "Support", agentId: "agent_123", allowedDomains: ["example.com"] }); } },
  getWebchat: { sdk: "webchats.get", example: async (platic) => { await platic.webchats.get("webchat_123"); } },
  updateWebchat: { sdk: "webchats.update", example: async (platic) => { await platic.webchats.update("webchat_123", { config: { content: { welcomeTitle: "How can we help?" } } }); } },
  deleteWebchat: { sdk: "webchats.delete", example: async (platic) => { await platic.webchats.delete("webchat_123"); } },
  publishWebchat: { sdk: "webchats.publish", example: async (platic) => { await platic.webchats.publish("webchat_123"); } },

  // Clients
  listClients: { sdk: "clients.list", example: async (platic) => { await platic.clients.list({ status: "active" }); } },
  createClient: { sdk: "clients.create", example: async (platic) => { await platic.clients.create({ phoneNumber: "5215512345678", name: "Ana López" }); } },
  getClient: { sdk: "clients.get", example: async (platic) => { await platic.clients.get("5215512345678"); } },
  updateClient: { sdk: "clients.update", example: async (platic) => { await platic.clients.update("5215512345678", { tags: ["vip"] }); } },
  moderateClient: { sdk: "clients.block", example: async (platic) => { await platic.clients.block("client_123", { reason: "Abusive messages" }); } },
  deleteClient: { sdk: "clients.delete", example: async (platic) => { await platic.clients.delete("client_123"); } },
  listClientConversations: { sdk: "clients.conversations", example: async (platic) => { await platic.clients.conversations("client_123", { limit: 20 }); } },
  searchClients: { sdk: "clients.search", example: async (platic) => { await platic.clients.search({ query: "Ana", tags: ["vip"] }); } },
  tagClients: { sdk: "clients.tag", example: async (platic) => { await platic.clients.tag({ tags: ["spring_sale"], searchId: "search_123" }); } },
  listClientNotes: { sdk: "clients.notes.list", example: async (platic) => { await platic.clients.notes.list("client_123"); } },
  addClientNote: { sdk: "clients.notes.add", example: async (platic) => { await platic.clients.notes.add("client_123", "Prefers a call after 6 pm."); } },

  // Conversations
  listConversationsV2: { sdk: "conversations.list", example: async (platic) => { await platic.conversations.list({ channelId: "wb-123", status: ["active"] }); } },
  getConversationV2: { sdk: "conversations.get", example: async (platic) => { await platic.conversations.get("conversation_123", { include: ["assignees"] }); } },
  listConversationMessagesV2: { sdk: "conversations.messages.list", example: async (platic) => { await platic.conversations.messages.list("conversation_123", { limit: 20 }); } },
  getConversationMessageV2: { sdk: "conversations.messages.get", example: async (platic) => { await platic.conversations.messages.get("conversation_123", "message_123"); } },
  searchConversationsV2: { sdk: "conversations.search", example: async (platic) => { await platic.conversations.search({ query: "refund", filters: { statuses: ["active"] } }); } },
  countConversationsV2: { sdk: "conversations.counts", example: async (platic) => { await platic.conversations.counts({ groupBy: ["operation", "status"] }); } },
  updateConversationV2: { sdk: "conversations.update", example: async (platic) => { await platic.conversations.update("conversation_123", { topic: "Refund for order 1042" }); } },
  setConversationTagsV2: { sdk: "conversations.tags.set", example: async (platic) => { await platic.conversations.tags.set("conversation_123", { tags: ["vip"] }); } },
  patchConversationTagsV2: { sdk: "conversations.tags.update", example: async (platic) => { await platic.conversations.tags.update("conversation_123", { add: ["vip"], remove: ["new-lead"] }); } },
  setConversationAssigneesV2: { sdk: "conversations.assignees.set", example: async (platic) => { await platic.conversations.assignees.set("conversation_123", { assigneeIds: ["ana@example.com"] }); } },
  patchConversationAssigneesV2: { sdk: "conversations.assignees.update", example: async (platic) => { await platic.conversations.assignees.update("conversation_123", { add: ["luis@example.com"] }); } },
  pauseConversationV2: { sdk: "conversations.pause", example: async (platic) => { await platic.conversations.pause("conversation_123"); } },
  resumeConversationV2: { sdk: "conversations.resume", example: async (platic) => { await platic.conversations.resume("conversation_123", { instruction: "Offer the Monday appointment." }); } },
  waitConversationV2: { sdk: "conversations.wait", example: async (platic) => { await platic.conversations.wait("conversation_123", { instruction: "The refund was approved; confirm it if they ask." }); } },
  finishConversationV2: { sdk: "conversations.finish", example: async (platic) => { await platic.conversations.finish("conversation_123"); } },
  archiveConversationV2: { sdk: "conversations.archive", example: async (platic) => { await platic.conversations.archive("conversation_123"); } },
  reopenConversationV2: { sdk: "conversations.reopen", example: async (platic) => { await platic.conversations.reopen("conversation_123"); } },
  setConversationAgentV2: { sdk: "conversations.setAgent", example: async (platic) => { await platic.conversations.setAgent("conversation_123", "agent_123"); } },
  setConversationSpamV2: { sdk: "conversations.setSpam", example: async (platic) => { await platic.conversations.setSpam("conversation_123", { spam: true, blockContact: false }); } },
  bulkConversationActionV2: { sdk: "conversations.bulk", example: async (platic) => { await platic.conversations.bulk({ action: "archive", conversationIds: ["conversation_123", "conversation_456"] }); } },

  // Escalations and cases
  listEscalations: { sdk: "escalations.list", example: async (platic) => { await platic.escalations.list(); } },
  createEscalation: { sdk: "escalations.create", example: async (platic) => { await platic.escalations.create({ name: "Billing", description: "The customer disputes a charge", prefix: "BIL" }); } },
  getEscalation: { sdk: "escalations.get", example: async (platic) => { await platic.escalations.get("escalation_123"); } },
  updateEscalation: { sdk: "escalations.update", example: async (platic) => { await platic.escalations.update("escalation_123", { defaultPriority: "high" }); } },
  archiveEscalation: { sdk: "escalations.archive", example: async (platic) => { await platic.escalations.archive("escalation_123"); } },
  listCases: { sdk: "cases.list", example: async (platic) => { await platic.cases.list({ status: "open" }); } },
  openCase: { sdk: "cases.create", example: async (platic) => { await platic.cases.create({ escalationId: "escalation_123", conversationId: "conversation_123", fields: { invoice: "A-1043" } }); } },
  getCase: { sdk: "cases.get", example: async (platic) => { await platic.cases.get("case_123"); } },
  updateCase: { sdk: "cases.update", example: async (platic) => { await platic.cases.update("case_123", { priority: "urgent" }); } },
  acceptCase: { sdk: "cases.accept", example: async (platic) => { await platic.cases.accept("case_123", { userId: "ana@example.com", notifyCustomer: true }); } },
  addCaseNote: { sdk: "cases.addNote", example: async (platic) => { await platic.cases.addNote("case_123", { text: "Called the customer" }); } },
  closeCase: { sdk: "cases.close", example: async (platic) => { await platic.cases.close("case_123", { reason: "resolved", returnToAgent: true }); } },
  listCaseEvents: { sdk: "cases.listEvents", example: async (platic) => { await platic.cases.listEvents("case_123"); } },
  listAgentEscalations: { sdk: "agents.escalations.list", example: async (platic) => { await platic.agents.escalations.list("agent_123"); } },
  connectAgentEscalation: { sdk: "agents.escalations.connect", example: async (platic) => { await platic.agents.escalations.connect("agent_123", "escalation_123"); } },
  disconnectAgentEscalation: { sdk: "agents.escalations.disconnect", example: async (platic) => { await platic.agents.escalations.disconnect("agent_123", "escalation_123"); } },

  // Messages
  sendMessage: {
    sdk: "messages.send",
    example: async (platic) => {
      await platic.messages.send({ channelId: "wb-123", conversationId: "5215512345678", content: "Your order is on its way." });
    },
  },
  sendTemplateMessage: {
    sdk: "messages.sendTemplate",
    example: async (platic) => {
      await platic.messages.sendTemplate({ channelId: "wb-123", conversationId: "5215512345678", template: { name: "order_update", params: ["1001"] } });
    },
  },
  sendEmail: {
    sdk: "messages.sendEmail",
    example: async (platic) => {
      await platic.messages.sendEmail({ channelId: "em-sales@example.com", to: "ana@example.com", subject: "Your quote", text: "Hi Ana, here is your quote." });
    },
  },
  listScheduledMessages: { sdk: "messages.scheduled.list", example: async (platic) => { await platic.messages.scheduled.list({ status: ["failed"] }); } },
  getScheduledMessage: { sdk: "messages.scheduled.get", example: async (platic) => { await platic.messages.scheduled.get("message_123"); } },
  rescheduleMessage: { sdk: "messages.scheduled.reschedule", example: async (platic) => { await platic.messages.scheduled.reschedule("message_123", { scheduleTime: "2030-01-15T16:00:00Z" }); } },
  cancelScheduledMessage: { sdk: "messages.scheduled.cancel", example: async (platic) => { await platic.messages.scheduled.cancel("message_123"); } },

  // Campaigns
  listCampaigns: { sdk: "campaigns.list", example: async (platic) => { await platic.campaigns.list(); } },
  createCampaign: { sdk: "campaigns.create", example: async (platic) => { await platic.campaigns.create({ title: "Spring sale", category: "marketing", templateName: "spring_sale" }); } },
  getCampaign: { sdk: "campaigns.get", example: async (platic) => { await platic.campaigns.get("campaign_123"); } },
  updateCampaign: { sdk: "campaigns.update", example: async (platic) => { await platic.campaigns.update("campaign_123", { title: "Spring sale (final)" }); } },
  deleteCampaign: { sdk: "campaigns.delete", example: async (platic) => { await platic.campaigns.delete("campaign_123"); } },
  getCampaignAudience: { sdk: "campaigns.audience.get", example: async (platic) => { await platic.campaigns.audience.get("campaign_123"); } },
  addCampaignAudience: { sdk: "campaigns.audience.add", example: async (platic) => { await platic.campaigns.audience.add("campaign_123", [{ phoneNumber: "5215512345678", name: "Ana López" }]); } },
  clearCampaignAudience: { sdk: "campaigns.audience.clear", example: async (platic) => { await platic.campaigns.audience.clear("campaign_123"); } },
  removeCampaignAudienceMember: { sdk: "campaigns.audience.remove", example: async (platic) => { await platic.campaigns.audience.remove("campaign_123", "5215512345678"); } },
  removeCampaignAudience: { sdk: "campaigns.audience.removeMany", example: async (platic) => { await platic.campaigns.audience.removeMany("campaign_123", { phoneNumbers: ["5215512345678"] }); } },
  previewCampaignSend: {
    sdk: "campaigns.previewSend",
    example: async (platic) => {
      await platic.campaigns.previewSend("campaign_123", { replyHandling: "agent", responderAgentId: "agent_123", senderChannelId: "wb-123", variables: ["client_firstname"] });
    },
  },
  sendCampaign: {
    sdk: "campaigns.send",
    example: async (platic) => {
      const preview = await platic.campaigns.previewSend("campaign_123", { replyHandling: "none", senderChannelId: "wb-123" });
      if (preview.confirmation) await platic.campaigns.send("campaign_123", { replyHandling: "none", senderChannelId: "wb-123", confirmation: preview.confirmation });
    },
  },
  listCampaignGoals: { sdk: "campaigns.goals.list", example: async (platic) => { await platic.campaigns.goals.list("campaign_123"); } },
  createCampaignGoal: {
    sdk: "campaigns.goals.create",
    example: async (platic) => { await platic.campaigns.goals.create("campaign_123", { name: "Asked for a quote", criteria: "The customer asks for a price." }); },
  },
  updateCampaignGoal: {
    sdk: "campaigns.goals.update",
    example: async (platic) => { await platic.campaigns.goals.update("campaign_123", "goal_123", { criteria: "The customer asks for a price or a quote." }); },
  },
  getCampaignReport: { sdk: "campaigns.report", example: async (platic) => { await platic.campaigns.report("campaign_123", { startDate: "2026-11-01", endDate: "2026-11-30" }); } },
  getCampaignFunnel: { sdk: "campaigns.funnel", example: async (platic) => { await platic.campaigns.funnel("campaign_123"); } },
  exportCampaignRun: { sdk: "campaigns.runs.export", example: async (platic) => { await platic.campaigns.runs.export("campaign_123", "run_123"); } },

  // Templates
  listWhatsAppTemplates: { sdk: "whatsapp.templates.list", example: async (platic) => { await platic.whatsapp.templates.list(); } },
  getWhatsAppTemplate: { sdk: "whatsapp.templates.get", example: async (platic) => { await platic.whatsapp.templates.get("order_update"); } },
  getWhatsAppTemplateAnalytics: { sdk: "whatsapp.templates.analytics", example: async (platic) => { await platic.whatsapp.templates.analytics("order_update", { days: 7 }); } },
  createWhatsAppTemplate: {
    sdk: "whatsapp.templates.create",
    example: async (platic) => {
      await platic.whatsapp.templates.create({
        name: "order_update",
        language: "es_MX",
        category: "UTILITY",
        components: [{ type: "BODY", text: "Your order {{1}} is on its way.", example: { body_text: [["1001"]] } }],
      });
    },
  },
  updateWhatsAppTemplate: {
    sdk: "whatsapp.templates.update",
    example: async (platic) => {
      await platic.whatsapp.templates.update("order_update", { components: [{ type: "BODY", text: "Your order {{1}} has shipped.", example: { body_text: [["1001"]] } }] });
    },
  },
  deleteWhatsAppTemplate: { sdk: "whatsapp.templates.delete", example: async (platic) => { await platic.whatsapp.templates.delete("order_update", { language: "es_MX" }); } },

  // Tags and custom fields
  listTags: { sdk: "tags.list", example: async (platic) => { await platic.tags.list(); } },
  createTag: { sdk: "tags.create", example: async (platic) => { await platic.tags.create({ name: "vip", criteria: "Bought more than three times" }); } },
  updateTag: { sdk: "tags.update", example: async (platic) => { await platic.tags.update("tag_123", { automatic: true }); } },
  deleteTag: { sdk: "tags.delete", example: async (platic) => { await platic.tags.delete("tag_123"); } },
  listCustomFields: { sdk: "customFields.list", example: async (platic) => { await platic.customFields.list(); } },
  createCustomField: { sdk: "customFields.create", example: async (platic) => { await platic.customFields.create({ name: "Plan", type: "text" }); } },
  updateCustomField: { sdk: "customFields.update", example: async (platic) => { await platic.customFields.update("plan", { description: "The plan the customer pays for" }); } },
  deleteCustomField: { sdk: "customFields.delete", example: async (platic) => { await platic.customFields.delete("plan"); } },

  // Posts
  listPosts: { sdk: "posts.list", example: async (platic) => { await platic.posts.list({ platform: "instagram" }); } },
  getPost: { sdk: "posts.get", example: async (platic) => { await platic.posts.get("post_123"); } },
  updatePost: { sdk: "posts.update", example: async (platic) => { await platic.posts.update("post_123", { operation: "supervised" }); } },
  publishComment: { sdk: "posts.comments.publish", example: async (platic) => { await platic.posts.comments.publish("post_123", { message: "Thanks for the love!" }); } },
  moderateComment: { sdk: "posts.comments.moderate", example: async (platic) => { await platic.posts.comments.moderate("post_123", "comment_123", "hide"); } },
  listCommentThreads: { sdk: "posts.threads.list", example: async (platic) => { await platic.posts.threads.list("post_123", { needsReply: true }); } },
  getCommentThread: { sdk: "posts.threads.get", example: async (platic) => { await platic.posts.threads.get("post_123", "thread_123"); } },
  updateCommentThread: { sdk: "posts.threads.update", example: async (platic) => { await platic.posts.threads.update("post_123", "thread_123", { status: "resolved" }); } },
  replyToThread: { sdk: "posts.threads.reply", example: async (platic) => { await platic.posts.threads.reply("post_123", "thread_123", { message: "We sent you a message." }); } },
  sendPrivateReply: { sdk: "posts.threads.privateReply", example: async (platic) => { await platic.posts.threads.privateReply("post_123", "thread_123", { message: "Here is your discount code." }); } },
  sendThreadToAgent: { sdk: "posts.threads.sendToAgent", example: async (platic) => { await platic.posts.threads.sendToAgent("post_123", "thread_123"); } },

  // Search
  searchConversations: { sdk: "search.conversations", example: async (platic) => { await platic.search.conversations({ query: "refund", filters: { startDate: "2030-01-01" } }); } },

  // Usage
  getUsageSummary: { sdk: "usage.summary", example: async (platic) => { await platic.usage.summary(); } },
  getUsagePeriod: { sdk: "usage.period", example: async (platic) => { await platic.usage.period(); } },
  getUsageMessages: { sdk: "usage.messages", example: async (platic) => { await platic.usage.messages({ groupBy: "channel" }); } },
  getUsageConversations: { sdk: "usage.conversations", example: async (platic) => { await platic.usage.conversations({ breakdown: "agent" }); } },
  getUsageActors: { sdk: "usage.actors", example: async (platic) => { await platic.usage.actors(); } },
  queryUsage: { sdk: "usage.query", example: async (platic) => { await platic.usage.query({ groupBy: ["day", "origin"] }); } },
  getUsageCredentials: { sdk: "usage.credentials", example: async (platic) => { await platic.usage.credentials(); } },

  // Workspaces and docs
  listWorkspaces: { sdk: "workspaces.list", example: async (platic) => { await platic.workspaces.list(); } },
  searchDocs: { sdk: "docs.search", example: async (platic) => { await platic.docs.search("connect WhatsApp"); } },
  getDoc: { sdk: "docs.get", example: async (platic) => { await platic.docs.get("doc_123"); } },
};
