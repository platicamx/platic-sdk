import type { CallOptions, Transport } from "../core/http.js";
import { paginate } from "../core/pagination.js";
import type {
  CreateDatabaseParams,
  Database,
  DatabaseDeletion,
  DatabaseQueryFirstPage,
  DatabaseQueryPage,
  DatabaseQueryParams,
  DatabaseSchema,
  DatabaseSchemaColumns,
  DatabaseSchemaParams,
  DatabaseSchemaTables,
  DatabaseTestResult,
  UpdateDatabaseParams,
} from "../core/databases-contract.js";
import type {
  BindFunctionSecretParams,
  CreateFunctionParams,
  CustomFunction,
  FunctionDeletion,
  FunctionSecretBinding,
  FunctionList,
  FunctionPublication,
  FunctionRun,
  FunctionRunPage,
  FunctionRunResult,
  FunctionRuntime,
  FunctionUsage,
  FunctionVerifyResult,
  FunctionVersion,
  ListFunctionRunsParams,
  PublishFunctionParams,
  RunFunctionParams,
  TestFunctionParams,
  UpdateFunctionParams,
  VerifyFunctionParams,
} from "../core/functions-contract.js";
import type {
  AgentTool,
  AgentToolState,
  ApiTool,
  ApiToolDeletion,
  ApiToolSummary,
  ApiToolTestParams,
  ApiToolTestResult,
  AvailableAgentTool,
  BindSecretParams,
  CloneApiToolParams,
  ConnectAgentToolParams,
  CreateApiToolRequest,
  CreateMcpServerRequest,
  EnabledApiTool,
  ListAvailableAgentToolsParams,
  ListToolsParams,
  McpServer,
  McpServerDeletion,
  McpServerOAuthStart,
  McpServerSummary,
  SyncMcpServerToolsParams,
  UpdateApiToolRequest,
  UpdateMcpServerRequest,
  WorkspaceTool,
} from "../core/tools-contract.js";

/**
 * `/v1/tools`: the tools of the workspace's catalog, whatever they come from. Custom APIs are built under `apis`, MCP
 * servers connected under `mcp`, databases under `databases` and custom functions under `functions`; which tools an
 * agent may call is under `agents.tools`.
 */
export class Tools {
  /** Custom HTTP APIs: define, bind secrets, test, enable. */
  readonly apis: ApiTools;
  /** MCP servers: connect, authorize, test, choose the tools to install. */
  readonly mcp: McpServers;
  /** Read-only PostgreSQL and MySQL databases: connect, test, read the schema, query. */
  readonly databases: DatabaseTools;
  /** Custom functions: TypeScript run in isolation, given to agents as `fn_<name>`. Verify, test, publish, run. */
  readonly functions: FunctionTools;

  constructor(private readonly transport: Transport) {
    this.apis = new ApiTools(transport);
    this.mcp = new McpServers(transport);
    this.databases = new DatabaseTools(transport);
    this.functions = new FunctionTools(transport);
  }

  /** Every tool of the workspace, optionally of one kind or source. One list, without pagination. */
  async list(params: ListToolsParams = {}, options: CallOptions = {}): Promise<WorkspaceTool[]> {
    const query = { kind: params.kind, mcpId: params.mcpId, integrationId: params.integrationId };
    return this.transport.data("listTools", { query }, options);
  }

  async get(toolId: string, options: CallOptions = {}): Promise<WorkspaceTool> {
    return this.transport.data("getTool", { params: { toolId } }, options);
  }
}

/** `/v1/tools/apis`: custom HTTP APIs the agents call as tools. Credentials are secrets bound to slots. */
export class ApiTools {
  constructor(private readonly transport: Transport) {}

  /** Every custom API, as a summary. One list, without pagination. */
  async list(options: CallOptions = {}): Promise<ApiToolSummary[]> {
    return this.transport.data("listApiTools", {}, options);
  }

