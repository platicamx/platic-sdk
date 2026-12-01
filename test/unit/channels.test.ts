import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  ChannelConnectionTimeoutError,
  CONNECTABLE_CHANNEL_TYPES,
  ConflictError,
  emailMailboxKind,
  InvalidRequestError,
  isEmailMailbox,
  NotFoundError,
  Platic,
  PlaticAbortError,
  PlaticApiError,
  PlaticConnectionError,
  PlaticTimeoutError,
  PlaticUsageError,
  ServiceUnavailableError,
  WIZARD_CHANNEL_TYPES,
  type Channel,
  type ChannelConnection,
  type ChannelConnectionPage,
  type ChannelConnectionStatus,
  type ChannelConnectionType,
  type ChannelDeletion,
  type ClientOptions,
  type ConnectableChannelType,
  type DisconnectedChannel,
  type EmailMailboxKind,
  type WizardChannelType,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok, page } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const channel = (id: string, extra: Partial<Channel> = {}): Channel => ({
  id,
  prefixedChannelId: `fb-${id}`,
  platform: "messenger",
  channelType: "messenger",
  isConnected: true,
  status: "active",
  defaultAgentId: null,
  name: `Página ${id}`,
  displayPhoneNumber: null,
  phoneNumber: null,
  businessId: null,
  wabaId: null,
  kind: "messaging",
  commentAutoReply: null,
  creationDate: "2026-11-12T18:00:00.000Z",
  lastUpdate: "2026-11-12T18:00:00.000Z",
  health: { state: "ok", reason: null, since: "2026-11-12T18:00:00.000Z" },
  ...extra,
});

const connection = (status: ChannelConnectionStatus, extra: Partial<ChannelConnection> = {}): ChannelConnection => ({
  id: "chc_1",
  type: "messenger",
  completion: "authorize",
  status,
  authorizeIn: ["connected", "failed", "cancelled", "expired"].includes(status) ? null : "https://app.platica.mx/workspace/ws1/connect/channel/chc_1",
  shareUrl: ["connected", "failed", "cancelled", "expired"].includes(status) ? null : "https://app.platica.mx/connect/chc_1?t=share",
  createdAt: "2026-11-12T18:40:00.000Z",
  expiresAt: "2026-11-12T19:40:00.000Z",
  agentId: "agent_1",
  availableAssets: [],
  channels: [],
  error: null,
  nextStep: "Check this connection again.",
  ...extra,
});

afterEach(() => {
  vi.useRealTimers();
});

describe("channels.list", () => {
  it("returns the workspace's channels from `data`, as the API writes them", async () => {
    const { fetch, sent } = fakeFetch(ok([channel("a"), channel("b")]));
    const list = await client(fetch).channels.list();
    expectTypeOf(list).toEqualTypeOf<Channel[]>();
    expect(list).toEqual([channel("a"), channel("b")]);
    expect(calls(sent)).toEqual(["GET /v1/channels"]);
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("is repeated as a read", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), ok([]));
    await expect(client(fetch).channels.list()).resolves.toEqual([]);
    expect(sent).toHaveLength(2);
  });

  it("an answer in the old shape, grouped by workspace, is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(json(200, { workspaces: [{ id: "ws1", name: "Main", channels: [channel("a")] }] }));
    const error = (await client(fetch)
      .channels.list()
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ status: 200, code: "UNEXPECTED_RESPONSE" });
  });

  it("a credential of several workspaces without the client's workspace is InvalidRequestError with the ones available", async () => {
    const available = ["ws1", "ws2"];
    const { fetch } = fakeFetch(fail(400, "INVALID_REQUEST", "Must specify a valid workspace (multi-workspace credential)", { available }));
    const error = (await client(fetch)
      .channels.list()
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.details).toMatchObject({ available });
  });
});

