import { describe, expect, it } from "vitest";
import {
  ConflictError,
  FileJobTimeoutError,
  GoneError,
  InvalidRequestError,
  NotFoundError,
  PermissionDeniedError,
  Platic,
  PlaticAbortError,
  PlaticUploadError,
  PlaticUsageError,
  RateLimitError,
  ServiceUnavailableError,
  type ClientOptions,
} from "../../src/index.js";
import { calls, dropped, fail, fakeFetch, json, legacyFail, noContent, ok, page, type SentRequest } from "./fake-fetch.js";

const fast: Partial<ClientOptions> = { retryDelayMs: 1, maxRetryDelayMs: 50 };
const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, ...fast, ...options });

const MiB = 1_048_576;
const fileId = "file_1";
const uploadId = "up_1";
const SESSION = "https://storage.googleapis.com/upload/storage/v1/b/bucket/o?uploadType=resumable&upload_id=secret-1";
const SESSION_2 = "https://storage.googleapis.com/upload/storage/v1/b/bucket/o?uploadType=resumable&upload_id=secret-2";
const FILE = {
  fileId,
  title: "Precios",
  description: "",
  kind: "url",
  lifecycle: "available",
  activeVersionId: "v_1",
  pipelineStatus: "ready",
  latestUploadId: uploadId,
  attachmentCount: 2,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  sourceUrl: "https://example.com/precios",
  refresh: { intervalHours: 24, nextRunAt: "2026-11-02T00:00:00.000Z", lastRunAt: null, lastResult: null, lastError: null },
};
const LINK = { agentId: "a1", fileId, state: "active", attachedAt: "2026-11-01T00:00:00.000Z", activateOnReady: false };
const ACCEPTED = { accepted: true, fileId, uploadId, link: null, statusUrl: `/v1/files/${fileId}/jobs/${uploadId}` };
const job = (status: string, extra: Record<string, unknown> = {}) => ({
  fileId,
  uploadId,
  status,
  terminal: status === "ready" || status === "failed",
  hasUsableContent: status === "ready",
  activeVersionId: status === "ready" ? "v_2" : null,
  error: status === "failed" ? { code: "PROCESSING_FAILED", message: "No pudimos leer el documento" } : null,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  moderation: { status: "pending", reasonCode: null, message: null, checkedAt: null, policyVersion: null },
  ...extra,
});
const fileAnswer = (file: object = FILE) => ok(file);
const accepted = (upload: string | null | undefined) =>
  json(
    202,
    upload === undefined
      ? { status: "success", data: ACCEPTED }
      : { status: "success", data: ACCEPTED, upload: upload && { method: "PUT", sessionUri: upload, admissionExpiresAt: "2026-11-01T01:00:00.000Z" } },
  );
const stored = () => new Response(JSON.stringify({ name: "source" }), { status: 200 });
const bytes = (size: number, fill = 7) => new Uint8Array(size).fill(fill);
const decoded = (request: SentRequest) => new Uint8Array(Buffer.from((request.body as { contentBase64: string }).contentBase64, "base64"));
/** Byte for byte (a deep `toEqual` over megabytes is slow). */
const sameBytes = (actual: Uint8Array | undefined, expected: Uint8Array) => expect(actual !== undefined && Buffer.from(actual).equals(Buffer.from(expected))).toBe(true);
const noConcurrencyHeaders = (sent: SentRequest[]) => expect(sent.every((r) => r.headers["if-match"] === undefined)).toBe(true);