  /** A custom API with its whole definition, its secret slots and `nextStep`. */
  async get(apiId: string, options: CallOptions = {}): Promise<ApiTool> {
    return this.transport.data("getApiTool", { params: { apiId } }, options);
  }

  /** Creates a draft. Only `name` and `description` are required; `nextStep` says what is missing. */
  async create(body: CreateApiToolRequest, options: CallOptions = {}): Promise<ApiTool> {
    return this.transport.data("createApiTool", { body }, options);
  }

  /** Changes the fields you send; `null` removes an optional section. A change to the request asks for a new test. */
  async update(apiId: string, changes: UpdateApiToolRequest, options: CallOptions = {}): Promise<ApiTool> {
    return this.transport.data("updateApiTool", { params: { apiId }, body: changes }, options);
  }

  /** Copies it as a new draft. */
  async clone(apiId: string, params: CloneApiToolParams = {}, options: CallOptions = {}): Promise<ApiTool> {
    return this.transport.data("cloneApiTool", { params: { apiId }, body: params }, options);
  }

  /** Binds a secret of `/v1/secrets` to one of the tool's slots (`auth.token`, `header:<name>`, `variable:<name>`…). */
  async bindSecret(apiId: string, params: BindSecretParams, options: CallOptions = {}): Promise<ApiTool> {
    return this.transport.data("bindApiToolSecret", { params: { apiId }, body: params }, options);
  }

  /**
   * Builds the request and, unless `dryRun`, calls the API. A real test that passes marks the definition verified,
   * which `enable` needs. Sent once, never retried: it calls an outside API. Waits up to 120 s by default.
   */
  async test(apiId: string, params: ApiToolTestParams = {}, options: CallOptions = {}): Promise<ApiToolTestResult> {
    return this.transport.data("testApiTool", { params: { apiId }, body: params }, options);
  }

  /** Publishes it to the workspace catalog. `toolId` is what `agents.tools.connect` takes. */
  async enable(apiId: string, options: CallOptions = {}): Promise<EnabledApiTool> {
    return this.transport.data("enableApiTool", { params: { apiId } }, options);
  }

  /** Withdraws it from the catalog: no agent sees it. The definition stays. */
  async pause(apiId: string, options: CallOptions = {}): Promise<ApiTool> {
    return this.transport.data("pauseApiTool", { params: { apiId } }, options);
  }

  async delete(apiId: string, options: CallOptions = {}): Promise<ApiToolDeletion> {
    return this.transport.data("deleteApiTool", { params: { apiId } }, options);
  }
}

/** `/v1/tools/mcp`: MCP servers. Installing a server's tool adds it to the catalog; it reaches no agent by itself. */
export class McpServers {
  constructor(private readonly transport: Transport) {}

  /** Every MCP server, as a summary. One list, without pagination. */
  async list(options: CallOptions = {}): Promise<McpServerSummary[]> {
    return this.transport.data("listMcpServers", {}, options);
  }

  /** A server with its discovered and installed tools, its secret slots and `nextStep`. */
  async get(mcpId: string, options: CallOptions = {}): Promise<McpServer> {
    return this.transport.data("getMcpServer", { params: { mcpId } }, options);
  }

  /**
   * Saves the connection and, when nothing is missing, tests it and installs `tools`. A failed first test is in
   * `testError`; the server is saved anyway. Waits up to 120 s by default.
   */
  async create(body: CreateMcpServerRequest, options: CallOptions = {}): Promise<McpServer> {
    return this.transport.data("createMcpServer", { body }, options);
  }

  /** Changes the fields you send. The installed tools change with `syncTools`. */
  async update(mcpId: string, changes: UpdateMcpServerRequest, options: CallOptions = {}): Promise<McpServer> {
    return this.transport.data("updateMcpServer", { params: { mcpId }, body: changes }, options);
  }

  /** Binds a secret of `/v1/secrets` to one of the server's slots (`auth.token`, `header:<name>`…). */
  async bindSecret(mcpId: string, params: BindSecretParams, options: CallOptions = {}): Promise<McpServer> {
    return this.transport.data("bindMcpServerSecret", { params: { mcpId }, body: params }, options);
  }

