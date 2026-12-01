/*
 * Read-only connections to the workspace's own PostgreSQL or MySQL databases (`/v1/tools/databases`). The route has no
 * OpenAPI yet: the types are written from the API's route handler, which forwards to Platica and answers the connection
 * as Platica shows it. A password goes in (`password`, or inside `connectionString`) and never comes out: no answer
 * carries it.
 */

/** The engines a connection can use. */
export const DATABASE_ENGINES = ["postgres", "mysql"] as const;

/** `postgres` (PostgreSQL) or `mysql` (MySQL). */
export type DatabaseEngine = (typeof DATABASE_ENGINES)[number];

/**
 * `require` (the default) encrypts the connection without checking the server's certificate, `verify` also checks it,
 * `disable` sends in the clear.
 */
export type DatabaseSsl = "require" | "verify" | "disable";

/** `enabled`: agents that have its tools see them. `paused`: they do not; their connections are kept. */
export type DatabaseStatus = "enabled" | "paused";

/**
 * The connection's password: `authorized` (stored and authorized for this host, port and SSL mode), `needs_authorization`
 * (it could not be authorized again after the host, port or SSL mode changed: send it again, or `passwordSecretId`),
 * `bound` (a secret is bound, not checked: `list` always says this, and so does a credential that may not use secrets),
 * or `none`.
 */
export type DatabasePasswordState = "none" | "authorized" | "needs_authorization" | "bound";

export interface DatabasePassword {
  state: DatabasePasswordState;
  /** The secret of `/v1/secrets` that holds it. */
  secretId?: string;
  /** Its name, when the credential may read the workspace's secrets. */
  secretName?: string;
}

/** What each of the four tools of a connection does: list its tables, describe one, run a SELECT, read the next page. */
export type DatabaseToolKind = "list_tables" | "describe_table" | "query" | "next_page";

/** One of the four tools a connection publishes in the workspace catalog. */
export interface DatabaseAgentTool {
  /** The tool's id in the catalog: what `agents.tools.connect` takes. */
  id: string;
  /** The name the model sees: `db_<name>_<tool>`. */
  name: string;
  tool: DatabaseToolKind;
}

/** The last test of the connection: by `tools.databases.test`, or by the editor in Platica. */
export interface DatabaseLastTest {
  ok: boolean;
  /** ISO 8601. */
  at: string | null;
  /** The server's version, when it connected. */
  version?: string;
  /** How many tables the agents see, when it connected. */
  tableCount?: number;
  /** Why it failed, such as `DB_AUTH_FAILED` or `DB_UNREACHABLE`. */
  code?: string;
  message?: string;
}

/** A connection to a database. Every method of `tools.databases` but `delete` and `query` answers it, or carries it. */
export interface Database {
  id: string;
  /** Lowercase letters, digits and underscores, up to 32. Its tools are called `db_<name>_<tool>`. */
  name: string;
  /** What the database holds; agents read it in their tools. Empty when it has none. */
  description: string;
  engine: DatabaseEngine;
  host: string;
  port: number;
  /** The database's name on the server. */
  database: string;
  user: string;
  ssl: DatabaseSsl;
  status: DatabaseStatus;
  /** Tables agents neither see nor can query, as `table` or `schema.table`. */
  hiddenTables: string[];
  /** Columns agents neither see nor can query, as `table.column` or `schema.table.column`. */
  hiddenColumns: string[];
  /** Rows per page of each query, 1 to 200. */
  pageSize: number;
  /** Time limit of each query, in seconds, 1 to 30. */
  timeoutSeconds: number;
  password: DatabasePassword;
  /** The four tools it publishes in the workspace catalog. */
  tools: DatabaseAgentTool[];
  /** Null before the first test, and after a change to the connection. */
  lastTest: DatabaseLastTest | null;
  createdAt: string | null;
  updatedAt: string | null;
  /**
   * Only after `create` or `update`: the connection was saved but its password was not, such as `FORBIDDEN` for a
   * credential that may not store secrets. Send it again with `update`.
   */
  passwordError?: { code: string; message: string };
  /** What is still missing, in words. Every method but `list` answers it. */
  nextStep?: string;
}

/**
 * What `tools.databases.create` sends: the connection's fields, or a `connectionString` that fills them (the fields sent
 * besides it win). `engine`, `host`, `database` and `user` are required without a connection string.
 */
