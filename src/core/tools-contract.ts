/*
 * Tools of the workspace (`/v1/tools`), custom APIs (`/v1/tools/apis`), MCP servers (`/v1/tools/mcp`) and the tools
 * an agent uses (`/v1/agents/{agentId}/tools`). Database connections (`/v1/tools/databases`) are in
 * `databases-contract.ts`. These routes have no OpenAPI yet: the types are written from the
 * API's route handlers. Fields the API adds later reach you at runtime even when they are not typed here.
 */

/**
 * Where a tool comes from: an MCP server, a custom API, a database connection, a custom function (`tools.functions`), a
 * first-party app, or an older function.
 */
export type ToolKind = "mcp" | "api" | "database" | "function" | "integration" | "legacy";

/** A tool of the workspace, as the model sees it. */
export interface WorkspaceTool {
  id: string;
  name: string;
  description: string;
  kind: ToolKind;
  /** JSON Schema advertised to the model. */
  parameters: Record<string, unknown>;
  status: string | null;
  /** MCP server this tool was installed from (`kind: "mcp"`). */
  mcpId: string | null;
  /** Original tool name on the MCP server. */
  mcpToolName: string | null;
  mcpName: string | null;
  mcpStatus: string | null;
  /** Custom API backing this tool (`kind: "api"`). */
  integrationId: string | null;
  integrationName: string | null;
  integrationStatus: string | null;
  /** Database connection backing this tool (`kind: "database"`). */
  databaseId: string | null;
  databaseName: string | null;
  /** `enabled` or `paused`. */
  databaseStatus: string | null;
  /** What it does: `list_tables`, `describe_table`, `query` or `next_page`. */
  databaseTool: string | null;
  /** Custom function backing this tool (`kind: "function"`). Absent from APIs before custom functions. */
  functionId?: string | null;
  functionName?: string | null;
  /** `draft`, `enabled` or `paused`. */
  functionStatus?: string | null;
  /** First-party app installation backing this tool (`kind: "integration"`). */
  installationId: string | null;
  providerId: string | null;
  providerToolName: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ListToolsParams {
  kind?: ToolKind;
  /** Only the tools installed from this MCP server. */
  mcpId?: string;
  /** Only the tools of this custom API. */
  integrationId?: string;
}

// --- Tools of an agent ---

/** `active`: the agent may call it. `paused`: connected, but the agent does not see it. */
export type AgentToolState = "active" | "paused";

/** A tool connected to an agent. Live, outside the agent's versions. */
export interface AgentTool {
  toolId: string | null;
  name: string | null;
  description: string | null;
  kind: ToolKind | null;
  state: AgentToolState;
  /** False when the tool was deleted from the workspace; safe to disconnect. */
  toolExists: boolean;
  attachedAt: string | null;
}

/** A tool of the workspace, and whether this agent already uses it. */
export interface AvailableAgentTool extends WorkspaceTool {
  isConnected: boolean;
  /** State of the connection, or null when not connected. */
  connectionState: AgentToolState | null;
}

export interface ListAvailableAgentToolsParams {
  kind?: ToolKind;
}

export interface ConnectAgentToolParams {
  /** Default `active`. Connecting again changes the state only when you name one. */
  state?: AgentToolState;
}

// --- Credentials of a tool or webhook ---

/**
 * A place that takes a secret (`auth.token`, `header:<name>`, `variable:<name>`, `webhook.secret`…) and where it
 * stands: `authorized` (bound and allowed for the current destination), `needs_authorization` (bind it again: the
 * definition changed), `missing`, `legacy` (an older inline value) or `bound`.
 */
export interface SecretSlot {
  slot: string;
  state: "authorized" | "needs_authorization" | "missing" | "legacy" | "bound";
  secretId?: string;
}

/** Slot → id of a secret of `/v1/secrets`. */
export type SecretBindings = Record<string, string>;

export interface BindSecretParams {
  slot: string;
  secretId: string;
}

/** Why the secrets of a tool or webhook could not be saved, when the rest was. */
export interface SecretsError {
  code?: string;
  message?: string;
}

// --- Custom APIs ---

/** A row of params, path variables, headers or a form body. Rows are enabled unless `enabled: false`. */
export interface ApiToolKeyValue {
  key: string;
  value: string;
  description?: string;
  enabled?: boolean;
}

export type ApiToolRequestBody = { mode: "none" } | { mode: "json"; raw: string } | { mode: "text"; raw: string } | { mode: "form-urlencoded"; pairs: ApiToolKeyValue[] };

/** How the request authenticates, without the credential: each type exposes a slot a secret is bound to. */
export type ApiToolAuth = { type: "none" } | { type: "bearer" } | { type: "basic"; username: string } | { type: "apikey"; key: string; in: "header" | "query" };

export interface ApiToolRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** A draft can be saved without a URL; testing and enabling need one. */
  url?: string;
  params?: ApiToolKeyValue[];
  pathVariables?: ApiToolKeyValue[];
  headers?: ApiToolKeyValue[];
  body?: ApiToolRequestBody;
  auth?: ApiToolAuth;
  settings?: { timeoutMs?: number; followRedirects?: boolean };
}