  /** Connects, discovers the server's tools and verifies it. Waits up to 120 s by default. */
  async test(mcpId: string, options: CallOptions = {}): Promise<McpServer> {
    return this.transport.data("testMcpServer", { params: { mcpId } }, options);
  }

  /** For an OAuth server: where a person authorizes it (`authorizeIn`). `409 NOT_OAUTH` for other servers. */
  async startOAuth(mcpId: string, options: CallOptions = {}): Promise<McpServerOAuthStart> {
    return this.transport.data("startMcpServerOAuth", { params: { mcpId } }, options);
  }

  /** Chooses which discovered tools are installed in the workspace catalog. The list is complete: a tool left out is uninstalled. */
  async syncTools(mcpId: string, params: SyncMcpServerToolsParams, options: CallOptions = {}): Promise<McpServer> {
    return this.transport.data("syncMcpServerTools", { params: { mcpId }, body: params }, options);
  }

  /** Disconnects the server and removes its tools. */
  async delete(mcpId: string, options: CallOptions = {}): Promise<McpServerDeletion> {
    return this.transport.data("deleteMcpServer", { params: { mcpId } }, options);
  }
}

/**
 * `/v1/tools/databases`: the workspace's own PostgreSQL and MySQL databases, read-only. Each connection publishes four
 * tools in the catalog (`db_<name>_list_tables`, `_describe_table`, `_query` and `_next_page`, ids in `tools`) that
 * reach an agent with `agents.tools.connect`. Every query is one SELECT in a read-only transaction, with the
 * connection's time limit, paged, and never sees the hidden tables and columns. Local and private hosts are refused,
 * and a workspace holds up to 20 connections.
 *
 * The password goes in (`password`, or inside `connectionString`) and never comes out: it is stored encrypted as a
 * workspace secret authorized for this connection only, and the SDK keeps it out of every error, like a secret's value.
 *
 * Errors: `InvalidRequestError` `INVALID_REQUEST`, `INVALID_CONFIG` (`details.data.field` names the field: a private
 * host among others), `INVALID_CONNECTION_STRING`, `INVALID_NAME`, and for queries `SQL_READ_ONLY`,
 * `SQL_COLUMNS_REQUIRED`, `SQL_TABLE_NOT_AVAILABLE`, `CURSOR_EXPIRED` and the other `SQL_*` and `CURSOR_*`;
 * `PermissionDeniedError` `FORBIDDEN` or `INSUFFICIENT_SCOPE` (an OAuth token without the write scope: only `list` and
 * `get` read); `NotFoundError` `NOT_FOUND` or `TABLE_NOT_AVAILABLE`; `ConflictError` `NAME_TAKEN`, `LIMIT_REACHED`,
 * `TOO_MANY_BINDINGS` and the database's own (`DB_AUTH_FAILED`, `DB_UNREACHABLE`, `DB_TIMEOUT`…) on `schema` and
 * `query`; `ServiceUnavailableError` `TRANSPORT_UNAVAILABLE`.
 */
export class DatabaseTools {
  constructor(private readonly transport: Transport) {}

  /** Every connection, by name. Each `password.state` says `bound` here: `get` checks it. One list, without pagination. */
  async list(options: CallOptions = {}): Promise<Database[]> {
    return this.transport.data("listDatabases", {}, options);
  }

  /** A connection with its password checked, its four tools and `nextStep`. */
  async get(databaseId: string, options: CallOptions = {}): Promise<Database> {
    return this.transport.data("getDatabase", { params: { databaseId } }, options);
  }

  /**
   * Connects a database. It starts enabled, with its four tools in the catalog, and is not tested: `test` it next. A
   * password that could not be stored is not an error: the connection answers with `passwordError`. Sent once, never
   * retried: after a timeout or a lost answer, look for it with `list` first.
   */
  async create(params: CreateDatabaseParams, options: CallOptions = {}): Promise<Database> {
    return this.transport.data("createDatabase", { body: params }, options);
  }

