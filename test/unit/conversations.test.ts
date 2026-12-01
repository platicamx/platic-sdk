import { describe, expect, expectTypeOf, it } from "vitest";
import {
  NotFoundError,
  Platic,
  PlaticApiError,
  type ClientOptions,
  type Conversation,
  type ConversationEmail,
  type ConversationSummary,
  type ConversationUpdate,
  type EmailBlock,
  type Page,
  ConflictError,
  type ConversationPause,
  type ConversationResume,
} from "../../src/index.js";
import { calls, dropped, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const summary = (id: string) => ({ id, conversationId: "5215512345678", channelId: "wb-1", platform: "whatsapp", status: "active", kind: "chat" });
const grouped = (groups: Array<{ id: string; conversations: unknown[]; error?: string }>, nextPageToken?: string) =>
  json(200, { workspaces: groups.map((group) => ({ name: `WS ${group.id}`, ...group })), ...(nextPageToken ? { nextPageToken } : {}) });

describe("conversations.list and iterate", () => {
  it("joins the workspaces into one page and sends tags and dateFilter as the API reads them", async () => {
    const { fetch, sent } = fakeFetch(
      grouped(
        [
          { id: "ws1", conversations: [summary("a")] },
          { id: "ws2", conversations: [summary("b")] },
        ],
        "n2",
      ),
    );
    const page = await client(fetch).conversations.list({ tags: ["vip"], dateFilter: { type: "range", startDate: "2030-01-01" }, kind: "post" });
    expectTypeOf(page).toEqualTypeOf<Page<ConversationSummary>>();
    expect(page).toEqual({
      data: [
        { ...summary("a"), workspaceId: "ws1" },
        { ...summary("b"), workspaceId: "ws2" },
      ],
      nextPageToken: "n2",
    });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ tags: "vip", dateFilter: '{"type":"range","startDate":"2030-01-01"}', kind: "post" });
  });

  it("filters by platform: email lists the email threads, each with its email block", async () => {
    const email: ConversationEmail = { subject: "Tu cotización", mailbox: "sales@example.com", provider: "gmail", contactEmail: "ana@example.com" };
    const thread = { ...summary("t1"), conversationId: "thread_1", channelId: "em-sales@example.com", platform: "email", email };
    const { fetch, sent } = fakeFetch(grouped([{ id: "ws1", conversations: [thread] }]));
    const page = await client(fetch).conversations.list({ platform: "email" });
    expect(page.data[0]!.email).toEqual(email);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ platform: "email" });
    expectTypeOf<ConversationSummary["email"]>().toEqualTypeOf<ConversationEmail | null>();
  });

  it("iterate follows nextPageToken until there is none", async () => {
    const { fetch, sent } = fakeFetch(grouped([{ id: "ws1", conversations: [summary("a")] }], "n2"), grouped([{ id: "ws1", conversations: [summary("b")] }]));
    const ids: string[] = [];
    for await (const conversation of client(fetch).conversations.iterate({ channelId: "wb-1" })) ids.push(conversation.id);
    expect(ids).toEqual(["a", "b"]);
    expect(sent.map((r) => r.url.searchParams.get("pageToken"))).toEqual([null, "n2"]);
    expect(sent.every((r) => r.url.searchParams.get("channelId") === "wb-1")).toBe(true);
  });

  it("a workspace the API could not read is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(grouped([{ id: "ws1", conversations: [], error: "boom" }]));
    await expect(client(fetch).conversations.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE", details: { workspaceIds: ["ws1"] } });
  });
});

describe("conversations.get", () => {
  it("returns an email message's block, and content as its plain text", async () => {
    const block: EmailBlock = {
      subject: "Tu cotización",
      from: { address: "ana@example.com", name: "Ana López" },
      to: ["sales@example.com"],
      cc: [],
      messageId: "<a1@mail>",
      inReplyTo: null,
      threadId: "thread_1",
      text: "Hola",
      html: "<p>Hola</p>",
      attachments: [{ name: "a.pdf", type: "application/pdf", size: 1234, url: null }],
    };
    const conversation = { ...summary("t1"), platform: "email", messages: [{ id: "m1", role: "user", content: "Hola", email: block }] };
    const { fetch } = fakeFetch(grouped([{ id: "ws1", conversations: [conversation] }]));
    const read = await client(fetch).conversations.get("t1");
    expect(read.messages[0]!.email).toEqual(block);
    expectTypeOf(read.messages[0]!.email).toEqualTypeOf<EmailBlock | null>();
  });

  it("returns the conversation with its messages and workspaceId, narrowed by channelId", async () => {
    const conversation = { ...summary("a"), messages: [{ id: "m1", role: "user", content: "Hola" }] };
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), grouped([{ id: "ws1", conversations: [conversation] }]));
    const read = await client(fetch).conversations.get("5215512345678", { channelId: "wb-1" });
    expectTypeOf(read).toEqualTypeOf<Conversation>();
    expect(read).toEqual({ ...conversation, workspaceId: "ws1" });
    expect(calls(sent)).toEqual(["GET /v1/conversations/5215512345678", "GET /v1/conversations/5215512345678"]);
    expect(sent[1]!.url.searchParams.get("channelId")).toBe("wb-1");
  });

  it("the API's 200 with nothing is NotFoundError NOT_FOUND, with that 200 as its status", async () => {
    const { fetch, sent } = fakeFetch(grouped([{ id: "ws1", conversations: [] }]));
    const error = (await client(fetch)
      .conversations.get("nope")
      .catch((e: unknown) => e)) as NotFoundError;
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ status: 200, code: "NOT_FOUND", message: "getConversation: no conversation nope" });
    expect(error.request).toMatchObject({ operation: "getConversation", method: "GET", path: "/v1/conversations/nope", attempts: 1 });
    expect(sent).toHaveLength(1);
  });
});

