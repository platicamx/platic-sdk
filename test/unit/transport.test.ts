import { describe, expect, it } from "vitest";
import {
  ConflictError,
  InternalServerError,
  Platic,
  PlaticAbortError,
  PlaticApiError,
  PlaticConnectionError,
  PlaticTimeoutError,
  PlaticUsageError,
  RateLimitError,
  SDK_VERSION,
  ServiceUnavailableError,
  type ClientOptions,
} from "../../src/index.js";
import { calls, dropped, fail, fakeFetch, json, ok, page, type SentRequest } from "./fake-fetch.js";

const fast: Partial<ClientOptions> = { retryDelayMs: 1, maxRetryDelayMs: 50 };
const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) => new Platic({ apiKey: "k", fetch: fetchImpl, ...fast, ...options });
const publication = { agentId: "a1", publication: { versionId: "v3", number: 3 }, last: null };
const sameRequest = (a: SentRequest, b: SentRequest) => {
  expect(b.method).toBe(a.method);
  expect(b.url.href).toBe(a.url.href);
  expect(b.headers).toEqual(a.headers);
  expect(b.body).toEqual(a.body);
};

describe("every request", () => {
  it("carries the credential, accept, user agent and the workspace of an OAuth client", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "a1" }));
    await client(fetch, { workspace: "w1" }).agents.get("a1");
    expect(sent[0]!.headers).toMatchObject({ authorization: "Bearer k", accept: "application/json", "user-agent": `platic-sdk/${SDK_VERSION}` });
    expect(sent[0]!.url.href).toBe("https://api.platica.mx/v1/agents/a1?workspace=w1");
    expect(sent[0]!.headers["if-match"]).toBeUndefined();
  });

  it("never sends If-Match, and sends a retry key only with changes", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "a1" }), ok({ id: "a1" }, 201), ok({ valid: true }));
    const platic = client(fetch);
    await platic.agents.get("a1");
    await platic.agents.create({ name: "Ventas" });
    await platic.agents.draft.validate("a1", { instructions: "Hola" });
    expect(sent.map((r) => r.headers["if-match"])).toEqual([undefined, undefined, undefined]);
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(sent[1]!.headers["idempotency-key"]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
    expect(sent[2]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("the retry key fits every route: at most 60 of A-Z a-z 0-9 _ -", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "w1" }, 201));
    await client(fetch).webhooks.create({ name: "n", url: "https://x.test", events: ["message.created"] });
    expect(sent[0]!.headers["idempotency-key"]).toMatch(/^[A-Za-z0-9_-]{1,60}$/);
  });
});