  /**
   * Changes the fields you send. A new host, port or SSL mode authorizes the same password again for the new
   * destination (when it cannot, `passwordError` and `password.state` `needs_authorization` say so), and a change to
   * the engine, host, port, database, user or SSL mode clears `lastTest`. Sent once, never retried: a password sent
   * again would be stored as another secret.
   */
  async update(databaseId: string, changes: UpdateDatabaseParams, options: CallOptions = {}): Promise<Database> {
    return this.transport.data("updateDatabase", { params: { databaseId }, body: changes }, options);
  }

  /** Deletes the connection, its four tools and their agent connections. The secret with the password stays. Sent once. */
  async delete(databaseId: string, options: CallOptions = {}): Promise<DatabaseDeletion> {
    return this.transport.data("deleteDatabase", { params: { databaseId } }, options);
  }

  /** Turns a paused connection on again: the agents that have its tools see them. */
  async enable(databaseId: string, options: CallOptions = {}): Promise<Database> {
    return this.transport.data("enableDatabase", { params: { databaseId } }, options);
  }

  /** Pauses it: no agent sees its tools, and their connections are kept for `enable`. */
  async pause(databaseId: string, options: CallOptions = {}): Promise<Database> {
    return this.transport.data("pauseDatabase", { params: { databaseId } }, options);
  }

  /**
   * Connects with the saved configuration and lists the tables agents will see. A database that does not answer is not
   * an error: `connected: false` with `error`. The outcome becomes `lastTest`. Waits up to 70 s by default.
   */
  async test(databaseId: string, options: CallOptions = {}): Promise<DatabaseTestResult> {
    return this.transport.data("testDatabase", { params: { databaseId } }, options);
  }

  /**
   * The live schema, hidden tables and columns included and marked `hidden`: every table, or the columns of `table`.
   * Waits up to 70 s by default.
   */
  schema(databaseId: string, params?: { table?: undefined }, options?: CallOptions): Promise<DatabaseSchemaTables>;
  schema(databaseId: string, params: { table: string }, options?: CallOptions): Promise<DatabaseSchemaColumns>;
  schema(databaseId: string, params?: DatabaseSchemaParams, options?: CallOptions): Promise<DatabaseSchema>;
  async schema(databaseId: string, params: DatabaseSchemaParams = {}, options: CallOptions = {}): Promise<DatabaseSchema> {
    return this.transport.data("getDatabaseSchema", { params: { databaseId }, query: { table: params.table } }, options);
  }

  /**
   * One page of a query: the first with `{ sql }`, the next ones with `{ cursor }`, the `nextCursor` of the previous page.
   * Only one SELECT is accepted; with hidden columns in a table, name its columns instead of `*`. Waits up to 70 s by
   * default.
   */
  async query(databaseId: string, params: DatabaseQueryParams, options: CallOptions = {}): Promise<DatabaseQueryPage> {
    return this.transport.data("queryDatabase", { params: { databaseId }, body: params }, options);
  }

  /**
   * Every row of a query, page after page, each a list of values in the order of the SELECT's columns (the first page of
   * `query` names them). Use `ORDER BY` so the pages do not overlap.
   */
  iterateQuery(databaseId: string, params: DatabaseQueryFirstPage, options: CallOptions = {}): AsyncGenerator<unknown[], void, undefined> {
    return paginate(async (cursor) => {
      const page = await this.query(databaseId, cursor === undefined ? params : { cursor }, options);
      return { data: page.rows, nextPageToken: page.nextCursor ?? null };
    });
  }
}