describe("createText and createUrl", () => {
  it("createText sends the text, the title and the attachment, and returns data", async () => {
    const { fetch, sent } = fakeFetch(accepted(undefined));
    const result = await client(fetch).files.createText({ title: "Horarios", text: "Lunes a viernes", attachment: { agentId: "a1" } });
    expect(result).toEqual(ACCEPTED);
    expect(calls(sent)).toEqual(["POST /v1/files"]);
    expect(sent[0]!.body).toEqual({ type: "text", title: "Horarios", text: "Lunes a viernes", attachment: { agentId: "a1" } });
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
  });

  it("createUrl sends refresh; a create without title lets the engine name the file", async () => {
    const { fetch, sent } = fakeFetch(accepted(undefined));
    await client(fetch).files.createUrl({ url: "https://example.com/faq", refresh: { intervalHours: 24 }, attachment: { agentId: "a1" } });
    expect(sent[0]!.body).toEqual({ type: "url", url: "https://example.com/faq", refresh: { intervalHours: 24 }, attachment: { agentId: "a1" } });
  });
});

describe("createFile: inline up to 1 MiB, an upload session above", () => {
  it("sends a file of exactly 1 MiB inline as base64, with the type from its extension", async () => {
    const { fetch, sent } = fakeFetch(accepted(undefined));
    const data = bytes(MiB, 3);
    await expect(client(fetch).files.createFile({ data, fileName: "Manual.PDF" })).resolves.toEqual(ACCEPTED);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.method).toBe("POST");
    expect(sent[0]!.url.pathname).toBe("/v1/files");
    expect(sent[0]!.body).toMatchObject({ type: "file", fileName: "Manual.PDF", contentType: "application/pdf" });
    expect(sent[0]!.body).not.toHaveProperty("title");
    sameBytes(decoded(sent[0]!), data);
  });

  it("takes a Uint8Array, a Node Buffer, an ArrayBuffer or a Blob (whose type wins, without parameters)", async () => {
    const source = bytes(10, 9);
    for (const [data, contentType] of [
      [source, "text/markdown"],
      [Buffer.from(source), "text/markdown"],
      [source.slice().buffer, "text/markdown"],
      [new Blob([source], { type: "Text/Plain; charset=utf-8" }), "text/plain"],
    ] as const) {
      const { fetch, sent } = fakeFetch(accepted(undefined));
      await client(fetch).files.createFile({ data, fileName: "notas.md", title: "Notas" });
      expect(sent[0]!.body).toMatchObject({ type: "file", title: "Notas", fileName: "notas.md", contentType });
      sameBytes(decoded(sent[0]!), source);
    }
  });

  it("opens an upload session above 1 MiB and PUTs the bytes there, without the API key", async () => {
    const { fetch, sent } = fakeFetch(accepted(SESSION), stored());
    const data = bytes(MiB + 1, 5);
    const result = await client(fetch).files.createFile({ data, fileName: "catalogo.pdf", attachment: { agentId: "a1" } });
    expect(result).toEqual(ACCEPTED);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.url.pathname).toBe("/v1/files/upload");
    expect(sent[0]!.body).toEqual({ fileName: "catalogo.pdf", contentType: "application/pdf", byteSize: MiB + 1, attachment: { agentId: "a1" } });
    const put = sent[1]!;
    expect(put.method).toBe("PUT");
    expect(put.url.href).toBe(SESSION);
    expect(put.headers).toEqual({ "content-type": "application/pdf", "content-length": String(MiB + 1) });
    sameBytes(put.bytes, data);
  });

  it("a transient failure of the PUT asks again, with the same retry key, for a fresh session of the same file", async () => {
    const { fetch, sent } = fakeFetch(accepted(SESSION), new Response("busy", { status: 503 }), accepted(SESSION_2), dropped(), accepted(SESSION), stored());
    await expect(client(fetch, { maxRetries: 2 }).files.createFile({ data: bytes(2 * MiB), fileName: "a.pdf" })).resolves.toEqual(ACCEPTED);
    expect(sent.map((r) => `${r.method} ${r.url.host}`)).toEqual([
      "POST api.example.test",
      "PUT storage.googleapis.com",
      "POST api.example.test",
      "PUT storage.googleapis.com",
      "POST api.example.test",
      "PUT storage.googleapis.com",
    ]);
    const keys = sent.filter((r) => r.method === "POST").map((r) => r.headers["idempotency-key"]);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
    expect(sent[3]!.url.href).toBe(SESSION_2);
  });

  it("a refused PUT is not retried: PlaticUploadError names the file, never the session URL", async () => {
    const { fetch, sent } = fakeFetch(accepted(SESSION), new Response("<Error>Forbidden</Error>", { status: 403 }));
    const error = (await client(fetch)
      .files.createFile({ data: bytes(2 * MiB), fileName: "a.pdf" })
      .catch((e: unknown) => e)) as PlaticUploadError;
    expect(error).toBeInstanceOf(PlaticUploadError);
    expect(error).toMatchObject({ status: 403, fileId, uploadId, request: { operation: "createUpload", method: "PUT", attempts: 1 } });
    expect(JSON.stringify({ message: error.message, request: error.request })).not.toContain("secret-1");
    expect(sent).toHaveLength(2);
  });

  it("gives up after maxRetries failed PUTs", async () => {
    const { fetch, sent } = fakeFetch(accepted(SESSION), new Response("", { status: 500 }), accepted(SESSION_2), new Response("", { status: 500 }));
    const error = (await client(fetch, { maxRetries: 1 })
      .files.createFile({ data: bytes(2 * MiB), fileName: "a.pdf" })
      .catch((e: unknown) => e)) as PlaticUploadError;
    expect(error).toBeInstanceOf(PlaticUploadError);
    expect(error.status).toBe(500);
    expect(error.request.attempts).toBe(2);
    expect(sent).toHaveLength(4);
  });

  it("a session that is not offered (the bytes already arrived) uploads nothing", async () => {
    const { fetch, sent } = fakeFetch(accepted(null));
    await expect(client(fetch).files.createFile({ data: bytes(2 * MiB), fileName: "a.pdf" })).resolves.toEqual(ACCEPTED);
    expect(sent).toHaveLength(1);
  });

  it("refuses an empty file or one over 50 MiB before sending anything", async () => {
    const { fetch, sent } = fakeFetch(accepted(undefined));
    await expect(client(fetch).files.createFile({ data: new Uint8Array(0), fileName: "a.pdf" })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(client(fetch).files.createFile({ data: new Uint8Array(52_428_801), fileName: "a.pdf" })).rejects.toThrow(/50 MiB/);
    expect(sent).toHaveLength(0);
  });
});