describe("channels.get, update, disconnect and delete", () => {
  it("get returns the channel in `data` and takes a prefixedChannelId", async () => {
    const { fetch, sent } = fakeFetch(failWith(502, "upstream"), ok(channel("a")));
    const read = await client(fetch).channels.get("fb-a/1");
    expectTypeOf(read).toEqualTypeOf<Channel>();
    expect(read).toEqual(channel("a"));
    expect(calls(sent)).toEqual(["GET /v1/channels/fb-a%2F1", "GET /v1/channels/fb-a%2F1"]);
  });

  it("get throws for an answer without the envelope; a deleted channel is NotFoundError CHANNEL_NOT_FOUND", async () => {
    const { fetch } = fakeFetch(json(200, { channel: channel("a") }), fail(404, "CHANNEL_NOT_FOUND", "Channel x not found in workspace ws1"));
    const platic = client(fetch);
    await expect(platic.channels.get("a")).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
    const missing = await platic.channels.get("x").catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(missing).toMatchObject({ status: 404, code: "CHANNEL_NOT_FOUND" });
  });

  it("update sends the fields it is given and is repeated as it is, without a key", async () => {
    const updated = channel("a", { defaultAgentId: "agent_2", name: "Tienda" });
    const { fetch, sent } = fakeFetch(dropped(), ok(updated));
    const result = await client(fetch).channels.update("a", { defaultAgentId: "agent_2", name: "Tienda" });
    expect(result).toEqual(updated);
    expect(calls(sent)).toEqual(["PATCH /v1/channels/a", "PATCH /v1/channels/a"]);
    expect(sent.map((r) => r.body)).toEqual([
      { defaultAgentId: "agent_2", name: "Tienda" },
      { defaultAgentId: "agent_2", name: "Tienda" },
    ]);
    expect(sent.map((r) => r.headers["idempotency-key"])).toEqual([undefined, undefined]);
  });

  it("update with null unassigns the agent; a 409 USE_CONNECTIONS keeps its nextStep", async () => {
    const nextStep = "Start a connection of the same type with POST /v1/channels/connections { type }; a person authorizes it at authorizeIn.";
    const { fetch, sent } = fakeFetch(ok(channel("a")), fail(409, "USE_CONNECTIONS", "A channel is connected by starting a connection, not by setting isConnected.", { nextStep }));
    const platic = client(fetch);
    await platic.channels.update("a", { defaultAgentId: null });
    expect(sent[0]!.body).toEqual({ defaultAgentId: null });
    const error = (await platic.channels.update("a", { isConnected: true } as never).catch((e: unknown) => e)) as ConflictError;
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ status: 409, code: "USE_CONNECTIONS", details: { nextStep } });
    expect(error.connectUrl).toBeNull();
    expect(sent).toHaveLength(2);
  });

  it("disconnect returns the channel with nextStep and is repeated after a lost answer", async () => {
    const disconnected: DisconnectedChannel = {
      ...channel("a", { isConnected: false, health: { state: "disconnected", reason: "disconnected", since: null } }),
      nextStep: "Disconnected.",
    };
    const { fetch, sent } = fakeFetch(dropped(), ok(disconnected));
    const result = await client(fetch).channels.disconnect("a");
    expectTypeOf(result).toEqualTypeOf<DisconnectedChannel>();
    expect(result).toEqual(disconnected);
    expect(calls(sent)).toEqual(["POST /v1/channels/a/disconnect", "POST /v1/channels/a/disconnect"]);
    expect(sent.every((r) => r.body === undefined && r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("delete is repeated after a lost answer or a 503, without a key: a deleted channel answers deleted again", async () => {
    const deletion: ChannelDeletion = { id: "a", deleted: true, nextStep: "Removed from this workspace." };
    const removed = fakeFetch(ok(deletion));
    const result = await client(removed.fetch).channels.delete("a");
    expectTypeOf(result).toEqualTypeOf<ChannelDeletion>();
    expect(result).toEqual(deletion);
    expect(calls(removed.sent)).toEqual(["DELETE /v1/channels/a"]);

    const lost = fakeFetch(dropped(), ok(deletion));
    await expect(client(lost.fetch).channels.delete("a")).resolves.toEqual(deletion);
    expect(calls(lost.sent)).toEqual(["DELETE /v1/channels/a", "DELETE /v1/channels/a"]);
    const busy = fakeFetch(failWith(503, "busy"), ok(deletion));
    await expect(client(busy.fetch).channels.delete("a")).resolves.toEqual(deletion);
    expect(busy.sent).toHaveLength(2);
    expect([...lost.sent, ...busy.sent].every((r) => r.body === undefined && r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("delete of a channel that never existed is NotFoundError, not retried", async () => {
    const { fetch, sent } = fakeFetch(fail(404, "CHANNEL_NOT_FOUND", "Channel nope not found in workspace ws1"));
    const error = await client(fetch)
      .channels.delete("nope")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ code: "CHANNEL_NOT_FOUND" });
    expect(sent).toHaveLength(1);
  });

  it("disconnect, delete and select wait 130 s for the provider unless the call says otherwise", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    const platic = client(fetch, { timeoutMs: 15, maxRetries: 0 });
    for (const call of [() => platic.channels.delete("a"), () => platic.channels.disconnect("a"), () => platic.channels.connections.select("chc_1", ["p1"])]) {
      let outcome: unknown = "pending";
      const pending = call().then(
        () => (outcome = "answered"),
        (error: unknown) => (outcome = error),
      );
      await vi.advanceTimersByTimeAsync(129_999);
      expect(outcome).toBe("pending");
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(outcome).toBeInstanceOf(PlaticTimeoutError);
    }
    const quick = platic.channels.disconnect("a", { timeoutMs: 1_000 }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await quick).toBeInstanceOf(PlaticTimeoutError);
  });
});

describe("channels.connect", () => {
  it("starts a connection: 201, completion, shareUrl and authorizeIn, no key", async () => {
    const started = connection("awaiting_user");
    const { fetch, sent } = fakeFetch(json(201, { status: "success", message: "Send shareUrl to whoever manages the page", data: started }));
    const result = await client(fetch).channels.connect({ type: "messenger", agentId: "agent_1", expiresInMinutes: 4320 });
    expectTypeOf(result).toEqualTypeOf<ChannelConnection>();
    expect(result).toEqual(started);
    expect(result).toMatchObject({ completion: "authorize", shareUrl: "https://app.platica.mx/connect/chc_1?t=share" });
    expect(calls(sent)).toEqual(["POST /v1/channels/connections"]);
    expect(sent[0]!.body).toEqual({ type: "messenger", agentId: "agent_1", expiresInMinutes: 4320 });
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("WhatsApp, email, Gmail and Outlook start a wizard connection: authorizeIn opens the wizard, no shareUrl", async () => {
    const types = ["whatsapp", "email", "gmail", "outlook"] as const;
    const { fetch, sent } = fakeFetch(
      ...types.map((type) =>
        ok(connection("awaiting_user", { type, completion: "wizard", shareUrl: null, authorizeIn: `https://app.platica.mx/workspace/ws1/integrations/channels/${type}` }), 201),
      ),
    );
    const platic = client(fetch);
    for (const type of types) {
      const started = await platic.channels.connect({ type });
      expect(started).toMatchObject({ type, completion: "wizard", shareUrl: null });
    }
    expect(sent.map((r) => r.body)).toEqual(types.map((type) => ({ type })));
  });

  it("leaves out agentId when it is not given", async () => {
    const { fetch, sent } = fakeFetch(ok(connection("awaiting_user"), 201));
    await client(fetch).channels.connect({ type: "instagram" });
    expect(sent[0]!.body).toEqual({ type: "instagram" });
  });

  it("telegram, sms and voice are ConflictError CHANNEL_TYPE_NOT_AVAILABLE with channelsUrl", async () => {
    const channelsUrl = "https://app.platica.mx/workspace/ws1/integrations/channels";
    const types = ["telegram", "sms", "voice"] as const;
    const { fetch, sent } = fakeFetch(...types.map((type) => fail(409, "CHANNEL_TYPE_NOT_AVAILABLE", `A "${type}" channel cannot be connected through the API.`, { channelsUrl })));
    const platic = client(fetch);
    for (const type of types) {
      const error = (await platic.channels.connect({ type }).catch((e: unknown) => e)) as ConflictError;
      expect(error).toBeInstanceOf(ConflictError);
      expect(error).toMatchObject({ code: "CHANNEL_TYPE_NOT_AVAILABLE", channelsUrl, connectUrl: null });
    }
    expect(sent.map((r) => r.body)).toEqual(types.map((type) => ({ type })));
  });

  it("is sent once: not after a lost answer, nor after a 502, 503 or 504", async () => {
    const lost = fakeFetch(dropped(), ok(connection("awaiting_user"), 201));
    const error = (await client(lost.fetch)
      .channels.connect({ type: "messenger" })
      .catch((e: unknown) => e)) as PlaticConnectionError;
    expect(error).toBeInstanceOf(PlaticConnectionError);
    expect(error.request.attempts).toBe(1);
    expect(lost.sent).toHaveLength(1);
    for (const status of [502, 503, 504]) {
      const { fetch, sent } = fakeFetch(failWith(status, "upstream"), ok(connection("awaiting_user"), 201));
      expect(
        await client(fetch)
          .channels.connect({ type: "messenger" })
          .catch((e: unknown) => e),
      ).toBeInstanceOf(ServiceUnavailableError);
      expect(sent).toHaveLength(1);
    }
  });

  it("an older API's CONNECT_IN_PLATICA still carries connectUrl and nextStep", async () => {
    const connectUrl = "https://app.platica.mx/workspace/ws1/integrations/channels/email/new";
    const nextStep = "Ask a person with access to Integrations in this workspace to open connectUrl and connect it there.";
    const { fetch } = fakeFetch(fail(409, "CONNECT_IN_PLATICA", 'A "email" channel is connected in Platica, not through the API.', { connectUrl, nextStep }));
    const error = (await client(fetch)
      .channels.connect({ type: "email" })
      .catch((e: unknown) => e)) as ConflictError;
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ status: 409, code: "CONNECT_IN_PLATICA", message: 'A "email" channel is connected in Platica, not through the API.' });
    expect(error.connectUrl).toBe(connectUrl);
    expect(error.details.connectUrl).toBe(connectUrl);
    expect(error.details.nextStep).toBe(nextStep);
  });

  it("web chat is ConflictError USE_WEBCHATS, and an unknown type InvalidRequestError", async () => {
    const issues = [{ path: ["type"], message: 'Unknown channel type "fax".' }];
    const { fetch } = fakeFetch(
      fail(409, "USE_WEBCHATS", "Web chat and web pages are not connected through connections.", { nextStep: "Create it with POST /v1/webchats." }),
      fail(400, "INVALID_REQUEST", 'Unknown channel type "fax".', { issues }),
    );
    const platic = client(fetch);
    const webchat = (await platic.channels.connect({ type: "webchat" }).catch((e: unknown) => e)) as ConflictError;
    expect(webchat).toBeInstanceOf(ConflictError);
    expect(webchat).toMatchObject({ code: "USE_WEBCHATS", details: { nextStep: "Create it with POST /v1/webchats." } });
    const unknown = (await platic.channels.connect({ type: "fax" } as never).catch((e: unknown) => e)) as InvalidRequestError;
    expect(unknown).toBeInstanceOf(InvalidRequestError);
    expect(unknown.issues).toEqual(issues);
  });

  it("refuses a call without params before sending anything", async () => {
    const { fetch, sent } = fakeFetch(ok(connection("awaiting_user"), 201));
    await expect(client(fetch).channels.connect(undefined as never)).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });

  it("knows the types completed by authorizing and the ones completed in a wizard", () => {
    expect([...CONNECTABLE_CHANNEL_TYPES]).toEqual(["messenger", "instagram", "facebook-comments", "instagram-comments"]);
    expect([...WIZARD_CHANNEL_TYPES]).toEqual(["whatsapp", "email", "gmail", "outlook"]);
    expectTypeOf<ChannelConnectionType>().toEqualTypeOf<ConnectableChannelType | WizardChannelType>();
    expectTypeOf<ChannelConnection["type"]>().toEqualTypeOf<ChannelConnectionType>();
    expectTypeOf<ChannelConnection["completion"]>().toEqualTypeOf<"authorize" | "wizard">();
    expectTypeOf<ChannelConnection["shareUrl"]>().toEqualTypeOf<string | null>();
  });
});

describe("mailboxes", () => {
  const MAILBOX_ID = "em-sales+mx@example.com";
  const ENCODED = "em-sales%2Bmx%40example.com";
  const mailbox = (extra: Partial<Channel> = {}): Channel =>
    channel(MAILBOX_ID, { prefixedChannelId: MAILBOX_ID, platform: "email", channelType: "email_mailbox", name: "sales+mx@example.com", ...extra });

  it("get, update, disconnect and delete encode the @ and + of an em-<address> id as one path segment", async () => {
    const box = mailbox();
    const { fetch, sent } = fakeFetch(
      ok(box),
      ok(box),
      ok({ ...box, isConnected: false, nextStep: "Connect it again in Platica." }),
      ok({ id: MAILBOX_ID, deleted: true, nextStep: "Connect it again to use it." }),
    );
    const platic = client(fetch);
    await expect(platic.channels.get(MAILBOX_ID)).resolves.toEqual(box);
    await platic.channels.update(MAILBOX_ID, { name: "Ventas" });
    await platic.channels.disconnect(MAILBOX_ID);
    await expect(platic.channels.delete(MAILBOX_ID)).resolves.toMatchObject({ id: MAILBOX_ID, deleted: true });
    expect(calls(sent)).toEqual([`GET /v1/channels/${ENCODED}`, `PATCH /v1/channels/${ENCODED}`, `POST /v1/channels/${ENCODED}/disconnect`, `DELETE /v1/channels/${ENCODED}`]);
  });

  it("a channel has no provider: platform says what it is", () => {
    expectTypeOf<Channel>().not.toHaveProperty("provider");
    expect(Object.keys(mailbox())).not.toContain("provider");
  });

  it("isEmailMailbox: platform email, channelType email_mailbox or an em- id, in any case", () => {
    expect(isEmailMailbox(mailbox())).toBe(true);
    expect(isEmailMailbox(mailbox({ channelType: null }))).toBe(true);
    expect(isEmailMailbox(mailbox({ platform: null }))).toBe(true);
    expect(isEmailMailbox(mailbox({ platform: null, channelType: null, prefixedChannelId: null, id: "EM-Sales@Example.com" }))).toBe(true);
    expect(isEmailMailbox(mailbox({ platform: " Email ", channelType: null, prefixedChannelId: "x" }))).toBe(true);
    expect(isEmailMailbox(channel("a"))).toBe(false);
    expect(isEmailMailbox(channel("wc-1", { prefixedChannelId: "wc-1", platform: "webchat", channelType: "webchat" }))).toBe(false);
  });

  it("emailMailboxKind without provider: a mailbox from the API is unknown, any other channel null", async () => {
    expectTypeOf(emailMailboxKind).returns.toEqualTypeOf<EmailMailboxKind | "unknown" | null>();
    const { fetch } = fakeFetch(ok([mailbox(), channel("a")]));
    const list = await client(fetch).channels.list();
    expect(list.map((item) => emailMailboxKind(item))).toEqual(["unknown", null]);
    expect(emailMailboxKind(mailbox({ platform: null, channelType: null }))).toBe("unknown");
    expect(emailMailboxKind(channel("wc-1", { prefixedChannelId: "wc-1", platform: "webchat" }))).toBeNull();
    expect(emailMailboxKind(channel("x", { prefixedChannelId: "fb-x", platform: "messenger", channelType: "messenger" }))).toBeNull();
  });

  it("emailMailboxKind still reads a provider saved from an earlier version of the API", () => {
    expect(emailMailboxKind({ ...mailbox(), provider: "amazon_ses" })).toBe("domain");
    expect(emailMailboxKind({ ...mailbox(), provider: "message_bird" })).toBe("domain");
    expect(emailMailboxKind({ ...mailbox({ platform: null, channelType: null }), provider: "messagebird" })).toBe("domain");
    expect(emailMailboxKind({ ...mailbox(), provider: "gmail" })).toBe("gmail");
    expect(emailMailboxKind({ ...mailbox(), provider: " Outlook " })).toBe("outlook");
    expect(emailMailboxKind({ ...mailbox(), provider: null })).toBe("unknown");
    expect(emailMailboxKind({ ...mailbox(), provider: "a_new_provider" })).toBe("unknown");
    expect(emailMailboxKind({ ...channel("a"), provider: "gmail" })).toBeNull();
  });
});

describe("channels.connections", () => {
  it("list sends its filters and returns the page; iterate follows nextPageToken", async () => {
    const first = connection("awaiting_user", { id: "chc_2" });
    const second = connection("awaiting_selection", { id: "chc_1" });
    const { fetch, sent } = fakeFetch(page([first], "chc_next_page_token_16"), page([second], "chc_next_page_token_16"), page([], null));
    const platic = client(fetch);
    const result = await platic.channels.connections.list({ status: "open", type: "messenger", limit: 1 });
    expectTypeOf(result).toEqualTypeOf<ChannelConnectionPage>();
    expect(result).toEqual({ data: [first], nextPageToken: "chc_next_page_token_16" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ status: "open", type: "messenger", limit: "1" });

    const all: ChannelConnection[] = [];
    for await (const item of platic.channels.connections.iterate({ status: "open" })) all.push(item);
    expect(all).toEqual([second]);
    expect(sent.slice(1).map((r) => Object.fromEntries(r.url.searchParams))).toEqual([{ status: "open" }, { status: "open", pageToken: "chc_next_page_token_16" }]);
    expect(calls(sent)).toEqual(["GET /v1/channels/connections", "GET /v1/channels/connections", "GET /v1/channels/connections"]);
  });

  it("list without filters sends no query, is repeated as a read, and refuses an answer that is not a page", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), page([]), ok({ id: "chc_1" }));
    const platic = client(fetch);
    await expect(platic.channels.connections.list()).resolves.toEqual({ data: [], nextPageToken: null });
    expect(sent.map((r) => r.url.search)).toEqual(["", ""]);
    await expect(platic.channels.connections.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });

  it("renewLink posts expiresInMinutes, returns the connection with its new shareUrl, and is repeated after a lost answer", async () => {
    const renewed = connection("awaiting_user", { shareUrl: "https://app.platica.mx/connect/chc_1?t=new", expiresAt: "2026-11-15T18:40:00.000Z" });
    const { fetch, sent } = fakeFetch(dropped(), json(200, { status: "success", message: "New shareable link: the previous one no longer works", data: renewed }));
    const result = await client(fetch).channels.connections.renewLink("chc 1", { expiresInMinutes: 4320 });
    expectTypeOf(result).toEqualTypeOf<ChannelConnection>();
    expect(result).toEqual(renewed);
    expect(calls(sent)).toEqual(["POST /v1/channels/connections/chc%201/link", "POST /v1/channels/connections/chc%201/link"]);
    expect(sent.map((r) => r.body)).toEqual([{ expiresInMinutes: 4320 }, { expiresInMinutes: 4320 }]);
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("renewLink without params sends an empty body; a wizard or finished connection is ConflictError", async () => {
    const { fetch, sent } = fakeFetch(
      ok(connection("awaiting_user")),
      fail(409, "SHARE_LINK_NOT_AVAILABLE", "A wizard connection has no shareable link."),
      fail(409, "CONNECTION_FINISHED", "This connection expired.", { status: "expired" }),
    );
    const platic = client(fetch);
    await platic.channels.connections.renewLink("chc_1");
    expect(sent[0]!.body).toEqual({});
    await expect(platic.channels.connections.renewLink("chc_w")).rejects.toMatchObject({ code: "SHARE_LINK_NOT_AVAILABLE", status: 409 });
    const finished = await platic.channels.connections.renewLink("chc_x").catch((e: unknown) => e);
    expect(finished).toBeInstanceOf(ConflictError);
    expect(finished).toMatchObject({ code: "CONNECTION_FINISHED", details: { status: "expired" } });
    expect(sent).toHaveLength(3);
  });

  it("get reads a connection and is repeated as a read", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), ok(connection("authorizing")));
    await expect(client(fetch).channels.connections.get("chc_1")).resolves.toMatchObject({ status: "authorizing" });
    expect(calls(sent)).toEqual(["GET /v1/channels/connections/chc_1", "GET /v1/channels/connections/chc_1"]);
  });

  it("select sends the platformIds and is sent once", async () => {
    const assets = ["page_1", "page_2"] as const;
    const installing = connection("installing");
    const { fetch, sent } = fakeFetch(ok(installing));
    await expect(client(fetch).channels.connections.select("chc_1", assets)).resolves.toEqual(installing);
    expect(calls(sent)).toEqual(["POST /v1/channels/connections/chc_1/select"]);
    expect(sent[0]!.body).toEqual({ assets: ["page_1", "page_2"] });
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();

    const lost = fakeFetch(dropped(), ok(installing));
    expect(
      await client(lost.fetch)
        .channels.connections.select("chc_1", assets)
        .catch((e: unknown) => e),
    ).toBeInstanceOf(PlaticConnectionError);
    expect(lost.sent).toHaveLength(1);
  });

  it("cancel returns the cancelled connection and is repeated after a lost answer", async () => {
    const { fetch, sent } = fakeFetch(dropped(), ok(connection("cancelled")));
    await expect(client(fetch).channels.connections.cancel("chc_1")).resolves.toMatchObject({ status: "cancelled", authorizeIn: null });
    expect(calls(sent)).toEqual(["DELETE /v1/channels/connections/chc_1", "DELETE /v1/channels/connections/chc_1"]);
  });
});

