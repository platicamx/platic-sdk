import { afterEach, describe, expect, it } from "vitest";
import {
  AuthenticationError,
  ConflictError,
  GoneError,
  InternalServerError,
  InvalidConfigError,
  InvalidRequestError,
  NotFoundError,
  paginate,
  PermissionDeniedError,
  Platic,
  PlaticAbortError,
  PlaticApiError,
  PlaticConnectionError,
  PlaticError,
  PlaticTimeoutError,
  RateLimitError,
  ServiceUnavailableError,
  type ClientOptions,
  type Page,
} from "../../src/index.js";
import { Transport } from "../../src/core/http.js";
import { dropped, fail, fakeFetch, json, noContent, ok } from "./fake-fetch.js";

const fast: Partial<ClientOptions> = { retryDelayMs: 1, maxRetryDelayMs: 20 };
const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) => new Platic({ apiKey: "pl_key_k_secret", fetch: fetchImpl, ...fast, ...options });
const text = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "application/json" } });

describe("backoff", () => {
  const transport = (retryDelayMs: number, maxRetryDelayMs: number) => new Transport({ apiKey: "k", fetch: fakeFetch(ok({})).fetch, retryDelayMs, maxRetryDelayMs });

  it("doubles from retryDelayMs, with jitter between half and all of it, up to maxRetryDelayMs", () => {
    const t = transport(100, 1_000);
    for (let i = 0; i < 50; i += 1) {
      const waits = [1, 2, 3, 4, 5, 6].map((attempt) => t.backoff(attempt)!);
      expect(waits[0]).toBeGreaterThanOrEqual(50);
      expect(waits[0]).toBeLessThanOrEqual(100);
      expect(waits[1]).toBeGreaterThanOrEqual(100);
      expect(waits[1]).toBeLessThanOrEqual(200);
      expect(waits[3]).toBeGreaterThanOrEqual(400);
      expect(waits[3]).toBeLessThanOrEqual(800);
      for (const wait of waits.slice(4)) {
        expect(wait).toBeGreaterThanOrEqual(500);
        expect(wait).toBeLessThanOrEqual(1_000);
      }
    }
  });

  it("waits at least Retry-After, and gives up (null) when Retry-After is longer than maxRetryDelayMs", () => {
    const t = transport(10, 1_000);
    expect(t.backoff(1, 700)).toBe(700);
    expect(t.backoff(1, 1_000)).toBe(1_000);
    expect(t.backoff(1, 1_001)).toBeNull();
    expect(t.backoff(1, 0)).toBeGreaterThanOrEqual(5);
  });

  it("retryDelayMs 0 retries at once", () => {
    expect(transport(0, 0).backoff(3)).toBe(0);
  });
});

describe("answers", () => {
  it("204 is null: a method that answers nothing resolves undefined", async () => {
    const { fetch } = fakeFetch(noContent());
    await expect(client(fetch).agents.tools.disconnect("a1", "t1")).resolves.toBeUndefined();
  });

  it("a 2xx whose body is not JSON is UNEXPECTED_RESPONSE with its status, and is not retried", async () => {
    const { fetch, sent } = fakeFetch(text(200, "<html>proxy</html>"));
    const error = (await client(fetch)
      .agents.get("a1")
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ status: 200, code: "UNEXPECTED_RESPONSE" });
    expect(sent).toHaveLength(1);
  });

  it("an error whose body is not JSON keeps the class of its status, with UNEXPECTED_RESPONSE", async () => {
    const { fetch, sent } = fakeFetch(text(503, "upstream connect error"));
    const error = (await client(fetch, { maxRetries: 1 })
      .agents.get("a1")
      .catch((e: unknown) => e)) as ServiceUnavailableError;
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error.code).toBe("UNEXPECTED_RESPONSE");
    expect(error.message).toBe("HTTP 503 from GET /v1/agents/a1");
    expect(sent).toHaveLength(2);
  });

  it("a page without a string nextPageToken is the last one", async () => {
    const { fetch } = fakeFetch(json(200, { status: "success", data: [{ id: "a" }], nextPageToken: 7 }));
    expect(await client(fetch).agents.list()).toEqual({ data: [{ id: "a" }], nextPageToken: null });
  });

  it("a page whose data is not a list is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(ok({ id: "a" }));
    await expect(client(fetch).agents.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });
});

describe("every status has its class", () => {
  for (const [status, Kind] of [
    [400, InvalidRequestError],
    [401, AuthenticationError],
    [403, PermissionDeniedError],
    [404, NotFoundError],
    [409, ConflictError],
    [410, GoneError],
    [413, InvalidRequestError],
    [422, InvalidConfigError],
    [429, RateLimitError],
    [500, InternalServerError],
    [502, ServiceUnavailableError],
    [503, ServiceUnavailableError],
    [504, ServiceUnavailableError],
    [402, PlaticApiError],
    [418, PlaticApiError],
  ] as const) {
    it(`${status} is ${Kind.name}`, async () => {
      const { fetch } = fakeFetch(fail(status, "SOME_CODE"));
      const error = await client(fetch, { maxRetries: 0 })
        .agents.get("a1")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Kind);
      expect(error).toBeInstanceOf(PlaticError);
      expect(error).toMatchObject({ status, code: "SOME_CODE", name: Kind.name });
    });
  }

  it("a 402 without a code is PAYMENT_REQUIRED", async () => {
    const { fetch } = fakeFetch(json(402, { code: 402, error: "Payment Required" }));
    await expect(client(fetch).chat.list()).rejects.toMatchObject({ status: 402, code: "PAYMENT_REQUIRED" });
  });
});

