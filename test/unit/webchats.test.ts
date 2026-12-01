import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  ConflictError,
  InvalidRequestError,
  NotFoundError,
  Platic,
  PlaticConnectionError,
  PlaticTimeoutError,
  PlaticUsageError,
  ServiceUnavailableError,
  WEBCHAT_MODES,
  type ClientOptions,
  type CreateWebChatParams,
  type UpdateWebChatParams,
  type WebChat,
  type WebChatConfigPatch,
  type WebChatDeletion,
  type WebChatMode,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const SCRIPT = '<script\n  src="https://chat.platica.mx/widget.js"\n  data-webchat="wc_pub_1"\n  defer>\n</script>';

const webchat = (extra: Partial<WebChat> = {}): WebChat => ({
  id: "wc-1",
  name: "Soporte",
  agentId: "agent_1",
  mode: "both",
  allowedDomains: ["example.com"],
  config: {
    enabled: true,
    interactiveResponses: { enabled: false, tokens: { carousel: { enabled: true } } },
    attachments: { enabled: true, maxFiles: 16 },
    launcher: { position: "bottom-right", size: 56 },
    window: { path: "/chat", width: 390 },
    inline: { height: 680 },
    appearance: { mode: "light", primary: "#00C577" },
    content: { assistantName: "Soporte" },
    suggestedMessages: { enabled: false, cards: [] },
    prechat: { enabled: false, fields: [] },
    availability: { status: "online" },
    behavior: { rememberOpen: false, displayRules: [{ domain: "example.com", includePaths: ["/**"], excludePaths: [] }] },
  },
  published: true,
  hasUnpublishedChanges: false,
  embed: { publicKey: "wc_pub_1", script: SCRIPT, inline: '<div id="platica-chat"></div>', pageUrl: "https://chat.platica.mx/chat?webchat=wc_pub_1" },
  health: { state: "ok", reason: null, since: "2026-11-12T18:30:00.000Z" },
  creationDate: "2026-11-12T18:30:00.000Z",
  lastUpdate: "2026-11-12T18:30:00.000Z",
  nextStep: "Created and published.",
  ...extra,
});

/** The 503 the API answers when it cannot confirm a change. */
const unconfirmed = () =>
  fail(503, "WEBCHAT_SERVICE_TIMEOUT", "The web chat service did not answer in time. Could not confirm whether the change was applied: read the web chat before trying again.");

afterEach(() => {
  vi.useRealTimers();
});

describe("webchats.list and get", () => {
  it("list returns the envelope's data, the list itself, and is repeated as a read", async () => {
    const { fetch, sent } = fakeFetch(
      failWith(502, "upstream"),
      json(200, { status: "success", message: "1 web chat", data: [webchat()], nextStep: "Each web chat says what follows." }),
    );
    const list = await client(fetch).webchats.list();
    expectTypeOf(list).toEqualTypeOf<WebChat[]>();
    expect(list).toEqual([webchat()]);
    expect(calls(sent)).toEqual(["GET /v1/webchats", "GET /v1/webchats"]);
  });

  it("get returns the web chat with its embed and health", async () => {
    const { fetch, sent } = fakeFetch(ok(webchat({ hasUnpublishedChanges: true })));
    const read = await client(fetch).webchats.get("wc-1");
    expectTypeOf(read).toEqualTypeOf<WebChat>();
    expect(read.embed.script).toBe(SCRIPT);
    expect(read.hasUnpublishedChanges).toBe(true);
    expect(calls(sent)).toEqual(["GET /v1/webchats/wc-1"]);
  });

  it("a web chat that is not in the workspace is NotFoundError WEBCHAT_NOT_FOUND", async () => {
    const { fetch, sent } = fakeFetch(fail(404, "WEBCHAT_NOT_FOUND", "Web chat not found."));
    const error = await client(fetch)
      .webchats.get("wc-nope")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ status: 404, code: "WEBCHAT_NOT_FOUND" });
    expect(sent).toHaveLength(1);
  });

  it("refuses a call without an id before sending anything", async () => {
    const { fetch, sent } = fakeFetch(ok(webchat()));
    await expect(client(fetch).webchats.get("")).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(client(fetch).webchats.publish(undefined as never)).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });
});