describe("update and replace: by id, one request, no concurrency headers", () => {
  it("update is one PATCH with the fields you send", async () => {
    const { fetch, sent } = fakeFetch(fileAnswer({ ...FILE, title: "Precios 2027" }));
    const file = await client(fetch).files.update(fileId, { title: "Precios 2027" });
    expect(file.title).toBe("Precios 2027");
    expect(calls(sent)).toEqual([`PATCH /v1/files/${fileId}`]);
    expect(sent[0]!.body).toEqual({ title: "Precios 2027" });
    noConcurrencyHeaders(sent);
  });

  it("update turns refresh off with null", async () => {
    const { fetch, sent } = fakeFetch(fileAnswer());
    await client(fetch).files.update(fileId, { refresh: null });
    expect(sent[0]!.body).toEqual({ refresh: null });
  });

  it("refuses an update with nothing to change", async () => {
    const { fetch, sent } = fakeFetch(fileAnswer());
    await expect(client(fetch).files.update(fileId, {})).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });

  it("replace with a large file sends an upload replacement, then PUTs the bytes", async () => {
    const { fetch, sent } = fakeFetch(accepted(SESSION), stored());
    const data = bytes(3 * MiB);
    await expect(client(fetch).files.replace(fileId, { type: "file", data, fileName: "nuevo.docx", title: "Nuevo" })).resolves.toEqual(ACCEPTED);
    expect(sent[0]).toMatchObject({ method: "PATCH" });
    expect(sent[0]!.url.pathname).toBe(`/v1/files/${fileId}`);
    expect(sent[0]!.body).toEqual({
      title: "Nuevo",
      replacement: { type: "upload", fileName: "nuevo.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", byteSize: 3 * MiB },
    });
    sameBytes(sent[1]!.bytes, data);
    noConcurrencyHeaders(sent);
  });

  it("replace with text or a URL is one PATCH", async () => {
    const { fetch, sent } = fakeFetch(accepted(undefined));
    await expect(client(fetch).files.replace(fileId, { type: "url", url: "https://example.com/nuevo" })).resolves.toEqual(ACCEPTED);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toEqual({ replacement: { type: "url", url: "https://example.com/nuevo" } });
  });

  it("a 503 on the PATCH repeats the very same PATCH", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "KNOWLEDGE_ENGINE_UNAVAILABLE"), fileAnswer());
    await client(fetch).files.update(fileId, { refresh: { intervalHours: 168 } });
    expect(sent.map((r) => r.method)).toEqual(["PATCH", "PATCH"]);
    expect(sent[1]!.headers).toEqual(sent[0]!.headers);
    expect(sent[1]!.body).toEqual({ refresh: { intervalHours: 168 } });
  });

  it("a 503 KNOWLEDGE_ENGINE_UNAVAILABLE on a create or a replacement is repeated with the same retry key, never without it", async () => {
    const unfinished = () => fail(503, "KNOWLEDGE_ENGINE_UNAVAILABLE", "The library did not finish", { fileId });
    for (const call of [
      (p: Platic) => p.files.createText({ text: "Envíos en cinco días." }),
      (p: Platic) => p.files.createUrl({ url: "https://example.com/faq" }),
      (p: Platic) => p.files.createFile({ data: bytes(10), fileName: "notas.txt" }),
      (p: Platic) => p.files.replace(fileId, { type: "text", text: "Nuevo" }),
    ]) {
      const { fetch, sent } = fakeFetch(unfinished(), unfinished(), accepted(undefined));
      await expect(call(client(fetch, { maxRetries: 2 }))).resolves.toEqual(ACCEPTED);
      expect(sent).toHaveLength(3);
      const keys = sent.map((r) => r.headers["idempotency-key"]);
      expect(keys[0]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
      expect(new Set(keys).size).toBe(1);
    }
  });

  it("a lost answer to a create is sent again with the same retry key", async () => {
    const { fetch, sent } = fakeFetch(dropped(), accepted(undefined));
    await client(fetch).files.createText({ text: "Envíos en cinco días." });
    expect(sent).toHaveLength(2);
    expect(sent[1]!.headers["idempotency-key"]).toBe(sent[0]!.headers["idempotency-key"]);
    expect(sent[0]!.body).toEqual({ type: "text", text: "Envíos en cinco días." });
  });
});