describe("calls sent once are never repeated, whatever fails", () => {
  it("a lost answer on a chat turn is a PlaticConnectionError after one request", async () => {
    const { fetch, sent } = fakeFetch(dropped());
    const error = await client(fetch, { maxRetries: 3 })
      .chat.send({ agentId: "a1", message: "Hola" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaticConnectionError);
    expect(sent).toHaveLength(1);
  });

  it("a timed-out template send is a PlaticTimeoutError after one request", async () => {
    const { fetch, sent } = fakeFetch("hang");
    const error = await client(fetch, { maxRetries: 3 })
      .messages.sendTemplate({ channelId: "wb-1", conversationId: "5215512345678", template: { name: "t" } }, { timeoutMs: 15 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaticTimeoutError);
    expect(sent).toHaveLength(1);
  });
});

describe("timers: every one the SDK starts is cleared or has fired when a call ends", () => {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  let pending: Set<unknown>;

  const track = () => {
    pending = new Set();
    globalThis.setTimeout = ((handler: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      const id: unknown = realSetTimeout(() => {
        pending.delete(id);
        handler(...args);
      }, ms);
      pending.add(id);
      return id;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((id: Parameters<typeof clearTimeout>[0]) => {
      pending.delete(id);
      realClearTimeout(id);
    }) as typeof clearTimeout;
  };
  afterEach(() => {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  });

  it("after an answer", async () => {
    const { fetch } = fakeFetch(ok({ id: "a1" }));
    track();
    await client(fetch).agents.get("a1");
    expect(pending.size).toBe(0);
  });

  it("after retries and an error", async () => {
    const { fetch } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), dropped(), fail(404, "AGENT_NOT_FOUND"));
    track();
    await expect(client(fetch, { maxRetries: 3 }).agents.get("a1")).rejects.toBeInstanceOf(NotFoundError);
    expect(pending.size).toBe(0);
  });

  it("after a timeout", async () => {
    const { fetch } = fakeFetch("hang");
    track();
    await expect(client(fetch, { maxRetries: 1, timeoutMs: 10 }).agents.get("a1")).rejects.toBeInstanceOf(PlaticTimeoutError);
    expect(pending.size).toBe(0);
  });

  it("after an abort during the request", async () => {
    const { fetch } = fakeFetch("hang");
    const controller = new AbortController();
    track();
    const call = client(fetch).agents.get("a1", { signal: controller.signal });
    controller.abort();
    await expect(call).rejects.toBeInstanceOf(PlaticAbortError);
    expect(pending.size).toBe(0);
  });

  it("after an abort while waiting to retry", async () => {
    const { fetch } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"));
    const controller = new AbortController();
    track();
    const call = client(fetch, { retryDelayMs: 60_000, maxRetryDelayMs: 60_000 }).agents.get("a1", { signal: controller.signal });
    await new Promise((resolve) => realSetTimeout(resolve, 10));
    controller.abort();
    await expect(call).rejects.toBeInstanceOf(PlaticAbortError);
    expect(pending.size).toBe(0);
  });

  it("after an abort while waiting for a file job", async () => {
    const job = { fileId: "f1", uploadId: "u1", status: "processing", terminal: false };
    const { fetch } = fakeFetch(ok(job));
    const controller = new AbortController();
    track();
    const wait = client(fetch).files.waitForJob("f1", "u1", { intervalMs: 60_000, signal: controller.signal });
    await new Promise((resolve) => realSetTimeout(resolve, 10));
    controller.abort();
    await expect(wait).rejects.toBeInstanceOf(PlaticAbortError);
    expect(pending.size).toBe(0);
  });
});

describe("paginate", () => {
  const pages = (...list: Array<Page<number>>) => {
    const asked: Array<string | undefined> = [];
    return {
      asked,
      fetchPage: async (token: string | undefined) => {
        asked.push(token);
        const next = list.shift();
        if (!next) throw new Error("asked for a page that does not exist");
        return next;
      },
    };
  };
  const all = async (iterator: AsyncGenerator<number>) => {
    const out: number[] = [];
    for await (const item of iterator) out.push(item);
    return out;
  };

  it("follows nextPageToken until it is null, passing each token", async () => {
    const source = pages({ data: [1, 2], nextPageToken: "t1" }, { data: [3], nextPageToken: "t2" }, { data: [], nextPageToken: null });
    expect(await all(paginate(source.fetchPage))).toEqual([1, 2, 3]);
    expect(source.asked).toEqual([undefined, "t1", "t2"]);
  });

  it("an empty first page ends at once", async () => {
    const source = pages({ data: [], nextPageToken: null });
    expect(await all(paginate(source.fetchPage))).toEqual([]);
    expect(source.asked).toHaveLength(1);
  });

  it("asks for nothing until the first item is read, and for the next page only when this one is used up", async () => {
    const source = pages({ data: [1, 2], nextPageToken: "t1" }, { data: [3], nextPageToken: null });
    const iterator = paginate(source.fetchPage);
    expect(source.asked).toHaveLength(0);
    expect((await iterator.next()).value).toBe(1);
    expect((await iterator.next()).value).toBe(2);
    expect(source.asked).toHaveLength(1);
    expect((await iterator.next()).value).toBe(3);
    expect(source.asked).toHaveLength(2);
  });

  it("stops with an error instead of looping when a token comes back", async () => {
    const source = pages({ data: [1], nextPageToken: "t1" }, { data: [2], nextPageToken: "t1" });
    await expect(all(paginate(source.fetchPage))).rejects.toThrow(PlaticError);
  });
});