describe("webchats.create", () => {
  it("sends what it is given and returns the web chat, 201, with the code to paste", async () => {
    const params: CreateWebChatParams = { name: "Soporte", agentId: "agent_1", allowedDomains: ["example.com"], config: { appearance: { primary: "#111111" } } };
    const { fetch, sent } = fakeFetch(json(201, { status: "success", message: "Web chat created and published", data: webchat() }));
    const created = await client(fetch).webchats.create(params);
    expectTypeOf(created).toEqualTypeOf<WebChat>();
    expect(created.embed.script).toBe(SCRIPT);
    expect(calls(sent)).toEqual(["POST /v1/webchats"]);
    expect(sent[0]!.body).toEqual(params);
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("takes only a name; mode and agentId are left to the API", async () => {
    const { fetch, sent } = fakeFetch(ok(webchat({ agentId: null, allowedDomains: [] }), 201));
    await client(fetch).webchats.create({ name: "Página", mode: "page" });
    expect(sent[0]!.body).toEqual({ name: "Página", mode: "page" });
  });

  it("is sent once: not after a 503 that could not confirm it, a 502, a 504 or a lost answer", async () => {
    for (const reply of [unconfirmed(), failWith(502, "upstream"), failWith(504, "upstream")]) {
      const { fetch, sent } = fakeFetch(reply, ok(webchat(), 201));
      const error = (await client(fetch)
        .webchats.create({ name: "Soporte" })
        .catch((e: unknown) => e)) as ServiceUnavailableError;
      expect(error).toBeInstanceOf(ServiceUnavailableError);
      expect(error.request.attempts).toBe(1);
      expect(sent).toHaveLength(1);
    }
    const lost = fakeFetch(dropped(), ok(webchat(), 201));
    expect(
      await client(lost.fetch)
        .webchats.create({ name: "Soporte" })
        .catch((e: unknown) => e),
    ).toBeInstanceOf(PlaticConnectionError);
    expect(lost.sent).toHaveLength(1);
  });

  it("the 503 keeps the API's code and its advice to read before trying again", async () => {
    const { fetch } = fakeFetch(unconfirmed());
    const error = (await client(fetch)
      .webchats.create({ name: "Soporte" })
      .catch((e: unknown) => e)) as ServiceUnavailableError;
    expect(error).toMatchObject({ status: 503, code: "WEBCHAT_SERVICE_TIMEOUT" });
    expect(error.message).toContain("read the web chat before trying again");
  });

  it("a config the service refuses is InvalidRequestError with each issue's path as a list", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_REQUEST", "The web chat configuration is not valid.", {
        issues: [{ path: "config.content.assistantImage", code: "image_unprocessable", message: "Could not download or process the image." }],
      }),
    );
    const error = (await client(fetch)
      .webchats.create({ name: "Soporte", config: { content: { assistantImage: "https://example.com/a.png" } } })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.issues).toEqual([{ path: ["config", "content", "assistantImage"], code: "image_unprocessable", message: "Could not download or process the image." }]);
  });

  it("an agent that does not exist is NotFoundError AGENT_NOT_FOUND", async () => {
    const { fetch } = fakeFetch(fail(404, "AGENT_NOT_FOUND", "Agent not found."));
    expect(
      await client(fetch)
        .webchats.create({ name: "Soporte", agentId: "nope" })
        .catch((e: unknown) => e),
    ).toMatchObject({ status: 404, code: "AGENT_NOT_FOUND" });
  });

  it("refuses a call without params before sending anything", async () => {
    const { fetch, sent } = fakeFetch(ok(webchat(), 201));
    await expect(client(fetch).webchats.create(undefined as never)).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });
});

