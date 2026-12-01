import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  ConflictError,
  FUNCTION_PACKAGES,
  FUNCTION_STATUSES,
  InvalidRequestError,
  NotFoundError,
  PermissionDeniedError,
  Platic,
  PlaticTimeoutError,
  RateLimitError,
  ServiceUnavailableError,
  type ClientOptions,
  type CustomFunction,
  type FunctionDeletion,
  type FunctionLimits,
  type FunctionList,
  type FunctionPublication,
  type FunctionRun,
  type FunctionRunPage,
  type FunctionRunResult,
  type FunctionRuntime,
  type FunctionSecretBinding,
  type FunctionUsage,
  type FunctionVerifyResult,
  type FunctionVersion,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const SOURCE = `import { z } from "zod";
import { defineFunction } from "@platica/functions";
export default defineFunction({ input: z.object({ rfc: z.string() }), async run(input) { return { rfc: input.rfc }; } });
`;

/*
 * The fixtures have the shape the API answers: a function, a run and a version, with the limits, the runtime and the
 * list summaries. No field the API does not send.
 */
const LIMITS: FunctionLimits = {
  functionsPerWorkspace: 20,
  callsPerMinutePerFunction: 60,
  callsPerDayPerWorkspace: 5000,
  callsPerMonthPerWorkspace: 50000,
  deploysPerDayPerWorkspace: 50,
  timeoutSeconds: { min: 1, max: 60, default: 20 },
  memoryMb: 256,
  inputBytes: 256000,
  outputBytes: 256000,
  sourceBytes: 100000,
  httpCallsPerRun: 20,
  httpTimeoutSeconds: 15,
  httpResponseBytes: 2000000,
  allowedDomains: 10,
  secretSlots: 10,
};

const FN: CustomFunction = {
  id: "fn_1",
  name: "consulta_rfc",
  displayName: "Consulta RFC",
  description: "Looks up a customer's legal name by their RFC.",
  status: "enabled",
  source: SOURCE,
  draftChecksum: "sha256-abc",
  allowedDomains: ["api.example.com"],
  timeoutSeconds: 20,
  secretSlots: [{ slot: "API_KEY", origin: "https://api.example.com" }],
  inputSchema: { type: "object", properties: { rfc: { type: "string" } }, required: ["rfc"] },
  liveVersion: 1,
  hasUnpublishedChanges: false,
  lastVerify: { ok: true, at: "2026-11-24T18:00:00.000Z", issues: [] },
  createdAt: "2026-11-24T17:50:00.000Z",
  createdBy: "api:key_1",
  updatedAt: "2026-11-24T18:01:00.000Z",
  updatedBy: "api:key_1",
  toolName: "fn_consulta_rfc",
  toolId: "fn_1",
  secrets: [{ slot: "API_KEY", origin: "https://api.example.com", state: "bound" }],
  nextStep: "Live (version 1). Connect it to an agent.",
};

const RUN: FunctionRunResult = {
  ok: true,
  output: { found: true },
  durationMs: 412,
  logs: ["info checked"],
  httpCalls: [{ method: "POST", host: "api.example.com", status: 200, durationMs: 380 }],
  runId: "run_1",
  version: 1,
  nextStep: "It ran.",
};

afterEach(() => {
  vi.useRealTimers();
});