/**
 * `/v1/tools/functions`: custom functions, TypeScript the workspace writes that Platica verifies, deploys to an
 * isolated runtime and gives to agents as a tool called `fn_<name>`. Use one when a custom API (`apis`) is not enough:
 * SOAP or XML, chained calls, unusual signatures, fixed calculations. The lifecycle is `create` (a draft) → `verify` →
 * `bindSecret` → `test` → `publish` → `agents.tools.connect(agentId, fn.toolId)`.
 *
 * The code is `export default defineFunction({ input: z.object({...}), async run(input, { http, secrets, log }) {...} })`.
 * It reaches the internet only through `http.fetch`, over HTTPS, to its `allowedDomains`; `secrets.X` is a placeholder
 * the gateway fills only for calls to the slot's origin, so the code never sees a secret's value. `runtime` gives the
 * template, the allowed packages and the types.
 *
 * Secret values never travel through the API: `test` and `run` use the secrets bound to the function, which Platica
 * resolves. They answer `ok: false` with `SECRET_MISSING` only when the code reads a slot with no secret bound
 * (`bindSecret` it), and fail with `SECRET_AUTHORIZATION_REQUIRED` when a bound secret has to be authorized again in
 * Platica.
 *
 * Errors, with their data at the first level of `details` (`details.issues`, `details.limit`, `details.resetAt`):
 * `InvalidRequestError` `INVALID_REQUEST` (also for a function id or a cursor that cannot be one);
 * `PermissionDeniedError` `FORBIDDEN` or `INSUFFICIENT_SCOPE`; `NotFoundError` `NOT_FOUND`; `ConflictError` `NAME_TAKEN`,
 * `NOT_PUBLISHED`, `PAUSED`, `LIMIT_REACHED` (20 functions), `CONFLICT` (it changed meanwhile: try again),
 * `SECRET_AUTHORIZATION_REQUIRED`, `SECRET_ORIGIN_MISMATCH`; 413 `REQUEST_TOO_LARGE`; 422 `VALIDATION_FAILED` on
 * `publish`; `RateLimitError` `LIMIT_REACHED` (calls, deploys, verifications per minute or concurrent runs, with
 * `details.limit` and `details.resetAt`); 501 `FUNCTION_SECRETS_UNAVAILABLE` on `bindSecret`; `ServiceUnavailableError`
 * `CUSTOM_FUNCTIONS_SERVICE_UNAVAILABLE`, `SERVICE_UNAVAILABLE`, `SERVICE_NOT_CONFIGURED` or `OPERATION_UNCONFIRMED`. After
 * a 503 on a change, read the function before trying again; after `OPERATION_UNCONFIRMED` on `test` or `run`, the run
 * may have happened and counted against the quota: read `runs` first. `VERIFY_TIMEOUT` and `OUTPUT_TOO_LARGE` come with
 * the status the service gives them.
 */
export class FunctionTools {
  constructor(private readonly transport: Transport) {}

  /** Every function (`items`), with the workspace's limits and usage. One list, without pagination. */
  async list(options: CallOptions = {}): Promise<FunctionList> {
    const answer = await this.transport.call("listFunctions", {}, options);
    // The API sends `limits` and `usage` next to `data`.
    const { limits, usage } = answer.body as Partial<Pick<FunctionList, "limits" | "usage">>;
    return { items: answer.data, limits: limits ?? null, usage: usage ?? null };
  }

  /** A function with its draft code, its last verification, its secret slots and `nextStep`. Never a secret's value. */
  async get(functionId: string, options: CallOptions = {}): Promise<CustomFunction> {
    return this.transport.data("getFunction", { params: { functionId } }, options);
  }

  /**
   * Creates a function as a draft: nothing is deployed and no agent sees it until `publish`. Sent once, never retried:
   * after a timeout or a lost answer, look for it with `list` first.
   */
  async create(params: CreateFunctionParams, options: CallOptions = {}): Promise<CustomFunction> {
    return this.transport.data("createFunction", { body: params }, options);
  }

  /** Changes the draft. Lists are replaced whole. The live version stays until the next `publish`. */
  async update(functionId: string, changes: UpdateFunctionParams, options: CallOptions = {}): Promise<CustomFunction> {
    return this.transport.data("updateFunction", { params: { functionId }, body: changes }, options);
  }