describe("webchats.update", () => {
  it("sends only the changes, nulls included, and returns the web chat with the draft pending", async () => {
    const changes: UpdateWebChatParams = { agentId: null, config: { enabled: false, content: { assistantImage: null } } };
    const saved = webchat({ agentId: null, hasUnpublishedChanges: true, health: { state: "paused", reason: null, since: null } });
    const { fetch, sent } = fakeFetch(ok(saved));
    const result = await client(fetch).webchats.update("wc-1", changes);
    expect(result).toEqual(saved);
    expect(calls(sent)).toEqual(["PATCH /v1/webchats/wc-1"]);
    expect(sent[0]!.body).toEqual(changes);
  });

  it("is repeated as it is, without a key, after a lost answer or a 503 that could not confirm it", async () => {
    const changes: UpdateWebChatParams = { allowedDomains: ["example.com", "shop.example.com"] };
    const { fetch, sent } = fakeFetch(dropped(), unconfirmed(), ok(webchat({ allowedDomains: ["example.com", "shop.example.com"], hasUnpublishedChanges: true })));
    await expect(client(fetch).webchats.update("wc-1", changes)).resolves.toMatchObject({ allowedDomains: ["example.com", "shop.example.com"] });
    expect(calls(sent)).toEqual(["PATCH /v1/webchats/wc-1", "PATCH /v1/webchats/wc-1", "PATCH /v1/webchats/wc-1"]);
    expect(sent.every((r) => JSON.stringify(r.body) === JSON.stringify(changes) && r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("a change the service cannot make is ConflictError WEBCHAT_CONFLICT, not retried", async () => {
    const { fetch, sent } = fakeFetch(fail(409, "WEBCHAT_CONFLICT", "The web chat cannot change in its current state."));
    const error = await client(fetch)
      .webchats.update("wc-1", { mode: "embed" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: "WEBCHAT_CONFLICT" });
    expect(sent).toHaveLength(1);
  });
});

describe("webchats.publish and delete", () => {
  it("publish puts the draft live, and is repeated after a 503 that left it half on", async () => {
    const live = webchat({ hasUnpublishedChanges: false, health: { state: "ok", reason: null, since: null } });
    const { fetch, sent } = fakeFetch(unconfirmed(), ok(live));
    const result = await client(fetch).webchats.publish("wc-1");
    expectTypeOf(result).toEqualTypeOf<WebChat>();
    expect(result).toEqual(live);
    expect(calls(sent)).toEqual(["POST /v1/webchats/wc-1/publish", "POST /v1/webchats/wc-1/publish"]);
    expect(sent.every((r) => r.body === undefined && r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("delete returns { id, deleted: true } and is repeated after a lost answer or a 503", async () => {
    const deletion: WebChatDeletion = { id: "wc-1", deleted: true, nextStep: "Deleted for good." };
    const { fetch, sent } = fakeFetch(dropped(), unconfirmed(), ok(deletion));
    const result = await client(fetch).webchats.delete("wc-1");
    expectTypeOf(result).toEqualTypeOf<WebChatDeletion>();
    expect(result).toEqual(deletion);
    expect(calls(sent)).toEqual(["DELETE /v1/webchats/wc-1", "DELETE /v1/webchats/wc-1", "DELETE /v1/webchats/wc-1"]);
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });
});

describe("how long a web chat change waits", () => {
  it("create, update, publish and delete wait 70 s for the web chat service unless the call says otherwise", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    const platic = client(fetch, { timeoutMs: 15, maxRetries: 0 });
    const changes = [
      () => platic.webchats.create({ name: "Soporte" }),
      () => platic.webchats.update("wc-1", { name: "Ventas" }),
      () => platic.webchats.publish("wc-1"),
      () => platic.webchats.delete("wc-1"),
    ];
    for (const call of changes) {
      let outcome: unknown = "pending";
      const pending = call().then(
        () => (outcome = "answered"),
        (error: unknown) => (outcome = error),
      );
      await vi.advanceTimersByTimeAsync(69_999);
      expect(outcome).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(outcome).toBeInstanceOf(PlaticTimeoutError);
    }
    const read = platic.webchats.get("wc-1").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(15);
    expect(await read).toBeInstanceOf(PlaticTimeoutError);
    const quick = platic.webchats.publish("wc-1", { timeoutMs: 1_000 }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await quick).toBeInstanceOf(PlaticTimeoutError);
  });
});

describe("web chat types", () => {
  it("knows the modes, and config is partial in create and update", () => {
    expect([...WEBCHAT_MODES]).toEqual(["embed", "page", "both"]);
    expectTypeOf<WebChat["mode"]>().toEqualTypeOf<WebChatMode>();
    expectTypeOf<CreateWebChatParams["config"]>().toEqualTypeOf<WebChatConfigPatch | undefined>();
    expectTypeOf<UpdateWebChatParams["config"]>().toEqualTypeOf<WebChatConfigPatch | undefined>();
    expectTypeOf<WebChatConfigPatch["enabled"]>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<NonNullable<WebChat["config"]>["enabled"]>().toEqualTypeOf<boolean>();
    const patch: WebChatConfigPatch = { launcher: { size: 64 } };
    expect(patch.launcher).toEqual({ size: 64 });
  });
});