describe("conversations.update", () => {
  it("sends owners and status with channelId, and is repeated as it is, without a key", async () => {
    const update: ConversationUpdate = { ids: ["conv_1", "conv_2"] } as ConversationUpdate;
    const { fetch, sent } = fakeFetch(dropped(), ok(update));
    const result = await client(fetch).conversations.update("5215512345678", { owners: ["ana@example.com"], status: "spam" }, { channelId: "wb-1" });
    expectTypeOf(result).toEqualTypeOf<ConversationUpdate>();
    expect(result).toEqual(update);
    expect(calls(sent)).toEqual(["PATCH /v1/conversations/5215512345678", "PATCH /v1/conversations/5215512345678"]);
    expect(sent.map((r) => [r.body, r.url.searchParams.get("channelId"), r.headers["idempotency-key"]])).toEqual([
      [{ owners: ["ana@example.com"], status: "spam" }, "wb-1", undefined],
      [{ owners: ["ana@example.com"], status: "spam" }, "wb-1", undefined],
    ]);
  });
});

describe("conversations.pause and resume", () => {
  const paused = { id: "conv_1", operation: "supervised", changed: true, interrupted: true };
  const resumed = { id: "conv_1", operation: "automatic", changed: true, replying: true };
  const stopping = () => json(409, { code: "AGENT_STOPPING", error: "Todavía se está deteniendo", details: { code: "AGENT_STOPPING", message: "Todavía se está deteniendo" } });

  it("pauses with no body and returns what changed", async () => {
    const { fetch, sent } = fakeFetch(ok(paused));
    const result = await client(fetch).conversations.pause("conv_1");
    expectTypeOf(result).toEqualTypeOf<ConversationPause>();
    expect(result).toEqual(paused);
    expect(sent[0]!.method).toBe("POST");
    expect(sent[0]!.url.pathname).toBe("/v1/conversations/conv_1/pause");
    expect(sent[0]!.body).toBeUndefined();
  });

  it("resumes with reply and returns whether the agent is answering", async () => {
    const { fetch, sent } = fakeFetch(ok(resumed));
    const result = await client(fetch).conversations.resume("conv_1", { reply: true });
    expectTypeOf(result).toEqualTypeOf<ConversationResume>();
    expect(result).toEqual(resumed);
    expect(sent[0]!.url.pathname).toBe("/v1/conversations/conv_1/resume");
    expect(sent[0]!.body).toEqual({ reply: true });
  });

  it("asks again while the paused answer is still stopping", async () => {
    const { fetch, sent } = fakeFetch(stopping(), stopping(), ok(resumed));
    expect(await client(fetch).conversations.resume("conv_1", { instruction: "Ofrece la cita." })).toEqual(resumed);
    expect(sent).toHaveLength(3);
    expect(sent.every((request) => JSON.stringify(request.body) === '{"instruction":"Ofrece la cita."}')).toBe(true);
  });

  it("gives up after two more tries and throws the conflict", async () => {
    const { fetch, sent } = fakeFetch(stopping(), stopping(), stopping());
    const error = await client(fetch)
      .conversations.resume("conv_1")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).code).toBe("AGENT_STOPPING");
    expect(sent).toHaveLength(3);
  });

  it("does not retry the other conflicts", async () => {
    const { fetch, sent } = fakeFetch(json(409, { code: "CASE_OPEN", error: "Tiene casos abiertos", details: { code: "CASE_OPEN", message: "Tiene casos abiertos" } }));
    const error = await client(fetch)
      .conversations.resume("conv_1", { reply: true })
      .catch((caught: unknown) => caught);
    expect((error as ConflictError).code).toBe("CASE_OPEN");
    expect(sent).toHaveLength(1);
  });
});