export interface CreateDatabaseParams {
  name: string;
  /** Up to 500 characters. */
  description?: string;
  engine?: DatabaseEngine;
  /** The database's public host: a local or private one answers `INVALID_CONFIG`. On Supabase, the "Session pooler" host. */
  host?: string;
  /** Default 5432 for PostgreSQL, 3306 for MySQL. */
  port?: number;
  database?: string;
  /** A read-only user is recommended. */
  user?: string;
  /** Default `require`. */
  ssl?: DatabaseSsl;
  /** `postgres://user:password@host:5432/db?sslmode=require` or `mysql://…`. Kept out of every error, like the password. */
  connectionString?: string;
  /** Stored encrypted as a workspace secret, authorized for this connection only; never returned. Up to 4 096 characters. */
  password?: string;
  /** A secret of `/v1/secrets` that already holds the password, instead of `password`. */
  passwordSecretId?: string;
  /** Up to 500. */
  hiddenTables?: string[];
  /** Up to 500. With hidden columns in a table, a query names its columns instead of `*`. */
  hiddenColumns?: string[];
  /** 1 to 200, default 50. */
  pageSize?: number;
  /** 1 to 30, default 5. */
  timeoutSeconds?: number;
}

/**
 * What `tools.databases.update` changes: only the fields you send. The lists of hidden tables and columns are replaced
 * whole. A new host, port or SSL mode authorizes the same password again for the new destination; when that is not
 * possible, the answer carries `passwordError` and `password.state` is `needs_authorization`.
 */
export interface UpdateDatabaseParams extends Partial<Omit<CreateDatabaseParams, "passwordSecretId">> {
  /** `null` stops using the current password; the secret stays in `/v1/secrets`. */
  passwordSecretId?: string | null;
}

/** A table as the test and the schema list it. */
export interface DatabaseTable {
  /** `table`, or `schema.table` outside the default schema. What the schema and the queries take. */
  name: string;
  /** Such as `table` or `view`. */
  type: string;
  /** The server's estimate, when it has one. */
  approxRows?: number;
  comment?: string;
}

/** `tools.databases.test` when it connected. */
export interface DatabaseTestConnected {
  connected: true;
  server: { version: string; database: string; user: string };
  /** The tables agents will see. */
  tables: DatabaseTable[];
  /** How many tables are hidden: they are not in `tables`. */
  hiddenTables: number;
  /** Only the first tables are listed. */
  truncated?: true;
  database: Database;
}

/** `tools.databases.test` when the database did not answer: an answer, not an error. */
export interface DatabaseTestFailed {
  connected: false;
  /** Such as `DB_AUTH_FAILED`, `DB_UNREACHABLE`, `DB_TIMEOUT`, `DB_HOST_UNRESOLVED` or `DB_SSL_CERTIFICATE`, with what to check. */
  error: { code: string; message: string };
  database: Database;
}

export type DatabaseTestResult = DatabaseTestConnected | DatabaseTestFailed;

/** A table of the schema, hidden ones included. */
export interface DatabaseSchemaTable extends DatabaseTable {
  schema: string;
  /** The table's own name, without its schema. */
  table: string;
  hidden: boolean;
}

/** A column of one table, hidden ones included. */
export interface DatabaseColumn {
  name: string;
  /** As the server names it, such as `integer` or `varchar(255)`. */
  type: string;
  nullable: boolean;
  primaryKey?: true;
  /** The column it points to, as `table.column`. */
  references?: string;
  default?: string;
  comment?: string;
  hidden: boolean;
}

/** `tools.databases.schema` without `table`: every table. */
export interface DatabaseSchemaTables {
  tables: DatabaseSchemaTable[];
  /** Only the first tables are listed. */
  truncated?: true;
}

/** `tools.databases.schema` with `table`: its columns. */
export interface DatabaseSchemaColumns {
  table: string;
  schema: string;
  columns: DatabaseColumn[];
}

export type DatabaseSchema = DatabaseSchemaTables | DatabaseSchemaColumns;

export interface DatabaseSchemaParams {
  /** One table, as `table` or `schema.table`, as the list of tables names it. Without it, every table. */
  table?: string;
}

/** The first page of a query: one SELECT, up to 10 000 characters. */
export interface DatabaseQueryFirstPage {
  sql: string;
  /** 1 to 200. Default: the connection's `pageSize`. */
  pageSize?: number;
}

/** The next page of a query: the `nextCursor` of the previous one, as it came. */
export interface DatabaseQueryNextPage {
  cursor: string;
}

export type DatabaseQueryParams = DatabaseQueryFirstPage | DatabaseQueryNextPage;

/** One page of a query. */
export interface DatabaseQueryPage {
  /** The SELECT's columns, in order. */
  columns: string[];
  /** Each row as a list of values, in the order of `columns`. A value over 1 000 characters comes cut. */
  rows: unknown[][];
  rowCount: number;
  hasMore: boolean;
  /** Present when `hasMore`: send it as `cursor` for the next page. It lasts 30 minutes (`CURSOR_EXPIRED` after that: run the query again). */
  nextCursor?: string;
  /** Such as a page cut to stay under the size limit, or a query without `ORDER BY`. */
  notes?: string[];
}

export interface DatabaseDeletion {
  id: string;
  deleted: true;
}