describe("reprocess and suggestMetadata", () => {
  it("reprocess posts an empty body and is retried with its key", async () => {
    const { fetch, sent } = fakeFetch(fail(500, "INTERNAL_ERROR"), accepted(undefined));
    await expect(client(fetch).files.reprocess(fileId)).resolves.toEqual(ACCEPTED);
    expect(calls(sent)).toEqual([`POST /v1/files/${fileId}/reprocess`, `POST /v1/files/${fileId}/reprocess`]);
    expect(sent[0]!.body).toEqual({});
    expect(sent[1]!.headers).toEqual(sent[0]!.headers);
  });

  it("suggestMetadata is sent once: each attempt is a model call", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "INTERNAL_ERROR", "El modelo no respondió"), ok({ title: "t", description: "d" }));
    await expect(client(fetch).files.suggestMetadata(fileId)).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toEqual({});
  });

  it("suggestMetadata sends the fields and returns data", async () => {
    const { fetch, sent } = fakeFetch(ok({ title: "Precios", description: "Lista" }));
    await expect(client(fetch).files.suggestMetadata(fileId, { fields: ["title"] })).resolves.toEqual({ title: "Precios", description: "Lista" });
    expect(calls(sent)).toEqual([`POST /v1/files/${fileId}/metadata/suggestion`]);
    expect(sent[0]!.body).toEqual({ fields: ["title"] });
  });

  for (const code of ["FILE_JOB_IN_PROGRESS", "SOURCE_UNAVAILABLE", "KNOWLEDGE_NOT_ENABLED"]) {
    it(`409 ${code} is never retried`, async () => {
      const { fetch, sent } = fakeFetch(fail(409, code), accepted(undefined));
      await expect(client(fetch).files.reprocess(fileId)).rejects.toMatchObject({ status: 409, code });
      expect(sent).toHaveLength(1);
    });
  }
});