describe("retries: bounded, only transient failures, the very same request each time", () => {
  for (const status of [408, 429, 500, 502, 503, 504]) {
    it(`retries ${status} with the same retry key and body`, async () => {
      const { fetch, sent } = fakeFetch(fail(status, status === 500 ? "INTERNAL_ERROR" : "TEMPORARILY_UNAVAILABLE"), ok(publication));
      const result = await client(fetch).agents.publish("a1", { versionId: "v3" });
      expect(result).toEqual(publication);
      expect(sent).toHaveLength(2);
      sameRequest(sent[0]!, sent[1]!);
    });
  }

  for (const [status, code] of [
    [400, "INVALID_REQUEST"],
    [401, "UNAUTHENTICATED"],
    [403, "FORBIDDEN"],
    [404, "AGENT_NOT_FOUND"],
    [409, "CONFLICT"],
    [409, "NOT_PREVIOUSLY_PUBLISHED"],
    [422, "INVALID_CONFIG"],
  ] as const) {
    it(`never retries ${status} ${code}`, async () => {
      const { fetch, sent } = fakeFetch(fail(status, code), ok(publication));
      await expect(client(fetch).agents.publish("a1", { versionId: "v3" })).rejects.toMatchObject({ status, code });
      expect(sent).toHaveLength(1);
    });
  }

  it("stops after maxRetries and throws the last answer", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"));
    const error = await client(fetch, { maxRetries: 3 })
      .agents.get("a1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect((error as ServiceUnavailableError).request.attempts).toBe(4);
    expect(sent).toHaveLength(4);
  });

  it("maxRetries 0 sends once", async () => {
    const { fetch, sent } = fakeFetch(fail(500, "INTERNAL_ERROR"));
    await expect(client(fetch, { maxRetries: 0 }).agents.get("a1")).rejects.toBeInstanceOf(InternalServerError);
    expect(sent).toHaveLength(1);
  });

  it("waits Retry-After when it is within maxRetryDelayMs", async () => {
    const { fetch, sent } = fakeFetch(fail(429, "RATE_LIMITED", "slow", {}, { "retry-after": "0.03" }), page([]));
    const started = Date.now();
    await client(fetch).agents.list();
    expect(Date.now() - started).toBeGreaterThanOrEqual(25);
    expect(sent).toHaveLength(2);
  });

  it("does not wait a Retry-After longer than maxRetryDelayMs: throws it for the caller to decide", async () => {
    const { fetch, sent } = fakeFetch(fail(429, "RATE_LIMITED", "slow", {}, { "retry-after": "120" }), page([]));
    const error = (await client(fetch)
      .agents.list()
      .catch((e: unknown) => e)) as RateLimitError;
    expect(error).toBeInstanceOf(RateLimitError);
    expect(error.retryAfterMs).toBe(120_000);
    expect(sent).toHaveLength(1);
  });

  it("retries a network failure, then throws PlaticConnectionError", async () => {
    const { fetch, sent } = fakeFetch(dropped());
    const error = (await client(fetch, { maxRetries: 2 })
      .agents.create({ name: "Ventas" })
      .catch((e: unknown) => e)) as PlaticConnectionError;
    expect(error).toBeInstanceOf(PlaticConnectionError);
    expect(error).not.toBeInstanceOf(PlaticTimeoutError);
    expect(error.request).toEqual({ operation: "createAgent", method: "POST", path: "/v1/agents", attempts: 3 });
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((r) => r.headers["idempotency-key"])).size).toBe(1);
  });

  it("idempotent changes are retried without a key", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), ok({ toolId: "t1", state: "paused" }));
    await client(fetch).agents.tools.setState("a1", "t1", "paused");
    expect(sent).toHaveLength(2);
    expect(sent.map((r) => r.headers["idempotency-key"])).toEqual([undefined, undefined]);
  });

  for (const [name, run] of [
    ["agents.delete", (p: Platic) => p.agents.delete("a1")],
    ["agents.tools.disconnect", (p: Platic) => p.agents.tools.disconnect("a1", "t1")],
    ["agents.evals.runs.estimate", (p: Platic) => p.agents.evals.runs.estimate("a1", { suiteId: "s1", versions: ["draft"] })],
    ["files.suggestMetadata", (p: Platic) => p.files.suggestMetadata("f1")],
    ["tools.apis.test", (p: Platic) => p.tools.apis.test("api1")],
    ["secrets.rotate", (p: Platic) => p.secrets.rotate("s1", "new-value")],
    ["secrets.revoke", (p: Platic) => p.secrets.revoke("s1")],
    ["secrets.delete", (p: Platic) => p.secrets.delete("s1")],
  ] as const) {
    it(`${name} is sent once, even on a transient failure`, async () => {
      const { fetch, sent } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"));
      await expect(run(client(fetch))).rejects.toBeInstanceOf(ServiceUnavailableError);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
    });
  }
});

describe("a lost answer does not duplicate the operation", () => {
  it("the retry carries the same retry key, and the API's first result comes back once", async () => {
    // A server that applies each new key once and answers the stored result to a repeated key.
    const applied = new Map<string, unknown>();
    let versions = 1;
    let firstAnswerLost = false;
    const { fetch, sent } = fakeFetch((request) => {
      const key = request.headers["idempotency-key"]!;
      if (!applied.has(key)) {
        versions += 1;
        applied.set(key, { changed: true, version: { versionId: `v${versions}` }, draft: { versionId: `v${versions}`, number: versions } });
      }
      if (!firstAnswerLost) {
        firstAnswerLost = true;
        return dropped(); // applied, but the answer never reaches the client
      }
      return ok(applied.get(key));
    });
    const result = await client(fetch).agents.draft.update("a1", { instructions: "Hola" });
    expect(result).toMatchObject({ version: { versionId: "v2" } });
    expect(versions).toBe(2);
    expect(sent).toHaveLength(2);
    sameRequest(sent[0]!, sent[1]!);
  });

  it("each logical call gets its own key", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "a" }, 201));
    const platic = client(fetch);
    await platic.agents.create({ name: "A" });
    await platic.agents.create({ name: "B" });
    expect(sent[0]!.headers["idempotency-key"]).not.toBe(sent[1]!.headers["idempotency-key"]);
  });

  it("a timed-out attempt is retried with the same key", async () => {
    const { fetch, sent } = fakeFetch("hang", ok({ id: "a" }, 201));
    await client(fetch, { timeoutMs: 20 }).agents.create({ name: "A" });
    expect(sent).toHaveLength(2);
    sameRequest(sent[0]!, sent[1]!);
  });
});