  /** Deletes the function, its versions, its catalog tool and its agent connections. Runs are kept 30 days. Sent once. */
  async delete(functionId: string, options: CallOptions = {}): Promise<FunctionDeletion> {
    return this.transport.data("deleteFunction", { params: { functionId } }, options);
  }

  /**
   * Compiles and checks the code without running it. A failed verification is an answer (`ok: false`, `issues`), not
   * an error. With `source`, checks that code instead of the draft, without saving it.
   */
  async verify(functionId: string, params: VerifyFunctionParams = {}, options: CallOptions = {}): Promise<FunctionVerifyResult> {
    const body = params.source === undefined ? undefined : { source: params.source };
    return this.transport.data("verifyFunction", { params: { functionId }, body }, options);
  }

  /**
   * Verifies the draft, deploys it apart from the live version and runs it once with `input`. Its HTTP calls really go
   * out. A failure inside the code is an answer with `ok: false`. Sent once, never retried. Waits up to 80 s by default.
   */
  async test(functionId: string, params: TestFunctionParams = {}, options: CallOptions = {}): Promise<FunctionRunResult> {
    return this.transport.data("testFunction", { params: { functionId }, body: params }, options);
  }

  /**
   * Publishes the draft as a new version, makes it live and enables the function: connected agents use it from then on.
   * Sent once, never retried. Waits up to 160 s by default.
   */
  async publish(functionId: string, params: PublishFunctionParams = {}, options: CallOptions = {}): Promise<FunctionPublication> {
    return this.transport.data("publishFunction", { params: { functionId }, body: params }, options);
  }

  /** Makes an earlier published version live again. The draft does not change. Waits up to 160 s by default. */
  async rollback(functionId: string, version: number, options: CallOptions = {}): Promise<CustomFunction> {
    return this.transport.data("rollbackFunction", { params: { functionId }, body: { version } }, options);
  }

  /** Turns a paused function on again: connected agents see it. Needs a published version (`NOT_PUBLISHED`). */
  async enable(functionId: string, options: CallOptions = {}): Promise<CustomFunction> {
    return this.transport.data("enableFunction", { params: { functionId } }, options);
  }

  /** Pauses it: no agent sees it; the code, the versions and the agent connections are kept. */
  async pause(functionId: string, options: CallOptions = {}): Promise<CustomFunction> {
    return this.transport.data("pauseFunction", { params: { functionId } }, options);
  }

  /** The published versions, newest first, without their code; or one `version` with its code. */
  versions(functionId: string, version?: undefined, options?: CallOptions): Promise<FunctionVersion[]>;
  versions(functionId: string, version: number, options?: CallOptions): Promise<FunctionVersion>;
  async versions(functionId: string, version?: number, options: CallOptions = {}): Promise<FunctionVersion[] | FunctionVersion> {
    if (version === undefined) return this.transport.data("listFunctionVersions", { params: { functionId } }, options);
    return this.transport.data("getFunctionVersion", { params: { functionId, version: String(version) } }, options);
  }

  /**
   * Runs the live version by hand with `input`, as an agent would. Counts against the workspace's call quota and is
   * recorded as a manual run. A failure inside the code is an answer with `ok: false`. Sent once, never retried. Waits up
   * to 80 s by default.
   */
  async run(functionId: string, params: RunFunctionParams = {}, options: CallOptions = {}): Promise<FunctionRunResult> {
    return this.transport.data("runFunction", { params: { functionId }, body: params }, options);
  }

  /**
   * One page of recent runs, newest first: of one function with `functionId`, or of every function. `nextPageToken`
   * brings the next page as `pageToken`; it is `null` on the last one.
   */
  async runs(params: ListFunctionRunsParams = {}, options: CallOptions = {}): Promise<FunctionRunPage> {
    const query = { limit: params.limit, pageToken: params.pageToken ?? params.cursor };
    return params.functionId === undefined
      ? this.transport.page("listWorkspaceFunctionRuns", { query }, options)
      : this.transport.page("listFunctionRuns", { params: { functionId: params.functionId }, query }, options);
  }