describe("waitForJob", () => {
  it("reads until the job is terminal and returns it", async () => {
    const { fetch, sent } = fakeFetch(ok(job("queued")), ok(job("parsing")), ok(job("ready", { trigger: "refresh", result: "unchanged" })));
    const done = await client(fetch).files.waitForJob(fileId, uploadId, { intervalMs: 5 });
    expect(done).toMatchObject({ status: "ready", terminal: true, trigger: "refresh", result: "unchanged" });
    expect(sent).toHaveLength(3);
    expect(sent.every((r) => r.url.pathname === `/v1/files/${fileId}/jobs/${uploadId}`)).toBe(true);
  });

  it("returns a failed job instead of throwing", async () => {
    const { fetch } = fakeFetch(ok(job("failed")));
    await expect(client(fetch).files.waitForJob(fileId, uploadId)).resolves.toMatchObject({ status: "failed", error: { code: "PROCESSING_FAILED" } });
  });

  it("gives up after timeoutMs with the last state", async () => {
    const { fetch, sent } = fakeFetch(ok(job("embedding")));
    const error = (await client(fetch)
      .files.waitForJob(fileId, uploadId, { intervalMs: 5, timeoutMs: 40 })
      .catch((e: unknown) => e)) as FileJobTimeoutError;
    expect(error).toBeInstanceOf(FileJobTimeoutError);
    expect(error).toMatchObject({ fileId, uploadId, lastJob: { status: "embedding" } });
    expect(error.waitedMs).toBeGreaterThanOrEqual(40);
    expect(sent.length).toBeGreaterThan(1);
  });

  it("stops at once when the signal aborts", async () => {
    const { fetch } = fakeFetch(ok(job("queued")));
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    const error = await client(fetch)
      .files.waitForJob(fileId, uploadId, { intervalMs: 1_000, signal: controller.signal })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaticAbortError);
  });

  it("agents.files.waitForJob reads through that agent until the job is terminal", async () => {
    const { fetch, sent } = fakeFetch(ok(job("parsing")), ok(job("ready")));
    await expect(client(fetch).agents.files.waitForJob("a 1", fileId, uploadId, { intervalMs: 5 })).resolves.toMatchObject({ status: "ready" });
    expect(sent).toHaveLength(2);
    expect(sent.every((r) => r.method === "GET" && r.url.pathname === `/v1/agents/a%201/files/${fileId}/jobs/${uploadId}`)).toBe(true);
  });

  it("refuses a wait that is not a positive number", async () => {
    const { fetch } = fakeFetch(ok(job("ready")));
    await expect(client(fetch).files.waitForJob(fileId, uploadId, { intervalMs: 0 })).rejects.toBeInstanceOf(PlaticUsageError);
  });

  it("job and agents.files.job read one state", async () => {
    const { fetch, sent } = fakeFetch(ok(job("ready")));
    await client(fetch).files.job(fileId, uploadId);
    await client(fetch).agents.files.job("a1", fileId, uploadId);
    expect(calls(sent)).toEqual([`GET /v1/files/${fileId}/jobs/${uploadId}`, `GET /v1/agents/a1/files/${fileId}/jobs/${uploadId}`]);
  });
});