describe("tools.functions", () => {
  it("list returns the functions with the limits and usage, in the client's workspace", async () => {
    // An item of the list is a summary: no code, and of the last verification only whether it passed.
    const summary: CustomFunction = {
      id: "fn_1",
      name: "consulta_rfc",
      toolName: "fn_consulta_rfc",
      displayName: "Consulta RFC",
      description: FN.description,
      status: "enabled",
      liveVersion: 1,
      allowedDomains: ["api.example.com"],
      timeoutSeconds: 20,
      secretSlots: FN.secretSlots,
      hasUnpublishedChanges: false,
      updatedAt: "2026-11-24T18:01:00.000Z",
      createdAt: "2026-11-24T17:50:00.000Z",
      toolId: "fn_1",
      lastVerify: { ok: true },
      secrets: FN.secrets,
      nextStep: "Live (version 1). Connect it to an agent.",
    };
    const list: FunctionList = { items: [summary], limits: LIMITS, usage: { today: 3, month: 40, functions: 1, deploysToday: 2 } };
    // The API answers the functions in `data`, with `limits` and `usage` next to it.
    const { fetch, sent } = fakeFetch(json(200, { status: "success", data: [summary], limits: LIMITS, usage: list.usage }));
    const answer = await client(fetch, { workspace: "ws_2" }).tools.functions.list();
    expectTypeOf(answer).toEqualTypeOf<FunctionList>();
    expect(answer).toEqual(list);
    expect(answer.items[0]!.lastVerify).toEqual({ ok: true });
    expect(answer.items[0]!.secrets[0]).toEqual({ slot: "API_KEY", origin: "https://api.example.com", state: "bound" });
    expectTypeOf<CustomFunction["secrets"][number]>().toEqualTypeOf<{ slot: string; origin: string | null; state: "bound" | "missing" }>();
    expect(answer.limits?.timeoutSeconds).toEqual({ min: 1, max: 60, default: 20 });
    expect(answer.limits?.callsPerDayPerWorkspace).toBe(5000);
    expect(calls(sent)).toEqual(["GET /v1/tools/functions"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ workspace: "ws_2" });
    expect([...FUNCTION_STATUSES]).toEqual(["draft", "enabled", "paused"]);
    expect(FUNCTION_PACKAGES).toContain("@platica/functions");
  });

  it("create sends the draft once, without a retry key, and accepts the API's 201", async () => {
    const draft = { ...FN, status: "draft" as const, liveVersion: null, toolId: null };
    const { fetch, sent } = fakeFetch(ok(draft, 201));
    const params = { name: "consulta_rfc", description: "Looks up a customer's legal name by their RFC.", source: SOURCE, allowedDomains: ["api.example.com"] };
    const created = await client(fetch).tools.functions.create(params);
    expectTypeOf(created).toEqualTypeOf<CustomFunction>();
    expect(created).toEqual(draft);
    expect(calls(sent)).toEqual(["POST /v1/tools/functions"]);
    expect(sent[0]!.body).toEqual(params);
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("get, update, delete, enable, pause and bindSecret use the function's routes", async () => {
    const deletion: FunctionDeletion = { id: "fn 1", deleted: true };
    const { fetch, sent } = fakeFetch(ok(FN), ok({ ...FN, timeoutSeconds: 30 }), ok(deletion), ok(FN), ok({ ...FN, status: "paused" }), ok(FN));
    const functions = client(fetch).tools.functions;
    await expect(functions.get("fn 1")).resolves.toEqual(FN);
    await expect(functions.update("fn 1", { timeoutSeconds: 30, allowedDomains: [] })).resolves.toMatchObject({ timeoutSeconds: 30 });
    const gone = await functions.delete("fn 1");
    expectTypeOf(gone).toEqualTypeOf<FunctionDeletion>();
    expect(gone).toEqual(deletion);
    await functions.enable("fn 1");
    await expect(functions.pause("fn 1")).resolves.toMatchObject({ status: "paused" });
    const bound = await functions.bindSecret("fn 1", { slot: "API_KEY", secretId: "sec_1" });
    expectTypeOf(bound).toEqualTypeOf<CustomFunction | FunctionSecretBinding>();
    expect(bound).toEqual(FN);
    expect(calls(sent)).toEqual([
      "GET /v1/tools/functions/fn%201",
      "PATCH /v1/tools/functions/fn%201",
      "DELETE /v1/tools/functions/fn%201",
      "POST /v1/tools/functions/fn%201/enable",
      "POST /v1/tools/functions/fn%201/pause",
      "POST /v1/tools/functions/fn%201/secrets",
    ]);
    expect(sent.map((request) => request.body)).toEqual([
      undefined,
      { timeoutSeconds: 30, allowedDomains: [] },
      undefined,
      undefined,
      undefined,
      { slot: "API_KEY", secretId: "sec_1" },
    ]);
  });

  it("bindSecret answers the bound slot alone when the function could not be read back", async () => {
    const partial: FunctionSecretBinding = { id: "fn_1", partial: true, secrets: [{ slot: "API_KEY", origin: null, state: "bound" }], nextStep: "The secret is bound to API_KEY." };
    const { fetch, sent } = fakeFetch(json(200, { status: "success", message: "Secret bound; the function could not be read back", data: partial }));
    const bound = await client(fetch).tools.functions.bindSecret("fn_1", { slot: "API_KEY", secretId: "sec_1" });
    expect(bound).toEqual(partial);
    expect("partial" in bound && bound.partial).toBe(true);
    expect(calls(sent)).toEqual(["POST /v1/tools/functions/fn_1/secrets"]);
  });

  it("unbindSecret deletes the slot's binding, repeats as it is, and answers the function or the slot alone", async () => {
    const unbound: CustomFunction = { ...FN, secrets: [{ slot: "API_KEY", origin: "https://api.example.com", state: "missing" }], nextStep: "Bind a secret to API_KEY." };
    const partial: FunctionSecretBinding = {
      id: "fn_1",
      partial: true,
      secrets: [{ slot: "API_KEY", origin: null, state: "missing" }],
      nextStep: "No secret is bound to API_KEY now.",
    };
    const { fetch, sent } = fakeFetch(
      json(200, { status: "success", message: "Secret unbound", data: unbound }),
      fail(503, "SERVICE_UNAVAILABLE"),
      json(200, { status: "success", message: "No secret was bound to the slot; the function could not be read back", data: partial }),
      fail(404, "NOT_FOUND", "La función no existe."),
    );
    const functions = client(fetch).tools.functions;
    const first = await functions.unbindSecret("fn 1", "API_KEY");
    expectTypeOf(first).toEqualTypeOf<CustomFunction | FunctionSecretBinding>();
    expect(first).toEqual(unbound);
    expect(JSON.stringify(first)).not.toContain("secretId");
    await expect(functions.unbindSecret("fn_1", "API_KEY")).resolves.toEqual(partial);
    await expect(functions.unbindSecret("fn_9", "API_KEY")).rejects.toBeInstanceOf(NotFoundError);
    expect(calls(sent)).toEqual([
      "DELETE /v1/tools/functions/fn%201/secrets/API_KEY",
      "DELETE /v1/tools/functions/fn_1/secrets/API_KEY",
      "DELETE /v1/tools/functions/fn_1/secrets/API_KEY",
      "DELETE /v1/tools/functions/fn_9/secrets/API_KEY",
    ]);
    expect(sent.every((request) => request.body === undefined && request.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("verify answers a failed verification with its issues, and sends source only when given", async () => {
    const failed: FunctionVerifyResult = {
      ok: false,
      issues: [{ stage: "deny", code: "FORBIDDEN_GLOBAL", message: "No se permite usar process", line: 7, column: 3, severity: "error" }],
      nextStep: "Fix each issue.",
    };
    const schema = { type: "object", properties: { rfc: { type: "string" } }, required: ["rfc"] };
    const { fetch, sent } = fakeFetch(
      ok(failed),
      ok({ ok: true, issues: [], checksum: "sha256-def", nextStep: "Verified." }),
      ok({ ok: true, issues: [], checksum: "sha256-def", inputSchema: schema, nextStep: "Verified." }),
    );
    const functions = client(fetch).tools.functions;
    const first = await functions.verify("fn_1");
    expectTypeOf(first).toEqualTypeOf<FunctionVerifyResult>();
    expect(first.issues[0]).toMatchObject({ stage: "deny", line: 7 });
    // The input schema comes only when the service sends it.
    await expect(functions.verify("fn_1", { source: SOURCE })).resolves.not.toHaveProperty("inputSchema");
    await expect(functions.verify("fn_1")).resolves.toMatchObject({ ok: true, inputSchema: schema });
    expect(calls(sent)).toEqual(["POST /v1/tools/functions/fn_1/verify", "POST /v1/tools/functions/fn_1/verify", "POST /v1/tools/functions/fn_1/verify"]);
    expect(sent.map((request) => request.body)).toEqual([undefined, { source: SOURCE }, undefined]);
  });

  it("test and run answer a failure inside the code as a result, SECRET_MISSING among them", async () => {
    const missing: FunctionRunResult = {
      ok: false,
      error: { code: "SECRET_MISSING", message: "La función lee secrets.API_KEY" },
      durationMs: 0,
      logs: [],
      // A call that got no answer has no status.
      httpCalls: [{ method: "POST", host: "api.example.com", status: null, error: "timeout", durationMs: 15000 }],
      runId: "run_2",
      version: "draft",
      nextStep: "Bind the secret, then test again.",
    };
    const { fetch, sent } = fakeFetch(ok(missing), ok(RUN));
    const functions = client(fetch).tools.functions;
    const test = await functions.test("fn_1", { input: { rfc: "XAXX010101000" } });
    expectTypeOf(test).toEqualTypeOf<FunctionRunResult>();
    expect(test).toMatchObject({ ok: false, error: { code: "SECRET_MISSING" }, version: "draft" });
    expect(test.httpCalls[0]!.status).toBeNull();
    expectTypeOf(test.httpCalls[0]!.status).toEqualTypeOf<number | null | undefined>();
    await expect(functions.run("fn_1", { input: { rfc: "XAXX010101000" } })).resolves.toEqual(RUN);
    expect(calls(sent)).toEqual(["POST /v1/tools/functions/fn_1/test", "POST /v1/tools/functions/fn_1/run"]);
    expect(sent.map((request) => request.body)).toEqual([{ input: { rfc: "XAXX010101000" } }, { input: { rfc: "XAXX010101000" } }]);
  });

  it("publish answers the version and the toolId; rollback takes a version", async () => {
    const publication: FunctionPublication = { version: 2, function: { ...FN, liveVersion: 2 }, toolId: "fn_1" };
    const { fetch, sent } = fakeFetch(json(200, { status: "success", message: "Version 2 published", data: publication }), ok({ ...FN, liveVersion: 1 }));
    const functions = client(fetch).tools.functions;
    const published = await functions.publish("fn_1", { notes: "Second" });
    expectTypeOf(published).toEqualTypeOf<FunctionPublication>();
    expect(published).toEqual(publication);
    await expect(functions.rollback("fn_1", 1)).resolves.toMatchObject({ liveVersion: 1 });
    expect(calls(sent)).toEqual(["POST /v1/tools/functions/fn_1/publish", "POST /v1/tools/functions/fn_1/rollback"]);
    expect(sent.map((request) => request.body)).toEqual([{ notes: "Second" }, { version: 1 }]);
  });

  it("versions lists them all, or reads one with its code", async () => {
    const v1: FunctionVersion = {
      version: 1,
      checksum: "sha256-abc",
      inputSchema: { type: "object" },
      allowedDomains: ["api.example.com"],
      timeoutSeconds: 20,
      secretSlots: [{ slot: "API_KEY", origin: "https://api.example.com" }],
      publishedAt: "2026-11-24T18:00:00.000Z",
      publishedBy: "api:key_1",
      notes: "First",
    };
    const { fetch, sent } = fakeFetch(ok([v1]), ok({ ...v1, source: SOURCE }));
    const functions = client(fetch).tools.functions;
    const all = await functions.versions("fn_1");
    expectTypeOf(all).toEqualTypeOf<FunctionVersion[]>();
    expect(all).toEqual([v1]);
    const one = await functions.versions("fn_1", 1);
    expectTypeOf(one).toEqualTypeOf<FunctionVersion>();
    expect(one.source).toBe(SOURCE);
    expect(calls(sent)).toEqual(["GET /v1/tools/functions/fn_1/versions", "GET /v1/tools/functions/fn_1/versions/1"]);
  });

  it("runs pages with nextPageToken, of one function or of every one, and iterateRuns follows it", async () => {
    const run = (id: string): FunctionRun => ({
      id,
      functionId: "fn_1",
      functionName: "consulta_rfc",
      version: 1,
      trigger: "manual",
      ok: true,
      durationMs: 412,
      inputPreview: "{}",
      outputPreview: "{}",
      logs: [],
      httpCalls: [{ method: "POST", host: "api.example.com", status: 200, durationMs: 380 }],
      actor: "api_key",
      at: "2026-11-24T18:00:00.000Z",
    });
    expectTypeOf<FunctionRun["actor"]>().toEqualTypeOf<"user" | "api_key" | "agent" | null | undefined>();
    const { fetch, sent } = fakeFetch(
      json(200, { status: "success", data: [run("r1")], nextPageToken: "c1" }),
      json(200, { status: "success", data: [run("r2")], nextPageToken: null }),
      json(200, { status: "success", data: [run("r3")], nextPageToken: "c3" }),
      json(200, { status: "success", data: [run("r4")], nextPageToken: null }),
      json(200, { status: "success", data: [], nextPageToken: null }),
    );
    const functions = client(fetch).tools.functions;
    const first = await functions.runs({ limit: 1 });
    expectTypeOf(first).toEqualTypeOf<FunctionRunPage>();
    expect(first).toEqual({ data: [run("r1")], nextPageToken: "c1" });
    await expect(functions.runs({ functionId: "fn 1", pageToken: "c1" })).resolves.toEqual({ data: [run("r2")], nextPageToken: null });
    const all: string[] = [];
    for await (const entry of functions.iterateRuns({ functionId: "fn_1", limit: 1 })) all.push(entry.id!);
    expect(all).toEqual(["r3", "r4"]);
    expect(calls(sent)).toEqual(["GET /v1/tools/functions/runs", "GET /v1/tools/functions/fn%201/runs", "GET /v1/tools/functions/fn_1/runs", "GET /v1/tools/functions/fn_1/runs"]);
    expect(sent.map((request) => Object.fromEntries(request.url.searchParams))).toEqual([{ limit: "1" }, { pageToken: "c1" }, { limit: "1" }, { limit: "1", pageToken: "c3" }]);
    // The deprecated `cursor` is sent as `pageToken`; `pageToken` wins when both are given.
    await functions.runs({ cursor: "old" });
    expect(Object.fromEntries(sent[4]!.url.searchParams)).toEqual({ pageToken: "old" });
  });

  it("usage and runtime read the workspace's limits and the runtime", async () => {
    const usage: FunctionUsage = { limits: LIMITS, usage: { today: 1, month: 2, functions: 1, deploysToday: 0 } };
    const runtime: FunctionRuntime = {
      language: "typescript",
      runtime: "nodejs22.x",
      packages: [
        { name: "zod", description: "Validación de datos y esquema de entrada" },
        { name: "@platica/functions", description: "defineFunction y los tipos del contexto" },
      ],
      limits: LIMITS,
      template: SOURCE,
      typesDts: "declare module",
    };
    const { fetch, sent } = fakeFetch(ok(usage), ok(runtime));
    const functions = client(fetch).tools.functions;
    const read = await functions.usage();
    expect(read).toEqual(usage);
    expect(read.limits.timeoutSeconds.max).toBe(60);
    expect(read.limits.httpTimeoutSeconds).toBe(15);
    const answered = await functions.runtime();
    expect(answered).toEqual(runtime);
    expectTypeOf(answered.packages).toEqualTypeOf<{ name: string; description: string }[]>();
    expect(Object.keys(answered.packages[0]!)).toEqual(["name", "description"]);
    expect(calls(sent)).toEqual(["GET /v1/tools/functions/usage", "GET /v1/tools/functions/runtime"]);
  });

  it("create, delete, test, run and publish are sent once: never retried, not even after a lost answer or a 503", async () => {
    for (const reply of [dropped(), fail(503, "CUSTOM_FUNCTIONS_SERVICE_UNAVAILABLE", "The change could not be confirmed.")]) {
      const { fetch, sent } = fakeFetch(reply);
      const functions = client(fetch).tools.functions;
      await expect(functions.create({ name: "consulta_rfc", description: "Looks up an RFC." })).rejects.toMatchObject({ request: { attempts: 1 } });
      await expect(functions.delete("fn_1")).rejects.toMatchObject({ request: { attempts: 1 } });
      await expect(functions.test("fn_1")).rejects.toMatchObject({ request: { attempts: 1 } });
      await expect(functions.run("fn_1")).rejects.toMatchObject({ request: { attempts: 1 } });
      await expect(functions.publish("fn_1")).rejects.toMatchObject({ request: { attempts: 1 } });
      expect(calls(sent)).toEqual([
        "POST /v1/tools/functions",
        "DELETE /v1/tools/functions/fn_1",
        "POST /v1/tools/functions/fn_1/test",
        "POST /v1/tools/functions/fn_1/run",
        "POST /v1/tools/functions/fn_1/publish",
      ]);
      expect(sent.every((request) => request.headers["idempotency-key"] === undefined)).toBe(true);
    }
  });

  it("update, verify, rollback, enable, pause and bindSecret end the same when repeated: retried as they are, without a key", async () => {
    const unavailable = () => fail(503, "CUSTOM_FUNCTIONS_SERVICE_UNAVAILABLE");
    const { fetch, sent } = fakeFetch(
      unavailable(),
      ok(FN),
      dropped(),
      ok({ ok: true, issues: [] }),
      unavailable(),
      ok(FN),
      dropped(),
      ok(FN),
      unavailable(),
      ok(FN),
      dropped(),
      ok(FN),
    );
    const functions = client(fetch).tools.functions;
    await functions.update("fn_1", { timeoutSeconds: 30 });
    await functions.verify("fn_1");
    await functions.rollback("fn_1", 1);
    await functions.enable("fn_1");
    await functions.pause("fn_1");
    await functions.bindSecret("fn_1", { slot: "API_KEY", secretId: "sec_1" });
    expect(calls(sent)).toEqual([
      "PATCH /v1/tools/functions/fn_1",
      "PATCH /v1/tools/functions/fn_1",
      "POST /v1/tools/functions/fn_1/verify",
      "POST /v1/tools/functions/fn_1/verify",
      "POST /v1/tools/functions/fn_1/rollback",
      "POST /v1/tools/functions/fn_1/rollback",
      "POST /v1/tools/functions/fn_1/enable",
      "POST /v1/tools/functions/fn_1/enable",
      "POST /v1/tools/functions/fn_1/pause",
      "POST /v1/tools/functions/fn_1/pause",
      "POST /v1/tools/functions/fn_1/secrets",
      "POST /v1/tools/functions/fn_1/secrets",
    ]);
    expect(sent.every((request) => request.headers["idempotency-key"] === undefined)).toBe(true);
  });

  for (const [name, wait, call] of [
    ["test", 80_000, (p: Platic) => p.tools.functions.test("fn_1")],
    ["run", 80_000, (p: Platic) => p.tools.functions.run("fn_1")],
    ["publish", 160_000, (p: Platic) => p.tools.functions.publish("fn_1")],
    ["rollback", 160_000, (p: Platic) => p.tools.functions.rollback("fn_1", 1)],
  ] as const) {
    // The API gives Platica 70 s for a test or a run and AWS 150 s for a deploy: the SDK outlasts both, to see the API's own error.
    it(`${name} waits ${wait / 1000} s, longer than the API waits, unless the call says otherwise`, async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { fetch } = fakeFetch("hang");
      let outcome: unknown = "pending";
      const pending = call(client(fetch, { timeoutMs: 15, maxRetries: 0 })).then(
        () => (outcome = "answered"),
        (error: unknown) => (outcome = error),
      );
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(outcome).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(outcome).toBeInstanceOf(PlaticTimeoutError);
    });
  }

  it("a call's own timeoutMs wins over the function's wait", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    const pending = client(fetch, { maxRetries: 0 })
      .tools.functions.run("fn_1", {}, { timeoutMs: 5_000 })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await pending).toBeInstanceOf(PlaticTimeoutError);
  });

  it("the API's refusals keep their code and class", async () => {
    const { fetch } = fakeFetch(
      failWith(400, { code: "INVALID_REQUEST", message: "The function is not valid.", issues: [{ path: ["name"], code: "invalid_string", message: "Invalid" }] }),
      fail(403, "INSUFFICIENT_SCOPE", "The token can only read."),
      fail(404, "NOT_FOUND", "No existe la función."),
      fail(409, "NAME_TAKEN", "Ya existe una función con ese nombre."),
      fail(409, "LIMIT_REACHED", "Este workspace ya tiene 20 funciones.", { limit: "functions_per_workspace" }),
      fail(422, "VALIDATION_FAILED", "El código no pasó la verificación.", { issues: [{ stage: "typecheck", code: "TS2322", message: "Tipo incorrecto", line: 3 }] }),
      fail(429, "LIMIT_REACHED", "Se acabaron las llamadas de hoy.", { limit: "per_day", resetAt: "2026-11-25T06:00:00.000Z" }),
      fail(501, "FUNCTION_SECRETS_UNAVAILABLE", "Binding secrets is not available yet."),
      fail(503, "CUSTOM_FUNCTIONS_SERVICE_UNAVAILABLE", "Custom functions are not available right now."),
    );
    const functions = client(fetch, { maxRetries: 0 }).tools.functions;
    const invalid = (await functions.create({ name: "X", description: "Looks up an RFC." }).catch((e: unknown) => e)) as InvalidRequestError;
    expect(invalid).toBeInstanceOf(InvalidRequestError);
    expect(invalid.issues[0]).toMatchObject({ path: ["name"] });
    await expect(functions.update("fn_1", { timeoutSeconds: 30 })).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(functions.get("fn_9")).rejects.toBeInstanceOf(NotFoundError);
    const taken = await functions.create({ name: "consulta_rfc", description: "Looks up an RFC." }).catch((e: unknown) => e);
    expect(taken).toBeInstanceOf(ConflictError);
    expect(taken).toMatchObject({ code: "NAME_TAKEN" });
    await expect(functions.create({ name: "otra_funcion", description: "Looks up an RFC." })).rejects.toMatchObject({ code: "LIMIT_REACHED", status: 409 });
    const rejected = (await functions.publish("fn_1").catch((e: unknown) => e)) as InvalidRequestError;
    expect(rejected).toBeInstanceOf(InvalidRequestError);
    expect(rejected).toMatchObject({ code: "VALIDATION_FAILED", status: 422 });
    expect(rejected.issues[0]).toMatchObject({ stage: "typecheck", line: 3 });
    const limited = await functions.run("fn_1").catch((e: unknown) => e);
    expect(limited).toBeInstanceOf(RateLimitError);
    expect(limited).toMatchObject({ code: "LIMIT_REACHED", details: { limit: "per_day", resetAt: "2026-11-25T06:00:00.000Z" } });
    await expect(functions.bindSecret("fn_1", { slot: "API_KEY", secretId: "sec_1" })).rejects.toMatchObject({ code: "FUNCTION_SECRETS_UNAVAILABLE", status: 501 });
    await expect(functions.list()).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it("test and run fail with the codes Platica gives them, their data at the first level of details", async () => {
    const { fetch, sent } = fakeFetch(
      fail(409, "SECRET_AUTHORIZATION_REQUIRED", "Secreto sin autorizar"),
      fail(409, "SECRET_ORIGIN_MISMATCH", "El secreto está autorizado para otro origen", { slot: "secret:API_KEY", origin: "https://api.example.com" }),
      fail(413, "REQUEST_TOO_LARGE", "La entrada es demasiado grande (máximo 256 KB)."),
      fail(429, "LIMIT_REACHED", "Demasiadas ejecuciones a la vez.", { limit: "concurrent_runs", resetAt: "2026-11-24T18:00:05.000Z" }),
      fail(503, "OPERATION_UNCONFIRMED", "The run could not be confirmed. It may have run, and counted against the call quota: read the function's runs before trying again."),
      fail(503, "SERVICE_UNAVAILABLE", "El servicio de funciones no respondió"),
    );
    const functions = client(fetch, { maxRetries: 2 }).tools.functions;
    const unauthorized = await functions.run("fn_1").catch((e: unknown) => e);
    expect(unauthorized).toBeInstanceOf(ConflictError);
    expect(unauthorized).toMatchObject({ code: "SECRET_AUTHORIZATION_REQUIRED", status: 409 });
    await expect(functions.bindSecret("fn_1", { slot: "API_KEY", secretId: "sec_1" })).rejects.toMatchObject({
      code: "SECRET_ORIGIN_MISMATCH",
      status: 409,
      details: { origin: "https://api.example.com" },
    });
    await expect(functions.test("fn_1", { input: {} })).rejects.toMatchObject({ code: "REQUEST_TOO_LARGE", status: 413 });
    const busy = await functions.run("fn_1").catch((e: unknown) => e);
    expect(busy).toBeInstanceOf(RateLimitError);
    expect(busy).toMatchObject({ details: { limit: "concurrent_runs", resetAt: "2026-11-24T18:00:05.000Z" } });
    // The run may have happened: one attempt, and the API's code, not a timeout of the SDK.
    const unconfirmed = await functions.run("fn_1").catch((e: unknown) => e);
    expect(unconfirmed).toBeInstanceOf(ServiceUnavailableError);
    expect(unconfirmed).toMatchObject({ code: "OPERATION_UNCONFIRMED", status: 503, request: { attempts: 1 } });
    await expect(functions.test("fn_1")).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE", request: { attempts: 1 } });
    expect(sent).toHaveLength(6);
  });
});