describe("timeouts and AbortSignal", () => {
  it("throws PlaticTimeoutError when every attempt times out", async () => {
    const { fetch, sent } = fakeFetch("hang");
    const error = (await client(fetch, { timeoutMs: 15, maxRetries: 1 })
      .agents.get("a1")
      .catch((e: unknown) => e)) as PlaticTimeoutError;
    expect(error).toBeInstanceOf(PlaticTimeoutError);
    expect(error.request.attempts).toBe(2);
    expect(sent).toHaveLength(2);
  });

  it("a per-call timeoutMs overrides the client's", async () => {
    const { fetch } = fakeFetch("hang");
    const started = Date.now();
    await expect(client(fetch, { timeoutMs: 60_000 }).agents.get("a1", { timeoutMs: 15, maxRetries: 0 })).rejects.toBeInstanceOf(PlaticTimeoutError);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("calls that wait on an outside server get at least 120 s per attempt, unless the call says otherwise", async () => {
    const { fetch } = fakeFetch("hang");
    const platic = client(fetch, { timeoutMs: 15, maxRetries: 0 });
    const controller = new AbortController();
    const slow = platic.webhooks.test("w1", { signal: controller.signal });
    slow.catch(() => undefined);
    const outcome = await Promise.race([
      slow.then(
        () => "answered",
        () => "failed",
      ),
      new Promise((resolve) => setTimeout(() => resolve("still waiting"), 100)),
    ]);
    expect(outcome).toBe("still waiting");
    controller.abort();
    await expect(slow).rejects.toBeInstanceOf(PlaticAbortError);
    await expect(platic.webhooks.test("w1", { timeoutMs: 15 })).rejects.toBeInstanceOf(PlaticTimeoutError);
    await expect(platic.agents.get("a1")).rejects.toBeInstanceOf(PlaticTimeoutError);
  });

  it("an already aborted signal sends nothing", async () => {
    const { fetch, sent } = fakeFetch(ok({}));
    const controller = new AbortController();
    controller.abort();
    await expect(client(fetch).agents.get("a1", { signal: controller.signal })).rejects.toBeInstanceOf(PlaticAbortError);
    expect(sent).toHaveLength(0);
  });

  it("aborting during the request throws PlaticAbortError and does not retry", async () => {
    const { fetch, sent } = fakeFetch("hang");
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error("user cancelled")), 10);
    const error = (await client(fetch, { maxRetries: 3 })
      .agents.create({ name: "A" }, { signal: controller.signal })
      .catch((e: unknown) => e)) as PlaticAbortError;
    expect(error).toBeInstanceOf(PlaticAbortError);
    expect(error.request.operation).toBe("createAgent");
    expect(sent).toHaveLength(1);
  });

  it("aborting while waiting to retry stops at once", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"));
    const controller = new AbortController();
    const started = Date.now();
    setTimeout(() => controller.abort(), 20);
    await expect(client(fetch, { retryDelayMs: 5_000, maxRetryDelayMs: 10_000 }).agents.get("a1", { signal: controller.signal })).rejects.toBeInstanceOf(PlaticAbortError);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(sent).toHaveLength(1);
  });
});