export type ApiToolVariableType = "string" | "number" | "integer" | "boolean" | "array" | "object";

/** A value the request uses as `{{name}}`: filled by the model (`ai`), fixed, from the conversation, or a secret. */
export type ApiToolVariable =
  | { name: string; type: "string"; description: string; required: boolean; mode: "secret" }
  | {
      name: string;
      type: ApiToolVariableType;
      description: string;
      required: boolean;
      mode?: "ai" | "constant" | "context";
      /** Only for `mode: "constant"`. */
      constantValue?: unknown;
      /** Only for `mode: "context"`: `phoneNumber`, `conversationId`, `lastMessages`… or `contact.<field>`. */
      contextField?: string;
      enum?: unknown[];
      format?: string;
      pattern?: string;
      minLength?: number;
      maxLength?: number;
      minimum?: number;
      maximum?: number;
      items?: { type: ApiToolVariableType };
      default?: unknown;
    };

export interface ApiToolResponseConfig {
  path?: string;
  strictPath?: boolean;
  include?: string[];
  exclude?: string[];
  maxBytes?: number;
  /** Binary answers (PDFs, images…) reach the agent as a descriptor with a signed URL. */
  binary?: "auto" | "always" | "never";
  filename?: string;
}

export interface ApiToolMapping {
  bodyStrategy?: "merge" | "replace" | "none";
  extraBody?: Record<string, unknown>;
}

export interface ApiToolPeriodicAuth {
  cronJobId: string;
  inject: { in: "header" | "query"; key: string; valuePrefix?: string; valueSuffix?: string };
}

export interface CreateApiToolRequest {
  /** Lowercase letters, digits and `_`, starting with a letter or digit, up to 63 characters. */
  name: string;
  /** What the tool does, for the model: 10 to 1024 characters. */
  description: string;
  request?: ApiToolRequest;
  variables?: ApiToolVariable[];
  context?: { lastMessagesN?: number };
  mapping?: ApiToolMapping;
  response?: ApiToolResponseConfig;
  periodicAuth?: ApiToolPeriodicAuth;
  /** Signs the body as a JWT; the signing key is the `encryptPayload.key` slot. */
  encryptPayload?: { ttlSeconds?: number };
  secrets?: SecretBindings;
}

/** Only the fields sent change; `null` removes an optional section. */
export interface UpdateApiToolRequest {
  name?: string;
  description?: string;
  request?: ApiToolRequest;
  variables?: ApiToolVariable[];
  context?: { lastMessagesN?: number } | null;
  mapping?: ApiToolMapping | null;
  response?: ApiToolResponseConfig | null;
  periodicAuth?: ApiToolPeriodicAuth | null;
  encryptPayload?: { ttlSeconds?: number } | null;
  secrets?: SecretBindings;
}

export type ApiToolStatus = "draft" | "enabled" | "paused";