describe("delete: the confirmation token", () => {
  const confirmed = { ...FILE, affectedAgents: { data: [{ agentId: "a1", displayName: "" }], nextPageToken: null, total: 1, confirmationToken: "tok-7" } };
  const deleting = json(202, { status: "success", data: { fileId, lifecycle: "deleting", operationId: "op_1" } });

  it("reads include=affectedAgents, then deletes with its token", async () => {
    const { fetch, sent } = fakeFetch(fileAnswer(confirmed), deleting);
    await expect(client(fetch).files.delete(fileId)).resolves.toEqual({ fileId, lifecycle: "deleting", operationId: "op_1" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ include: "affectedAgents" });
    expect(sent[1]).toMatchObject({ method: "DELETE", body: { confirmationToken: "tok-7" } });
    expect(sent[1]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
    noConcurrencyHeaders(sent);
  });

  it("with your token it only deletes", async () => {
    const { fetch, sent } = fakeFetch(deleting);
    await client(fetch).files.delete(fileId, { confirmationToken: "tok" });
    expect(calls(sent)).toEqual([`DELETE /v1/files/${fileId}`]);
    expect(sent[0]!.body).toEqual({ confirmationToken: "tok" });
  });

  it("a file already being deleted returns its deletion without a new call", async () => {
    const { fetch, sent } = fakeFetch(fileAnswer({ ...FILE, lifecycle: "deleting", deletion: { operationId: "op_0", status: "pending" } }));
    await expect(client(fetch).files.delete(fileId)).resolves.toEqual({ fileId, lifecycle: "deleting", operationId: "op_0" });
    expect(sent).toHaveLength(1);
  });

  it("without a token from the API (too many agents) nothing is deleted", async () => {
    const { fetch, sent } = fakeFetch(fileAnswer({ ...confirmed, affectedAgents: { ...confirmed.affectedAgents, confirmationToken: null } }));
    await expect(client(fetch).files.delete(fileId)).rejects.toThrow(/no confirmation token/);
    expect(sent).toHaveLength(1);
  });

  it("204 (the deletion had finished) is null", async () => {
    const { fetch } = fakeFetch(noContent());
    await expect(client(fetch).files.delete(fileId, { confirmationToken: "tok" })).resolves.toBeNull();
  });
});

describe("agents.files: connect, setState, schedule, disconnect, list", () => {
  it("connect is one PUT without a body and returns the link", async () => {
    const { fetch, sent } = fakeFetch(ok(LINK, 201));
    await expect(client(fetch).agents.files.connect("a1", fileId)).resolves.toEqual(LINK);
    expect(calls(sent)).toEqual([`PUT /v1/agents/a1/files/${fileId}`]);
    expect(sent[0]!.body).toBeUndefined();
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-/);
  });

  it("connect with a state the new link does not have connects, then sets it", async () => {
    const { fetch, sent } = fakeFetch(ok(LINK, 201), ok({ ...LINK, state: "paused" }));
    await expect(client(fetch).agents.files.connect("a1", fileId, { state: "paused" })).resolves.toMatchObject({ state: "paused" });
    expect(calls(sent)).toEqual([`PUT /v1/agents/a1/files/${fileId}`, `PATCH /v1/agents/a1/files/${fileId}`]);
    expect(sent[1]!.body).toEqual({ state: "paused" });
  });

  it("connect with the state it already has is one request", async () => {
    const { fetch, sent } = fakeFetch(ok(LINK));
    await client(fetch).agents.files.connect("a1", fileId, { state: "active" });
    expect(sent).toHaveLength(1);
  });

  it("setState is one PATCH with { state }", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...LINK, state: "paused" }));
    await expect(client(fetch).agents.files.setState("a1", fileId, "paused")).resolves.toMatchObject({ state: "paused" });
    expect(calls(sent)).toEqual([`PATCH /v1/agents/a1/files/${fileId}`]);
    expect(sent[0]!.body).toEqual({ state: "paused" });
    noConcurrencyHeaders(sent);
  });

  it("schedule sends Dates as UTC with milliseconds, keeps a left-out date, and null clears both", async () => {
    const { fetch, sent } = fakeFetch(ok(LINK));
    await client(fetch).agents.files.schedule("a1", fileId, { pauseAt: new Date(Date.UTC(2026, 11, 24, 6)) });
    await client(fetch).agents.files.schedule("a1", fileId, { activateAt: "2026-12-01T09:00:00.000Z", pauseAt: null });
    await client(fetch).agents.files.schedule("a1", fileId, null);
    expect(sent.map((r) => r.body)).toEqual([
      { schedule: { pauseAt: "2026-12-24T06:00:00.000Z" } },
      { schedule: { activateAt: "2026-12-01T09:00:00.000Z", pauseAt: null } },
      { schedule: null },
    ]);
    expect(sent.every((r) => r.method === "PATCH")).toBe(true);
    await expect(client(fetch).agents.files.schedule("a1", fileId, { pauseAt: new Date("nope") })).rejects.toBeInstanceOf(PlaticUsageError);
  });

  it("disconnect is one DELETE and resolves to nothing on 204", async () => {
    const { fetch, sent } = fakeFetch(noContent());
    await expect(client(fetch).agents.files.disconnect("a1", fileId)).resolves.toBeUndefined();
    expect(calls(sent)).toEqual([`DELETE /v1/agents/a1/files/${fileId}`]);
    noConcurrencyHeaders(sent);
  });

  it("list sends the filters and returns one page; iterate follows nextPageToken", async () => {
    const item = { link: LINK, file: { fileId, title: "Precios" } };
    const { fetch, sent } = fakeFetch(page([item], "p2"), page([item], null));
    await expect(client(fetch).agents.files.list("a1", { state: "active", limit: 1 })).resolves.toEqual({ data: [item], nextPageToken: "p2" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ limit: "1", state: "active" });
    const all: unknown[] = [];
    for await (const entry of client(fetch).agents.files.iterate("a1")) all.push(entry);
    expect(all).toHaveLength(1);
  });
});

