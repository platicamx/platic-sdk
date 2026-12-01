import { describe, expect, it } from "vitest";
import { InvalidRequestError, Platic, PlaticAbortError, PlaticApiError, PlaticUsageError } from "../../src/index.js";
import { apiError, parseRetryAfter, type RequestInfo } from "../../src/core/errors.js";
import { Transport } from "../../src/core/http.js";
import { MIN_SECRET_LENGTH, REDACTED, redactCause, redactDeep, redactText, secretList } from "../../src/core/redact.js";
import { fakeFetch, ok } from "./fake-fetch.js";

const KEY = "pl_live_0123456789abcdef";
const info: RequestInfo = { operation: "getAgent", method: "GET", path: "/v1/agents/{agentId}", attempts: 1 };

describe("redact", () => {
  it("secretList keeps strings long enough to look for, once each, the longest first", () => {
    const short = "x".repeat(MIN_SECRET_LENGTH - 1);
    expect(secretList(KEY, "abcdef", KEY, short, 42, null, undefined, { KEY })).toEqual([KEY, "abcdef"]);
  });

  it("redactText replaces every occurrence, and a value inside another goes after it", () => {
    const secrets = secretList("token-123", "Bearer token-123");
    expect(redactText("Bearer token-123 then token-123 again", secrets)).toBe(`${REDACTED} then ${REDACTED} again`);
    expect(redactText("nothing to hide", secrets)).toBe("nothing to hide");
  });

  it("redactDeep copies plain data, keys included, and leaves other objects alone", () => {
    class Box {
      constructor(readonly inside = KEY) {}
    }
    const box = new Box();
    const value = { [KEY]: [KEY, { nested: `x${KEY}x` }, 7, null], box, plain: Object.assign(Object.create(null) as object, { v: KEY }) };
    const out = redactDeep(value, [KEY]) as Record<string, unknown>;
    expect(out).toEqual({ [REDACTED]: [REDACTED, { nested: `x${REDACTED}x` }, 7, null], box, plain: { v: REDACTED } });
    expect(out.box).toBe(box);
    expect(redactDeep(value, [])).toBe(value);
  });

  it("redactDeep stops at a depth, so a deep or circular value cannot loop", () => {
    const deep: Record<string, unknown> = { v: KEY };
    let cursor = deep;
    for (let i = 0; i < 20; i += 1) cursor = cursor.next = { v: KEY };
    const out = JSON.stringify(redactDeep(deep, [KEY]));
    expect(out.startsWith(`{"v":"${REDACTED}"`)).toBe(true);
  });

  it("redactCause returns the same value when nothing mentions a secret", () => {
    const error = new TypeError("fetch failed", { cause: new Error("ECONNRESET") });
    expect(redactCause(error, [KEY])).toBe(error);
    expect(redactCause("plain text", [KEY])).toBe("plain text");
    expect(redactCause(error, [])).toBe(error);
  });

  it("redactCause copies an Error that mentions a secret: message, stack, own fields and the cause chain", () => {
    const inner = new Error(`inner ${KEY}`);
    const error = Object.assign(new TypeError(`outer ${KEY}`, { cause: inner }), { request: { headers: { authorization: `Bearer ${KEY}` } }, code: "E_FAIL" });
    const copy = redactCause(error, [KEY]) as Error & { request: unknown; code: string };
    expect(copy).not.toBe(error);
    expect(copy.name).toBe("TypeError");
    expect(copy.message).toBe(`outer ${REDACTED}`);
    expect(copy.stack).not.toContain(KEY);
    expect(copy.request).toEqual({ headers: { authorization: `Bearer ${REDACTED}` } });
    expect(copy.code).toBe("E_FAIL");
    expect((copy.cause as Error).message).toBe(`inner ${REDACTED}`);
    expect(error.message).toBe(`outer ${KEY}`);
  });

  it("redactCause finds a secret only in the cause, or in an own field, and redacts plain data too", () => {
    const viaCause = new Error("outer", { cause: `the key ${KEY}` });
    expect((redactCause(viaCause, [KEY]) as Error).cause).toBe(`the key ${REDACTED}`);
    const viaField = Object.assign(new Error("outer"), { [KEY]: true });
    expect(Object.keys(redactCause(viaField, [KEY]) as object)).toContain(REDACTED);
    const noStack = new Error(`m ${KEY}`);
    noStack.stack = undefined;
    expect((redactCause(noStack, [KEY]) as Error).stack).toBeUndefined();
    expect(redactCause({ header: KEY }, [KEY])).toEqual({ header: REDACTED });
  });

  it("an object that throws when listed is treated as not mentioning anything", () => {
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("no");
        },
      },
    );
    expect(redactCause(hostile, [KEY])).toBe(hostile);
  });
});

