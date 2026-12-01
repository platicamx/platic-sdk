import { inspect } from "node:util";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  ConflictError,
  DATABASE_ENGINES,
  InvalidRequestError,
  NotFoundError,
  PermissionDeniedError,
  Platic,
  PlaticTimeoutError,
  ServiceUnavailableError,
  type ClientOptions,
  type Database,
  type DatabaseDeletion,
  type DatabaseQueryPage,
  type DatabaseSchemaColumns,
  type DatabaseSchemaTables,
  type DatabaseTestResult,
  type PlaticApiError,
} from "../../src/index.js";
import { REDACTED } from "../../src/core/redact.js";
import { calls, dropped, fail, failWith, fakeFetch, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

/** A password long enough to look real, with characters a connection string has to encode. */
const PASSWORD = "synthetic-db-p@ss:w/rd-7f3c";
const ENCODED = encodeURIComponent(PASSWORD);
const CONNECTION_STRING = `postgres://readonly:${ENCODED}@db.example.com:5432/store?sslmode=require`;

const DB: Database = {
  id: "db_1",
  name: "store",
  description: "Orders and customers",
  engine: "postgres",
  host: "db.example.com",
  port: 5432,
  database: "store",
  user: "readonly",
  ssl: "require",
  status: "enabled",
  hiddenTables: ["payments"],
  hiddenColumns: ["customers.phone"],
  pageSize: 50,
  timeoutSeconds: 5,
  password: { state: "authorized", secretId: "secret_1", secretName: "Password of store" },
  tools: [
    { id: "db_1_list_tables", name: "db_store_list_tables", tool: "list_tables" },
    { id: "db_1_describe_table", name: "db_store_describe_table", tool: "describe_table" },
    { id: "db_1_query", name: "db_store_query", tool: "query" },
    { id: "db_1_next_page", name: "db_store_next_page", tool: "next_page" },
  ],
  lastTest: { ok: true, at: "2026-11-13T18:00:00.000Z", version: "PostgreSQL 16.4", tableCount: 3 },
  createdAt: "2026-11-13T17:00:00.000Z",
  updatedAt: "2026-11-13T18:00:00.000Z",
  nextStep: "Ready. Give its tools to an agent.",
};

/** Everything a developer or an error reporter could print of an error. */
const everythingOf = (error: unknown) => [String(error), (error as Error).stack ?? "", JSON.stringify(error), inspect(error, { depth: 10, showHidden: true })].join("\n");

afterEach(() => {
  vi.useRealTimers();
});

describe("tools.databases", () => {
  it("list returns every connection, in the client's workspace", async () => {
    const { fetch, sent } = fakeFetch(ok([{ ...DB, password: { state: "bound", secretId: "secret_1" }, nextStep: undefined }]));
    const list = await client(fetch, { workspace: "ws_2" }).tools.databases.list();
    expectTypeOf(list).toEqualTypeOf<Database[]>();
    expect(list[0]).toMatchObject({ id: "db_1", password: { state: "bound" } });
    expect(calls(sent)).toEqual(["GET /v1/tools/databases"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ workspace: "ws_2" });
    expect([...DATABASE_ENGINES]).toEqual(["postgres", "mysql"]);
  });

  it("create sends the connection once, without a retry key, and accepts the API's 201", async () => {
    const created = { ...DB, lastTest: null };
    const { fetch, sent } = fakeFetch(ok(created, 201));
    const params = { name: "store", connectionString: CONNECTION_STRING, hiddenColumns: ["customers.phone"], pageSize: 100 };
    const database = await client(fetch).tools.databases.create(params);
    expectTypeOf(database).toEqualTypeOf<Database>();
    expect(database).toEqual(created);
    expect(calls(sent)).toEqual(["POST /v1/tools/databases"]);
    expect(sent[0]!.body).toEqual(params);
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(sent[0]!.url.href).not.toContain(ENCODED);
  });

  it("a password that could not be stored is an answer, not an error", async () => {
    const saved = { ...DB, password: { state: "none" as const }, passwordError: { code: "FORBIDDEN", message: "This credential may not store secrets." } };
    const { fetch } = fakeFetch(ok(saved, 201));
    await expect(
      client(fetch).tools.databases.create({ name: "store", engine: "mysql", host: "db.example.com", database: "store", user: "readonly", password: PASSWORD }),
    ).resolves.toMatchObject({
      passwordError: { code: "FORBIDDEN" },
    });
  });

  it("get, update, delete, enable and pause use the connection's routes", async () => {
    const deletion: DatabaseDeletion = { id: "db 1", deleted: true };
    const { fetch, sent } = fakeFetch(ok(DB), ok({ ...DB, password: { state: "none" } }), ok(deletion), ok(DB), ok({ ...DB, status: "paused" }));
    const databases = client(fetch).tools.databases;
    await expect(databases.get("db 1")).resolves.toEqual(DB);
    await expect(databases.update("db 1", { passwordSecretId: null, hiddenTables: [] })).resolves.toMatchObject({ password: { state: "none" } });
    const gone = await databases.delete("db 1");
    expectTypeOf(gone).toEqualTypeOf<DatabaseDeletion>();
    expect(gone).toEqual(deletion);
    await databases.enable("db 1");
    await expect(databases.pause("db 1")).resolves.toMatchObject({ status: "paused" });
    expect(calls(sent)).toEqual([
      "GET /v1/tools/databases/db%201",
      "PATCH /v1/tools/databases/db%201",
      "DELETE /v1/tools/databases/db%201",
      "POST /v1/tools/databases/db%201/enable",
      "POST /v1/tools/databases/db%201/pause",
    ]);
    expect(sent.map((request) => request.body)).toEqual([undefined, { passwordSecretId: null, hiddenTables: [] }, undefined, undefined, undefined]);
  });

  it("test answers both outcomes: the tables it sees, or why it did not connect", async () => {
    const connected = {
      connected: true,
      server: { version: "PostgreSQL 16.4", database: "store", user: "readonly" },
      tables: [{ name: "orders", type: "table", approxRows: 1200 }],
      hiddenTables: 1,
      database: DB,
    };
    const failed = {
      connected: false,
      error: { code: "DB_AUTH_FAILED", message: "Wrong user or password." },
      database: { ...DB, lastTest: { ok: false, at: null, code: "DB_AUTH_FAILED" } },
    };
    const { fetch, sent } = fakeFetch(ok(connected), ok(failed));
    const databases = client(fetch).tools.databases;
    const first = await databases.test("db_1");
    expectTypeOf(first).toEqualTypeOf<DatabaseTestResult>();
    expect(first.connected && first.tables.map((table) => table.name)).toEqual(["orders"]);
    const second = await databases.test("db_1");
    expect(second.connected ? null : second.error.code).toBe("DB_AUTH_FAILED");
    expect(calls(sent)).toEqual(["POST /v1/tools/databases/db_1/test", "POST /v1/tools/databases/db_1/test"]);
  });

  it("schema lists every table, or the columns of one, hidden ones marked", async () => {
    const tables: DatabaseSchemaTables = { tables: [{ name: "payments", type: "table", schema: "public", table: "payments", hidden: true }] };
    const columns: DatabaseSchemaColumns = {
      table: "orders",
      schema: "sales",
      columns: [{ name: "id", type: "integer", nullable: false, primaryKey: true, hidden: false }],
    };
    const { fetch, sent } = fakeFetch(ok(tables), ok(columns));
    const databases = client(fetch).tools.databases;
    const all = await databases.schema("db_1");
    expectTypeOf(all).toEqualTypeOf<DatabaseSchemaTables>();
    expect(all.tables[0]!.hidden).toBe(true);
    const one = await databases.schema("db_1", { table: "sales.orders" });
    expectTypeOf(one).toEqualTypeOf<DatabaseSchemaColumns>();
    expect(one.columns[0]!.primaryKey).toBe(true);
    expect(calls(sent)).toEqual(["GET /v1/tools/databases/db_1/schema", "GET /v1/tools/databases/db_1/schema"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({});
    expect(Object.fromEntries(sent[1]!.url.searchParams)).toEqual({ table: "sales.orders" });
  });

  it("query sends the SELECT, then only the cursor of the page before", async () => {
    const first: DatabaseQueryPage = { columns: ["id", "total"], rows: [[1, 120.5]], rowCount: 1, hasMore: true, nextCursor: "cursor-1" };
    const { fetch, sent } = fakeFetch(ok(first), ok({ columns: ["id", "total"], rows: [[2, 80]], rowCount: 1, hasMore: false }));
    const databases = client(fetch).tools.databases;
    const page = await databases.query("db_1", { sql: "SELECT id, total FROM orders ORDER BY id", pageSize: 1 });
    expectTypeOf(page).toEqualTypeOf<DatabaseQueryPage>();
    await databases.query("db_1", { cursor: page.nextCursor! });
    expect(calls(sent)).toEqual(["POST /v1/tools/databases/db_1/query", "POST /v1/tools/databases/db_1/query"]);
    expect(sent.map((request) => request.body)).toEqual([{ sql: "SELECT id, total FROM orders ORDER BY id", pageSize: 1 }, { cursor: "cursor-1" }]);
  });

  it("iterateQuery reads every row, page after page, until the API stops giving a cursor", async () => {
    const { fetch, sent } = fakeFetch(
      ok({ columns: ["id"], rows: [[1], [2]], rowCount: 2, hasMore: true, nextCursor: "cursor-1" }),
      ok({ columns: ["id"], rows: [[3]], rowCount: 1, hasMore: true, nextCursor: "cursor-2" }),
      ok({ columns: ["id"], rows: [], rowCount: 0, hasMore: false }),
    );
    const rows: unknown[][] = [];
    for await (const row of client(fetch).tools.databases.iterateQuery("db_1", { sql: "SELECT id FROM orders ORDER BY id", pageSize: 2 })) rows.push(row);
    expect(rows).toEqual([[1], [2], [3]]);
    expect(sent.map((request) => request.body)).toEqual([{ sql: "SELECT id FROM orders ORDER BY id", pageSize: 2 }, { cursor: "cursor-1" }, { cursor: "cursor-2" }]);
  });

  it("create, update and delete are sent once: never retried, not even after a lost answer or a 503", async () => {
    for (const reply of [dropped(), fail(503, "TRANSPORT_UNAVAILABLE", "Databases are not available right now.")]) {
      const { fetch, sent } = fakeFetch(reply);
      const databases = client(fetch).tools.databases;
      await expect(databases.create({ name: "store", connectionString: CONNECTION_STRING })).rejects.toMatchObject({ request: { attempts: 1 } });
      await expect(databases.update("db_1", { password: PASSWORD })).rejects.toMatchObject({ request: { attempts: 1 } });
      await expect(databases.delete("db_1")).rejects.toMatchObject({ request: { attempts: 1 } });
      expect(calls(sent)).toEqual(["POST /v1/tools/databases", "PATCH /v1/tools/databases/db_1", "DELETE /v1/tools/databases/db_1"]);
      expect(sent.every((request) => request.headers["idempotency-key"] === undefined)).toBe(true);
    }
  });

  it("enable, pause, test, schema and query end the same when repeated: retried as they are, without a key", async () => {
    const page = { columns: ["id"], rows: [], rowCount: 0, hasMore: false };
    const { fetch, sent } = fakeFetch(
      fail(503, "TRANSPORT_UNAVAILABLE"),
      ok(DB),
      dropped(),
      ok(DB),
      fail(503, "TRANSPORT_UNAVAILABLE"),
      ok({ connected: false, error: { code: "DB_TIMEOUT", message: "Timed out." }, database: DB }),
      dropped(),
      ok({ tables: [] }),
      fail(503, "TRANSPORT_UNAVAILABLE"),
      ok(page),
    );
    const databases = client(fetch).tools.databases;
    await databases.enable("db_1");
    await databases.pause("db_1");
    await databases.test("db_1");
    await databases.schema("db_1");
    await databases.query("db_1", { sql: "SELECT id FROM orders" });
    expect(calls(sent)).toEqual([
      "POST /v1/tools/databases/db_1/enable",
      "POST /v1/tools/databases/db_1/enable",
      "POST /v1/tools/databases/db_1/pause",
      "POST /v1/tools/databases/db_1/pause",
      "POST /v1/tools/databases/db_1/test",
      "POST /v1/tools/databases/db_1/test",
      "GET /v1/tools/databases/db_1/schema",
      "GET /v1/tools/databases/db_1/schema",
      "POST /v1/tools/databases/db_1/query",
      "POST /v1/tools/databases/db_1/query",
    ]);
    expect(sent.every((request) => request.headers["idempotency-key"] === undefined)).toBe(true);
  });

  for (const [name, call] of [
    ["test", (p: Platic) => p.tools.databases.test("db_1")],
    ["schema", (p: Platic) => p.tools.databases.schema("db_1", { table: "orders" })],
    ["query", (p: Platic) => p.tools.databases.query("db_1", { sql: "SELECT id FROM orders" })],
  ] as const) {
    it(`${name} waits 70 s, longer than the API gives the database, unless the call says otherwise`, async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { fetch } = fakeFetch("hang");
      let outcome: unknown = "pending";
      const pending = call(client(fetch, { timeoutMs: 15, maxRetries: 0 })).then(
        () => (outcome = "answered"),
        (error: unknown) => (outcome = error),
      );
      await vi.advanceTimersByTimeAsync(69_999);
      expect(outcome).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(outcome).toBeInstanceOf(PlaticTimeoutError);
    });
  }

  it("a call's own timeoutMs wins over the 70 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    const pending = client(fetch, { maxRetries: 0 })
      .tools.databases.query("db_1", { sql: "SELECT 1" }, { timeoutMs: 5_000 })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await pending).toBeInstanceOf(PlaticTimeoutError);
  });

  it("the API's refusals keep their code and class", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_CONFIG", "That host is private.", { data: { field: "host" } }),
      fail(400, "SQL_COLUMNS_REQUIRED", "customers has hidden columns: name its columns instead of *."),
      failWith(400, {
        code: "INVALID_REQUEST",
        message: "Invalid request",
        issues: [{ path: ["pageSize"], code: "too_big", message: "Number must be less than or equal to 200" }],
      }),
      fail(403, "INSUFFICIENT_SCOPE", "The token can only read."),
      fail(404, "TABLE_NOT_AVAILABLE", "That table does not exist or is hidden."),
      fail(409, "LIMIT_REACHED", "This workspace already has 20 database connections."),
      fail(409, "DB_AUTH_FAILED", "Wrong user or password."),
      fail(503, "TRANSPORT_UNAVAILABLE", "Databases are not available right now."),
    );
    const databases = client(fetch, { maxRetries: 0 }).tools.databases;
    const privateHost = (await databases
      .create({ name: "store", engine: "postgres", host: "10.0.0.5", database: "store", user: "readonly" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(privateHost).toBeInstanceOf(InvalidRequestError);
    expect(privateHost).toMatchObject({ code: "INVALID_CONFIG", details: { data: { field: "host" } } });
    await expect(databases.query("db_1", { sql: "SELECT * FROM customers" })).rejects.toMatchObject({ code: "SQL_COLUMNS_REQUIRED" });
    const tooMany = (await databases.query("db_1", { sql: "SELECT 1", pageSize: 500 }).catch((e: unknown) => e)) as InvalidRequestError;
    expect(tooMany.issues[0]).toMatchObject({ path: ["pageSize"] });
    await expect(databases.schema("db_1")).rejects.toBeInstanceOf(PermissionDeniedError);
    const missing = await databases.schema("db_1", { table: "payments" }).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(missing).toMatchObject({ code: "TABLE_NOT_AVAILABLE" });
    const full = await databases.create({ name: "other", connectionString: CONNECTION_STRING }).catch((e: unknown) => e);
    expect(full).toBeInstanceOf(ConflictError);
    expect(full).toMatchObject({ code: "LIMIT_REACHED" });
    await expect(databases.query("db_1", { sql: "SELECT 1" })).rejects.toMatchObject({ code: "DB_AUTH_FAILED", status: 409 });
    await expect(databases.test("db_1")).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it("the password never appears in an error, as sent, inside the connection string or decoded", async () => {
    const echo = failWith(400, {
      code: "INVALID_CONNECTION_STRING",
      message: `Could not read ${CONNECTION_STRING}`,
      issues: [{ path: ["password"], message: `received ${PASSWORD}` }],
      received: { encoded: ENCODED, decoded: PASSWORD },
    });
    const answered = (await client(fakeFetch(echo).fetch)
      .tools.databases.create({ name: "store", connectionString: CONNECTION_STRING })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(answered).toBeInstanceOf(InvalidRequestError);
    expect(answered.message).toBe(`Could not read ${REDACTED}`);
    expect(answered.issues[0]).toMatchObject({ message: `received ${REDACTED}` });
    expect(answered.details).toMatchObject({ received: { encoded: REDACTED, decoded: REDACTED } });
    expect(answered.request).toEqual({ operation: "createDatabase", method: "POST", path: "/v1/tools/databases", attempts: 1 });
    for (const secret of [PASSWORD, ENCODED, CONNECTION_STRING]) expect(everythingOf(answered)).not.toContain(secret);

    const failing = (async (_url: unknown, init?: RequestInit) => {
      throw new TypeError(`socket closed while sending ${String(init?.body)}`);
    }) as typeof fetch;
    const lost = (await client(failing)
      .tools.databases.update("db_1", { password: PASSWORD })
      .catch((e: unknown) => e)) as PlaticApiError;
    expect((lost.cause as Error).message).toContain(REDACTED);
    expect(everythingOf(lost)).not.toContain(PASSWORD);
  });
});
