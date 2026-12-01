import { inspect } from "node:util";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  AI_PROVIDER_IDS,
  InvalidRequestError,
  NotFoundError,
  PermissionDeniedError,
  Platic,
  PlaticTimeoutError,
  RateLimitError,
  ServiceUnavailableError,
  type AiProvider,
  type AiProviderId,
  type ClientOptions,
  type PlaticApiError,
} from "../../src/index.js";
import { REDACTED } from "../../src/core/redact.js";
import { calls, dropped, fail, failWith, fakeFetch, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

/** A key long enough to look real: it must never show up in what the SDK throws. */
const KEY = "sk-proj-synthetic-9f3b2c7d1e-provider-key";

const notConnected = (provider: AiProviderId, name: string): AiProvider => ({
  provider,
  name,
  status: "not_connected",
  health: null,
  fallback: null,
  lastVerifiedAt: null,
  lastError: null,
  secretName: null,
  models: [],
});
const OPENAI: AiProvider = {
  provider: "openai",
  name: "OpenAI",
  status: "connected",
  health: "ok",
  fallback: "platform",
  lastVerifiedAt: "2026-11-13T16:00:00.000Z",
  lastError: null,
  secretName: "Llave de OpenAI",
  models: [
    { id: "gpt-6.1-sol", name: "GPT 6.1 Sol", status: "available", code: null, ownKeyOnly: false },
    { id: "gpt-6-luna", name: "GPT 6 Luna", status: "unavailable", code: "MODEL_OR_DEPLOYMENT_NOT_FOUND", ownKeyOnly: true },
  ],
};

/** Everything a developer or an error reporter could print of an error. */
const everythingOf = (error: unknown) => [String(error), (error as Error).stack ?? "", JSON.stringify(error), inspect(error, { depth: 10, showHidden: true })].join("\n");

afterEach(() => {
  vi.useRealTimers();
});

describe("aiProviders", () => {
  it("list returns the four providers, each with the state of its key", async () => {
    const providers = [OPENAI, notConnected("google", "Google"), notConnected("anthropic", "Anthropic"), notConnected("xai", "xAI")];
    const { fetch, sent } = fakeFetch(ok(providers));
    const list = await client(fetch, { workspace: "ws_2" }).aiProviders.list();
    expectTypeOf(list).toEqualTypeOf<AiProvider[]>();
    expect(list).toEqual(providers);
    expect(list.map((entry) => entry.provider)).toEqual([...AI_PROVIDER_IDS]);
    expect(calls(sent)).toEqual(["GET /v1/ai-providers"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ workspace: "ws_2" });
  });

  it("connect sends the key and the fallback once, and returns the provider as the test left it", async () => {
    const invalid: AiProvider = { ...OPENAI, status: "invalid", lastError: "AUTH_INVALID" };
    const { fetch, sent } = fakeFetch(ok(invalid));
    const provider = await client(fetch).aiProviders.connect("openai", { value: KEY, fallback: "none" });
    expectTypeOf(provider).toEqualTypeOf<AiProvider>();
    // A key that does not work is an answer, not an error.
    expect(provider).toMatchObject({ status: "invalid", lastError: "AUTH_INVALID" });
    expect(calls(sent)).toEqual(["PUT /v1/ai-providers/openai"]);
    expect(sent[0]!.body).toEqual({ value: KEY, fallback: "none" });
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(sent[0]!.url.href).not.toContain(KEY);
  });

  it("connect and verify are sent once: never retried, not even after a lost answer or a 503", async () => {
    for (const reply of [dropped(), fail(503, "VERIFICATION_FAILED", "The key could not be tested")]) {
      const { fetch, sent } = fakeFetch(reply, reply, ok(OPENAI));
      await expect(client(fetch).aiProviders.connect("openai", { value: KEY })).rejects.toMatchObject({ request: { attempts: 1 } });
      await expect(client(fetch).aiProviders.verify("openai")).rejects.toMatchObject({ request: { attempts: 1 } });
      expect(calls(sent)).toEqual(["PUT /v1/ai-providers/openai", "POST /v1/ai-providers/openai/verify"]);
      expect(sent.every((request) => request.headers["idempotency-key"] === undefined)).toBe(true);
    }
  });

  for (const [name, call] of [
    ["connect", (p: Platic) => p.aiProviders.connect("google", { value: KEY })],
    ["verify", (p: Platic) => p.aiProviders.verify("google")],
  ] as const) {
    it(`${name} waits 210 s, the time the API gives the test, unless the call says otherwise`, async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const { fetch } = fakeFetch("hang");
      let outcome: unknown = "pending";
      const pending = call(client(fetch, { timeoutMs: 15 })).then(
        () => (outcome = "answered"),
        (error: unknown) => (outcome = error),
      );
      await vi.advanceTimersByTimeAsync(209_999);
      expect(outcome).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(outcome).toBeInstanceOf(PlaticTimeoutError);
      expect(outcome).toMatchObject({ request: { attempts: 1 } });
    });
  }

  it("a call's own timeoutMs wins over the 210 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    const pending = client(fetch)
      .aiProviders.verify("google", { timeoutMs: 5_000 })
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await pending).toBeInstanceOf(PlaticTimeoutError);
  });

  it("verify tests the stored key again; update changes the fallback; disconnect answers not_connected", async () => {
    const { fetch, sent } = fakeFetch(ok(OPENAI), ok({ ...OPENAI, fallback: "none" }), ok(notConnected("openai", "OpenAI")));
    const platic = client(fetch);
    await expect(platic.aiProviders.verify("openai")).resolves.toEqual(OPENAI);
    await expect(platic.aiProviders.update("openai", { fallback: "none" })).resolves.toMatchObject({ fallback: "none" });
    await expect(platic.aiProviders.disconnect("openai")).resolves.toMatchObject({ status: "not_connected", secretName: null });
    expect(calls(sent)).toEqual(["POST /v1/ai-providers/openai/verify", "PATCH /v1/ai-providers/openai", "DELETE /v1/ai-providers/openai"]);
    expect(sent.map((request) => request.body)).toEqual([undefined, { fallback: "none" }, undefined]);
  });

  it("update and disconnect end the same when repeated: retried as they are, without a key", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), ok(OPENAI), dropped(), ok(notConnected("openai", "OpenAI")));
    const platic = client(fetch);
    await platic.aiProviders.update("openai", { fallback: "platform" });
    await platic.aiProviders.disconnect("openai");
    expect(calls(sent)).toEqual(["PATCH /v1/ai-providers/openai", "PATCH /v1/ai-providers/openai", "DELETE /v1/ai-providers/openai", "DELETE /v1/ai-providers/openai"]);
    expect(sent.every((request) => request.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("the API's refusals keep their code and class", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_PROVIDER", "Unknown provider: use openai, google, anthropic, xai."),
      failWith(400, { code: "INVALID_REQUEST", message: "The key is not valid.", issues: [{ path: ["value"], code: "too_big", message: "value is up to 4096 characters" }] }),
      fail(403, "INSUFFICIENT_SCOPE", "The token can only read."),
      fail(404, "PROVIDER_NOT_FOUND", "That provider has no key connected in this workspace."),
      fail(429, "VERIFICATION_RATE_LIMITED", "This key was tested too many times in the last hour.", {}, { "retry-after": "3600" }),
      fail(503, "TRANSPORT_UNAVAILABLE", "Testing keys is not available right now."),
    );
    const platic = client(fetch);
    const unknown = await platic.aiProviders.verify("mistral" as AiProviderId).catch((e: unknown) => e);
    expect(unknown).toBeInstanceOf(InvalidRequestError);
    expect(unknown).toMatchObject({ code: "INVALID_PROVIDER", request: { path: "/v1/ai-providers/mistral/verify" } });
    const tooLong = (await platic.aiProviders.connect("openai", { value: KEY }).catch((e: unknown) => e)) as InvalidRequestError;
    expect(tooLong.issues).toEqual([{ path: ["value"], code: "too_big", message: "value is up to 4096 characters" }]);
    await expect(platic.aiProviders.update("openai", { fallback: "none" })).rejects.toBeInstanceOf(PermissionDeniedError);
    const missing = await platic.aiProviders.verify("xai").catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(missing).toMatchObject({ code: "PROVIDER_NOT_FOUND" });
    const limited = (await platic.aiProviders.verify("openai").catch((e: unknown) => e)) as RateLimitError;
    expect(limited).toBeInstanceOf(RateLimitError);
    expect(limited).toMatchObject({ code: "VERIFICATION_RATE_LIMITED", retryAfterMs: 3_600_000, request: { attempts: 1 } });
    const down = await platic.aiProviders.connect("openai", { value: KEY }).catch((e: unknown) => e);
    expect(down).toBeInstanceOf(ServiceUnavailableError);
    expect(down).toMatchObject({ code: "TRANSPORT_UNAVAILABLE", request: { attempts: 1 } });
  });

  it("the key never appears in an error, even when the answer or the network error repeats it", async () => {
    const echo = failWith(400, { code: "INVALID_KEY", message: `Invalid key "${KEY}"`, issues: [{ path: ["value"], message: `received ${KEY}` }], received: KEY });
    const answered = (await client(fakeFetch(echo).fetch)
      .aiProviders.connect("openai", { value: KEY })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(answered).toBeInstanceOf(InvalidRequestError);
    expect(answered.message).toBe(`Invalid key "${REDACTED}"`);
    expect(answered.issues[0]).toMatchObject({ path: ["value"], message: `received ${REDACTED}` });
    expect(answered.details).toMatchObject({ received: REDACTED });
    expect(answered.request).toEqual({ operation: "connectAiProvider", method: "PUT", path: "/v1/ai-providers/openai", attempts: 1 });
    expect(everythingOf(answered)).not.toContain(KEY);

    const failing = (async (_url: unknown, init?: RequestInit) => {
      throw new TypeError(`socket closed while sending ${String(init?.body)}`);
    }) as typeof fetch;
    const lost = (await client(failing)
      .aiProviders.connect("openai", { value: KEY })
      .catch((e: unknown) => e)) as PlaticApiError;
    expect((lost.cause as Error).message).toContain(REDACTED);
    expect(everythingOf(lost)).not.toContain(KEY);
  });
});