  /** Every run, page after page, newest first. */
  iterateRuns(params: Omit<ListFunctionRunsParams, "pageToken" | "cursor"> = {}, options: CallOptions = {}): AsyncGenerator<FunctionRun, void, undefined> {
    return paginate((pageToken) => this.runs({ ...params, pageToken }, options));
  }

  /** Calls today and this month, functions and deploys today, against the limits. */
  async usage(options: CallOptions = {}): Promise<FunctionUsage> {
    return this.transport.data("getFunctionsUsage", {}, options);
  }

  /** The allowed packages (name and description, no version numbers), the limits, the code template and the types of `@platica/functions`. */
  async runtime(options: CallOptions = {}): Promise<FunctionRuntime> {
    return this.transport.data("getFunctionsRuntime", {}, options);
  }

  /**
   * Binds a secret of `secrets` to a declared slot. The vault authorizes it for that slot's origin only; binding another
   * one to the slot replaces it. Answers the function; if the secret was bound but the function could not be read back,
   * answers `{ id, partial: true, secrets, nextStep }` with only that slot: do not bind again.
   */
  async bindSecret(functionId: string, params: BindFunctionSecretParams, options: CallOptions = {}): Promise<CustomFunction | FunctionSecretBinding> {
    return this.transport.data("bindFunctionSecret", { params: { functionId }, body: { slot: params.slot, secretId: params.secretId } }, options);
  }

  /**
   * Unbinds the secret of a slot (its name, such as `API_KEY`, without `secret:`): the vault withdraws its permission
   * for this function. The slot stays declared and the secret stays in `secrets`; a test or a run whose code reads the
   * slot answers `SECRET_MISSING` until another one is bound. Ends the same when repeated: with no secret bound, nothing
   * changes. Answers the function with the slot `missing`, or `{ id, partial: true, secrets, nextStep }` when the
   * function could not be read back. Never the id of the secret.
   */
  async unbindSecret(functionId: string, slot: string, options: CallOptions = {}): Promise<CustomFunction | FunctionSecretBinding> {
    return this.transport.data("unbindFunctionSecret", { params: { functionId, slot } }, options);
  }
}

/** `/v1/agents/{agentId}/tools`: the workspace tools an agent may call. Live, outside the agent's versions. */
export class AgentTools {
  constructor(private readonly transport: Transport) {}

  /** The tools connected to the agent, active or paused. */
  async list(agentId: string, options: CallOptions = {}): Promise<AgentTool[]> {
    return this.transport.data("listAgentTools", { params: { agentId } }, options);
  }

  /** The workspace's tools, each saying whether this agent already uses it. */
  async available(agentId: string, params: ListAvailableAgentToolsParams = {}, options: CallOptions = {}): Promise<AvailableAgentTool[]> {
    return this.transport.data("listAvailableAgentTools", { params: { agentId }, query: { kind: params.kind } }, options);
  }

  /** Connects a tool of the catalog. Connecting it again changes nothing, unless you name a `state`. */
  async connect(agentId: string, toolId: string, params: ConnectAgentToolParams = {}, options: CallOptions = {}): Promise<AgentTool> {
    const body = params.state === undefined ? undefined : { state: params.state };
    return this.transport.data("connectAgentTool", { params: { agentId, toolId }, body }, options);
  }

  /** Pauses or reactivates the tool for this agent. */
  async setState(agentId: string, toolId: string, state: AgentToolState, options: CallOptions = {}): Promise<AgentTool> {
    return this.transport.data("setAgentToolState", { params: { agentId, toolId }, body: { state } }, options);
  }

  /** Disconnects the tool from the agent. The tool stays in the catalog. Sent once, never retried. */
  async disconnect(agentId: string, toolId: string, options: CallOptions = {}): Promise<void> {
    await this.transport.call("disconnectAgentTool", { params: { agentId, toolId } }, options);
  }
}