describe("file errors", () => {
  it("the class follows the status the answer arrived with", async () => {
    const hidden = fakeFetch(fail(404, "RESOURCE_NOT_ACCESSIBLE"));
    await expect(client(hidden.fetch).files.get(fileId)).rejects.toBeInstanceOf(NotFoundError);
    const forbidden = fakeFetch(fail(403, "RESOURCE_NOT_ACCESSIBLE"));
    await expect(client(forbidden.fetch).files.get(fileId)).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("422 INVALID_INPUT names the refused fields", async () => {
    const { fetch } = fakeFetch(fail(422, "INVALID_INPUT", "La fecha ya pasó", { fields: ["schedule.activateAt"] }));
    const error = (await client(fetch)
      .agents.files.schedule("a1", fileId, { activateAt: "2020-01-01T00:00:00.000Z" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.code).toBe("INVALID_INPUT");
    expect(error.fields).toEqual(["schedule.activateAt"]);
  });

  it("410 FILE_DELETED is a GoneError, also a NotFoundError", async () => {
    const { fetch } = fakeFetch(fail(410, "FILE_DELETED", "Este documento se borró de la biblioteca"));
    const error = await client(fetch)
      .files.get(fileId)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoneError);
    expect(error).toBeInstanceOf(NotFoundError);
  });

  it("409 CONFLICT after the API's own retries is a ConflictError", async () => {
    const { fetch, sent } = fakeFetch(fail(409, "CONFLICT", "The resource changed while it was being saved; try again"));
    await expect(client(fetch).agents.files.setState("a1", fileId, "paused")).rejects.toBeInstanceOf(ConflictError);
    expect(sent).toHaveLength(1);
  });

  it("429 QUOTA_EXCEEDED with a long Retry-After is thrown for the caller to decide", async () => {
    const { fetch, sent } = fakeFetch(fail(429, "QUOTA_EXCEEDED", "30 documentos en proceso", {}, { "retry-after": "120" }));
    const error = (await client(fetch)
      .files.createText({ text: "x" })
      .catch((e: unknown) => e)) as RateLimitError;
    expect(error).toBeInstanceOf(RateLimitError);
    expect(error.retryAfterMs).toBe(120_000);
    expect(sent).toHaveLength(1);
  });

  it("an older error body is read too", async () => {
    const older = fakeFetch(legacyFail(409, "KNOWLEDGE_NOT_ENABLED", "Este espacio todavía usa el sistema anterior"));
    await expect(client(older.fetch).files.list()).rejects.toMatchObject({ code: "KNOWLEDGE_NOT_ENABLED", message: "Este espacio todavía usa el sistema anterior" });
  });

  it("a 2xx that is not the envelope is an error, not data", async () => {
    const { fetch } = fakeFetch(json(200, { data: { fileId } }));
    await expect(client(fetch).files.get(fileId)).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });
});

describe("get, list and iterate", () => {
  it("an unreviewed download is asked with include=download, the upload and the acknowledgement", async () => {
    const { fetch, sent } = fakeFetch(fileAnswer());
    await expect(client(fetch).files.get(fileId, { downloadTarget: "original", uploadId, acknowledgeUnreviewed: true })).resolves.toEqual(FILE);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ include: "download", downloadTarget: "original", uploadId, acknowledgeUnreviewed: "true" });
  });

  it("list returns one page; iterate follows nextPageToken", async () => {
    const { fetch, sent } = fakeFetch(page([FILE], "p2"), page([{ ...FILE, fileId: "file_2" }], null));
    const ids: string[] = [];
    for await (const file of client(fetch).files.iterate({ kind: "url" })) ids.push(file.fileId);
    expect(ids).toEqual([fileId, "file_2"]);
    expect(sent.map((r) => r.url.searchParams.get("pageToken"))).toEqual([null, "p2"]);
    expect(sent.map((r) => r.url.searchParams.get("kind"))).toEqual(["url", "url"]);
  });

  it("auto-includes affectedAgents when affectedLimit or affectedPageToken is passed", async () => {
    const { fetch, sent } = fakeFetch(fileAnswer());
    await client(fetch).files.get(fileId, { affectedLimit: 10 });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ include: "affectedAgents", affectedLimit: "10" });
  });
});