describe("Transport: programming errors", () => {
  it("without any fetch the client says to pass one", () => {
    const original = globalThis.fetch;
    try {
      (globalThis as { fetch?: unknown }).fetch = undefined;
      expect(() => new Platic({ apiKey: KEY })).toThrow(/No fetch available/);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("an unknown operation and a body where none is taken are refused before sending", async () => {
    const { fetch, sent } = fakeFetch(ok({}));
    const transport = new Transport({ apiKey: KEY, fetch });
    await expect(transport.call("notAnOperation" as never, {})).rejects.toThrow(/Unknown operation notAnOperation/);
    await expect(transport.call("listAgents", { body: { x: 1 } } as never)).rejects.toThrow(/listAgents takes no body/);
    expect(sent).toHaveLength(0);
  });

  it("negative or non-finite timing options are refused", () => {
    const { fetch } = fakeFetch(ok({}));
    expect(() => new Transport({ apiKey: KEY, fetch, retryDelayMs: -1 })).toThrow(/retryDelayMs must be zero or more/);
    expect(() => new Transport({ apiKey: KEY, fetch, maxRetryDelayMs: Number.NaN })).toThrow(/maxRetryDelayMs must be zero or more/);
    expect(() => new Transport({ apiKey: KEY, fetch, timeoutMs: 0 })).toThrow(/timeoutMs must be a positive number/);
  });
});

describe("Transport.putBytes: the upload of a large file's bytes", () => {
  const bytes = new TextEncoder().encode("hello");
  const upload = { ...info, operation: "createFile" };
  const session = "https://uploads.example.com/session/abc123secret";

  it("refuses a session that is not a URL, or that is plain http to another machine, without sending", async () => {
    const { fetch, sent } = fakeFetch(new Response(null, { status: 200 }));
    const transport = new Transport({ apiKey: KEY, fetch });
    await expect(transport.putBytes("not a url", bytes, "text/plain", 1_000, undefined, upload)).resolves.toMatchObject({ ok: false, retryable: false });
    await expect(transport.putBytes("http://uploads.example.com/s", bytes, "text/plain", 1_000, undefined, upload)).resolves.toMatchObject({ ok: false, retryable: false });
    expect(sent).toHaveLength(0);
  });

  it("sends the bytes without the credential and reads 200 or 201 as done, a 503 as retryable", async () => {
    const { fetch, sent } = fakeFetch(new Response(null, { status: 201 }), new Response("busy", { status: 503 }));
    const transport = new Transport({ apiKey: KEY, fetch });
    await expect(transport.putBytes(session, bytes, "text/plain", 1_000, undefined, upload)).resolves.toEqual({ ok: true, status: 201 });
    await expect(transport.putBytes(session, bytes, "text/plain", 1_000, undefined, upload)).resolves.toEqual({ ok: false, status: 503, retryable: true, timedOut: false });
    expect(sent[0]!.headers).toEqual({ "content-type": "text/plain", "content-length": "5" });
    expect(JSON.stringify(sent)).not.toContain(KEY);
  });

  it("an attempt that takes too long is a retryable timeout", async () => {
    const { fetch } = fakeFetch("hang");
    const transport = new Transport({ apiKey: KEY, fetch });
    await expect(transport.putBytes(session, bytes, "text/plain", 20, undefined, upload)).resolves.toMatchObject({ ok: false, status: null, retryable: true, timedOut: true });
  });

  it("an abort before or during the upload throws PlaticAbortError", async () => {
    const before = new AbortController();
    before.abort();
    const transport = new Transport({ apiKey: KEY, fetch: fakeFetch("hang").fetch });
    await expect(transport.putBytes(session, bytes, "text/plain", 1_000, before.signal, upload)).rejects.toBeInstanceOf(PlaticAbortError);
    const during = new AbortController();
    const pending = transport.putBytes(session, bytes, "text/plain", 1_000, during.signal, upload);
    during.abort();
    await expect(pending).rejects.toThrow(/createFile was aborted/);
  });

  it("a failed connection keeps the session URL out of the cause", async () => {
    const transport = new Transport({ apiKey: KEY, fetch: fakeFetch(new TypeError(`connect ECONNREFUSED ${session}`)).fetch });
    const result = await transport.putBytes(session, bytes, "text/plain", 1_000, undefined, upload);
    expect(result).toMatchObject({ ok: false, retryable: true, timedOut: false });
    expect(String((result as { cause: Error }).cause.message)).toBe(`connect ECONNREFUSED ${REDACTED}`);
  });
});

describe("apiError: answers that do not follow the error contract", () => {
  const headers = new Headers();

  it("an unknown status with an unknown text is UNEXPECTED_RESPONSE, and the text is the message", () => {
    const error = apiError(499, { error: "Client went away" }, info, headers);
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ code: "UNEXPECTED_RESPONSE", message: "Client went away" });
  });

  it("an empty answer falls back to the method and path", () => {
    expect(apiError(499, { error: "" }, info, headers).message).toBe("HTTP 499 from GET /v1/agents/{agentId}");
    expect(apiError(499, null, info, headers).message).toBe("HTTP 499 from GET /v1/agents/{agentId}");
  });

  it("issues without a message, with a path as a list or as text, read as such", () => {
    const error = apiError(
      400,
      { error: "Bad Request", details: [{ path: ["a", 0, true] }, { path: "config.size.2", message: "too big" }, { path: "$", message: "whole body" }] },
      info,
      headers,
    );
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect((error as InvalidRequestError).issues).toEqual([
      { path: ["a", 0], message: "invalid" },
      { path: ["config", "size", 2], message: "too big" },
      { path: [], message: "whole body" },
    ]);
    expect(error.message).toBe("a.0: invalid; config.size.2: too big; whole body");
  });

  it("a 400 without issues or fields answers empty lists", () => {
    const error = apiError(400, { error: "Bad Request", details: { code: "INVALID_REQUEST", message: "no" } }, info, headers) as InvalidRequestError;
    expect(error.issues).toEqual([]);
    expect(error.fields).toEqual([]);
  });

  it("parseRetryAfter: missing, seconds, a date, and nonsense", () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("2")).toBe(2_000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(parseRetryAfter("soon")).toBeNull();
  });
});

describe("usage errors carry no request", () => {
  it("PlaticUsageError is thrown for a bad option, before any request", () => {
    expect(() => new Platic({ apiKey: KEY, fetch: fakeFetch(ok({})).fetch, maxRetries: -1 })).toThrow(PlaticUsageError);
  });
});