/** A custom API as `tools.apis.list` shows it. */
export interface ApiToolSummary {
  id: string;
  name: string;
  /** The name the model sees (`api_<name>`). */
  toolName?: string;
  description: string;
  status: ApiToolStatus;
  method?: string;
  url?: string;
  variableCount?: number;
  lastTestOutcome?: string | null;
  lastTestAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** A custom API with its whole definition, without credentials: they live in `secrets` slots. */
export interface ApiTool extends ApiToolSummary {
  request?: ApiToolRequest;
  variables?: ApiToolVariable[];
  context?: { lastMessagesN?: number } | null;
  mapping?: ApiToolMapping | null;
  response?: ApiToolResponseConfig | null;
  periodicAuth?: ApiToolPeriodicAuth | null;
  encryptPayload?: { ttlSeconds?: number } | null;
  lastTest?: Record<string, unknown> | null;
  /** A real test of the current definition passed; enabling needs it. */
  verified?: boolean;
  secrets?: SecretSlot[];
  secretsRedacted?: boolean;
  secretsError?: SecretsError;
  /** What is still missing, in words. */
  nextStep: string;
}

/** `tools.apis.enable`: the tool, and the `toolId` to connect it to an agent with `agents.tools.connect`. */
export interface EnabledApiTool extends ApiTool {
  toolId: string;
}

/** Values of the `{{ctx.*}}` fields, for tools that use `mode: "context"`. */
export interface ApiToolTestContext {
  phoneNumber?: string;
  workspaceId?: string;
  conversationId?: string;
  agentId?: string;
  agentName?: string;
  channelId?: string;
  messages?: unknown[];
  /** Values for `{{ctx.contact.<field>}}`. Without them the contact is read from `conversationId` or `phoneNumber`. */
  contact?: Record<string, string | number | boolean | null>;
}

export interface ApiToolTestParams {
  /** Build the request and return it without calling the API. */
  dryRun?: boolean;
  /** Values for the `mode: "ai"` variables. */
  input?: Record<string, unknown>;
  context?: ApiToolTestContext;
}

/** What one test did. A real test that passes marks the definition `verified`. */
export interface ApiToolTestResult {
  success: boolean;
  outcome?: string;
  httpStatus?: number | null;
  durationMs?: number;
  error?: unknown;
  warnings?: unknown[];
  preparedRequest?: Record<string, unknown>;
  responseRaw?: unknown;
  extracted?: unknown;
  file?: unknown;
  dryRun?: boolean;
  verified?: boolean;
  nextStep?: string;
}

export interface CloneApiToolParams {
  /** Name of the copy. Default: the API picks one from the original. */
  name?: string;
}

export interface ApiToolDeletion {
  id: string;
}

// --- MCP servers ---

/** How the server authenticates, without the credential itself. */
export type McpServerAuth =
  { type: "none" } | { type: "bearer" } | { type: "apikey-header"; headerName: string; headerPrefix?: string } | { type: "oauth2"; scope?: string; clientId?: string };

export interface CreateMcpServerRequest {
  name: string;
  description?: string;
  url: string;
  auth?: McpServerAuth;
  /** Static headers. One that carries a credential is sent empty and bound as `header:<name>`. */
  headers?: Record<string, string>;
  secrets?: SecretBindings;
  /** Original names of the tools to install once the connection is verified. */
  tools?: string[];
}

/** Only the fields sent change. The installed tools change with `syncTools`. */
export type UpdateMcpServerRequest = Partial<Omit<CreateMcpServerRequest, "tools">>;

export type McpServerStatus = "pending_config" | "pending_auth" | "connected" | "needs_reauth" | "error";

/** An MCP server as `tools.mcp.list` shows it. */
export interface McpServerSummary {
  id: string;
  name: string;
  description?: string;
  url: string;
  transport?: string;
  slug?: string;
  authType?: string;
  auth?: McpServerAuth;
  status: McpServerStatus;
  lastError?: unknown;
  serverInfo?: Record<string, unknown> | null;
  customHeaderNames?: string[];
  discoveredToolsCount?: number;
  installedToolsCount?: number;
  lastSyncAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** An MCP server with what it offers and what is installed. */
export interface McpServer extends McpServerSummary {
  /** The last test connected and listed the server's tools. */
  verified: boolean;
  secrets: SecretSlot[];
  secretsError?: SecretsError;
  /** What the server offers, as of the last test. */
  discoveredTools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown>; installed: boolean }>;
  /** Installed in the workspace catalog; `id` is what `agents.tools.connect` takes. */
  installedTools: Array<{ id: string; name: string; mcpToolName: string }>;
  nextStep: string;
  /** Only on `create`: why the first connection failed, when it did. The server is saved anyway. */
  testError?: { code?: string; message?: string };
}

/** `tools.mcp.startOAuth`: a person authorizes the server on the Platica app page `authorizeIn`. */
export interface McpServerOAuthStart {
  mcpId: string;
  authorized: boolean;
  authorizeIn: string;
  nextStep: string;
}

export interface SyncMcpServerToolsParams {
  /** Original names of the discovered tools to install. The list is complete: a tool left out is uninstalled. */
  tools: string[];
}

export interface McpServerDeletion {
  mcpId: string;
}