describe("channels.connections.wait", () => {
  const read = (c: ChannelConnection) => ok(c);

  it("reads the connection until it is connected and returns it with its channels", async () => {
    const done = connection("connected", { channels: [channel("a")] });
    const { fetch, sent } = fakeFetch(read(connection("awaiting_user")), read(connection("authorizing")), read(connection("installing")), read(done));
    await expect(client(fetch).channels.connections.wait("chc_1", { intervalMs: 5 })).resolves.toEqual(done);
    expect(sent).toHaveLength(4);
    expect(sent.every((r) => r.method === "GET" && r.url.pathname === "/v1/channels/connections/chc_1")).toBe(true);
  });

  it("returns at awaiting_selection, so the caller can choose", async () => {
    const choose = connection("awaiting_selection", { availableAssets: [{ platformId: "page_1", name: "Tienda", installedElsewhere: false }] });
    const { fetch, sent } = fakeFetch(read(connection("authorizing")), read(choose));
    await expect(client(fetch).channels.connections.wait("chc_1", { intervalMs: 5 })).resolves.toEqual(choose);
    expect(sent).toHaveLength(2);
  });

  it("returns a failed, cancelled or expired connection instead of throwing", async () => {
    for (const status of ["failed", "cancelled", "expired"] as const) {
      const ended = connection(status, status === "failed" ? { error: { code: "PERMISSIONS_DENIED", message: "Missing pages_messaging" } } : {});
      const { fetch } = fakeFetch(read(ended));
      await expect(client(fetch).channels.connections.wait("chc_1")).resolves.toEqual(ended);
    }
  });

  it("gives up after timeoutMs with the last state, and never cancels the connection", async () => {
    const { fetch, sent } = fakeFetch(read(connection("awaiting_user")));
    const error = (await client(fetch)
      .channels.connections.wait("chc_1", { intervalMs: 5, timeoutMs: 40 })
      .catch((e: unknown) => e)) as ChannelConnectionTimeoutError;
    expect(error).toBeInstanceOf(ChannelConnectionTimeoutError);
    expect(error).toMatchObject({ connectionId: "chc_1", lastConnection: { status: "awaiting_user" } });
    expect(error.waitedMs).toBeGreaterThanOrEqual(40);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((r) => r.method === "GET")).toBe(true);
  });

  it("reads every 5 s by default", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch, sent } = fakeFetch(read(connection("awaiting_user")), read(connection("connected")));
    const waiting = client(fetch).channels.connections.wait("chc_1");
    await vi.advanceTimersByTimeAsync(4_999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(waiting).resolves.toMatchObject({ status: "connected" });
    expect(sent).toHaveLength(2);
  });

  it("stops at once when the signal aborts", async () => {
    const { fetch } = fakeFetch(read(connection("awaiting_user")));
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    const error = await client(fetch)
      .channels.connections.wait("chc_1", { intervalMs: 1_000, signal: controller.signal })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaticAbortError);
  });

  it("refuses a wait that is not a positive number", async () => {
    const { fetch, sent } = fakeFetch(read(connection("connected")));
    await expect(client(fetch).channels.connections.wait("chc_1", { timeoutMs: 0 })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(client(fetch).channels.connections.wait("chc_1", { intervalMs: -1 })).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });
});