describe("answers", () => {
  it("returns data without the envelope", async () => {
    const { fetch } = fakeFetch(ok({ id: "a1", name: "Ventas" }));
    expect(await client(fetch).agents.get("a1")).toEqual({ id: "a1", name: "Ventas" });
  });

  it("a 2xx that is not the envelope is UNEXPECTED_RESPONSE, not data", async () => {
    const { fetch } = fakeFetch(json(200, { id: "a1" }));
    const error = (await client(fetch)
      .agents.get("a1")
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error.code).toBe("UNEXPECTED_RESPONSE");
  });

  it("a persistent conflict is a ConflictError after one request", async () => {
    const { fetch, sent } = fakeFetch(fail(409, "CONFLICT", "The resource changed while it was being saved; try again"));
    const error = (await client(fetch)
      .agents.draft.update("a1", { instructions: "x" })
      .catch((e: unknown) => e)) as ConflictError;
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.code).toBe("CONFLICT");
    expect(error.message).toBe("The resource changed while it was being saved; try again");
    expect(calls(sent)).toEqual(["PATCH /v1/agents/a1/draft"]);
  });

  it("refuses what it cannot send before sending anything", async () => {
    const { fetch, sent } = fakeFetch(ok({}));
    const platic = client(fetch);
    await expect(platic.agents.get("")).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(platic.agents.versions.compare("a1", "v2", "")).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(platic.agents.draft.update("a1", undefined as never)).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });
});

describe("pagination", () => {
  it("iterates every page and passes limit and pageToken", async () => {
    const { fetch, sent } = fakeFetch(page([{ id: "a" }, { id: "b" }], "t1"), page([{ id: "c" }], "t2"), page([], null));
    const ids: string[] = [];
    for await (const agent of client(fetch).agents.iterate({ limit: 2 })) ids.push(agent.id);
    expect(ids).toEqual(["a", "b", "c"]);
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([{ limit: "2" }, { limit: "2", pageToken: "t1" }, { limit: "2", pageToken: "t2" }]);
  });

  it("list returns one page with nextPageToken", async () => {
    const { fetch, sent } = fakeFetch(page([{ versionId: "v2" }], "t9"));
    expect(await client(fetch).agents.versions.list("a1", { limit: 1, pageToken: "t8" })).toEqual({ data: [{ versionId: "v2" }], nextPageToken: "t9" });
    expect(sent[0]!.url.search).toBe("?pageToken=t8&limit=1");
  });

  it("stops instead of looping when the API repeats a token", async () => {
    const { fetch } = fakeFetch(page([{ versionId: "v1" }], "same"));
    const seen: string[] = [];
    await expect(
      (async () => {
        for await (const version of client(fetch).agents.versions.iterate("a1")) seen.push(version.versionId);
      })(),
    ).rejects.toThrow(/same nextPageToken twice/);
    expect(seen).toEqual(["v1", "v1"]);
  });

  it("stops fetching when the caller breaks out", async () => {
    const { fetch, sent } = fakeFetch(page([{ publicationId: "p1" }, { publicationId: "p2" }], "t1"));
    for await (const entry of client(fetch).agents.publications.iterate("a1")) {
      expect(entry.publicationId).toBe("p1");
      break;
    }
    expect(sent).toHaveLength(1);
  });
});

describe("client options", () => {
  it("refuses a missing apiKey, a bad baseUrl and out-of-range retries", () => {
    expect(() => new Platic({ apiKey: "" })).toThrow(PlaticUsageError);
    expect(() => new Platic({ apiKey: "k", baseUrl: "not a url" })).toThrow(PlaticUsageError);
    expect(() => new Platic({ apiKey: "k", baseUrl: "ftp://x" })).toThrow(PlaticUsageError);
    expect(() => new Platic({ apiKey: "k", baseUrl: "https://x/?a=1" })).toThrow(PlaticUsageError);
    expect(() => new Platic({ apiKey: "k", maxRetries: 11 })).toThrow(PlaticUsageError);
    expect(() => new Platic({ apiKey: "k", timeoutMs: 0 })).toThrow(PlaticUsageError);
  });

  it("keeps a base path, such as a gateway in front of the API", async () => {
    const { fetch, sent } = fakeFetch(ok({ id: "a1" }));
    await new Platic({ apiKey: "k", baseUrl: "https://gateway.example.com/platica/", fetch }).agents.get("a1");
    expect(sent[0]!.url.href).toBe("https://gateway.example.com/platica/v1/agents/a1");
  });
});