describe("client-side validations and portable encoding", () => {
  it("createText and replace(text) reject non-string, blank text and text over 1 MiB UTF-8 before sending a request", async () => {
    const { fetch, sent } = fakeFetch(accepted(undefined));
    const api = client(fetch);
    await expect(api.files.createText({ text: 123 as unknown as string })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(api.files.createText({ text: null as unknown as string })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(api.files.createText({ text: "   \n\t " })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(api.files.createText({ text: "a".repeat(MiB + 1) })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(api.files.replace(fileId, { type: "text", text: "" })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(api.files.replace(fileId, { type: "text", text: "ñ".repeat(MiB / 2 + 1) })).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });

  it("normalizes explicit contentType and encodes base64 across multi-chunk payloads", async () => {
    const { fetch, sent } = fakeFetch(accepted(undefined), accepted(undefined));
    const api = client(fetch);
    const payload = new Uint8Array([72, 101, 108, 108, 111]);
    await api.files.createFile({ data: payload, fileName: "doc.pdf", contentType: " Application/PDF ; charset=utf-8 " });
    expect(sent[0]!.body).toMatchObject({ contentType: "application/pdf", contentBase64: "SGVsbG8=" });

    const multiChunk = bytes(0x8000 + 123, 65);
    await api.files.createFile({ data: multiChunk, fileName: "doc.txt", contentType: " ; " });
    expect(sent[1]!.body).toMatchObject({ contentType: "text/plain" });
    sameBytes(decoded(sent[1]!), multiChunk);
  });

  it("schedule rejects an empty object without activateAt or pauseAt", async () => {
    const { fetch, sent } = fakeFetch(ok(LINK));
    await expect(client(fetch).agents.files.schedule("a1", fileId, {})).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });
});
