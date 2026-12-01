import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  ConflictError,
  GoneError,
  InvalidRequestError,
  NotFoundError,
  Platic,
  PlaticApiError,
  PlaticConnectionError,
  PlaticError,
  PlaticTimeoutError,
  PlaticUsageError,
  ServiceUnavailableError,
  type Chat,
  type ChatList,
  type ChatSummary,
  type ChatTurn,
  type ClientOptions,
  type CompletedChatTurn,
  type ScheduledChatTurn,
} from "../../src/index.js";
import { calls, dropped, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const COMPLETED: CompletedChatTurn = {
  status: "completed",
  id: "doc_1",
  conversationId: "chat_1",
  clientId: "client_1",
  agentId: "agent_1",
  requestMessageId: "apiChatMessage_1",
  messages: [{ id: "m1", role: "assistant", content: "Tenemos tres planes.", contentType: "text" }],
  reactivated: false,
  agentChanged: false,
  timestamp: "2026-11-12T18:30:00.000Z",
};
const SCHEDULED: ScheduledChatTurn = {
  status: "scheduled",
  id: "doc_1",
  conversationId: "chat_1",
  clientId: "client_1",
  agentId: "agent_1",
  requestMessageId: "apiChatMessage_1",
  messages: [],
  schedule: { taskId: "projects/p/locations/l/queues/mensajes/tasks/t1", scheduleAt: "2026-11-12T18:30:05.000Z", delayMs: 5000 },
  timestamp: "2026-11-12T18:30:00.000Z",
};
const summary = (id: string) => ({ id, conversationId: `chat_${id}`, status: "active" }) as ChatSummary;
const chatPage = (data: ChatSummary[], nextPageToken: string | null): ChatList => ({ data, nextPageToken });
const answer = (body: ChatList) => json(200, { status: "success", ...body });

afterEach(() => {
  vi.useRealTimers();
});

describe("chat.send", () => {
  it("starts a chat and returns the agent's replies from `data`", async () => {
    const { fetch, sent } = fakeFetch(ok(COMPLETED));
    const turn = await client(fetch).chat.send({ agentId: "agent_1", message: "¿Qué planes tienen?" });
    expect(turn).toEqual(COMPLETED);
    expectTypeOf(turn).toEqualTypeOf<CompletedChatTurn>();
    expect(calls(sent)).toEqual(["POST /v1/chat"]);
    expect(sent[0]!.body).toEqual({ agentId: "agent_1", message: "¿Qué planes tienen?" });
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("continues a chat with everything the API takes, and leaves out what is not given", async () => {
    const { fetch, sent } = fakeFetch(ok({ ...COMPLETED, agentChanged: true }));
    await client(fetch).chat.send({
      conversationId: "chat_1",
      agentId: "agent_2",
      message: "Compara las dos mejores opciones.",
      attachments: [
        { url: "https://cdn.example.com/poliza.pdf", mimeType: "application/pdf", filename: "poliza.pdf" },
        { url: "https://cdn.example.com/frente.jpg", mimeType: "image/jpeg" },
      ],
      additionalInstructions: "Responde con una tabla breve.",
      client: { id: "client_1", email: "ana@example.com", customFields: { plan: "pro" } },
      delay: undefined,
    });
    expect(sent[0]!.body).toEqual({
      conversationId: "chat_1",
      agentId: "agent_2",
      message: "Compara las dos mejores opciones.",
      attachments: [
        { url: "https://cdn.example.com/poliza.pdf", mimeType: "application/pdf", filename: "poliza.pdf" },
        { url: "https://cdn.example.com/frente.jpg", mimeType: "image/jpeg" },
      ],
      additionalInstructions: "Responde con una tabla breve.",
      client: { id: "client_1", email: "ana@example.com", customFields: { plan: "pro" } },
    });
  });

  it("a scheduled turn answers 202 without replies, its own status in data.status; scheduleAt may be a Date", async () => {
    const { fetch, sent } = fakeFetch(json(202, { status: "success", message: "Chat turn scheduled", data: SCHEDULED }), ok(SCHEDULED, 202));
    const platic = client(fetch);
    const later = await platic.chat.send({ agentId: "agent_1", message: "Recuérdame el plan.", delay: 5000 });
    expect(later).toEqual(SCHEDULED);
    expectTypeOf(later).toEqualTypeOf<ScheduledChatTurn>();
    const at = await platic.chat.send({ agentId: "agent_1", message: "Resumen.", scheduleAt: new Date("2030-01-02T03:04:05.000Z") });
    expectTypeOf(at).toEqualTypeOf<ScheduledChatTurn>();
    expect(sent.map((r) => r.body)).toEqual([
      { agentId: "agent_1", message: "Recuérdame el plan.", delay: 5000 },
      { agentId: "agent_1", message: "Resumen.", scheduleAt: "2030-01-02T03:04:05.000Z" },
    ]);
  });

  it("status tells a completed turn from a scheduled one when the call decides at run time", async () => {
    const { fetch } = fakeFetch(ok(SCHEDULED, 202));
    const delay: number | undefined = 5000 as number | undefined;
    const turn = await client(fetch).chat.send({ agentId: "agent_1", message: "Hola", delay });
    expectTypeOf(turn).toEqualTypeOf<ChatTurn>();
    if (turn.status === "scheduled") expect(turn.schedule.delayMs).toBe(5000);
    else expect.unreachable("the answer was scheduled");
  });

  it("refuses an invalid Date or no params before sending anything", async () => {
    const { fetch, sent } = fakeFetch(ok(SCHEDULED, 202));
    const platic = client(fetch);
    await expect(platic.chat.send({ agentId: "agent_1", message: "Hola", scheduleAt: new Date("nope") })).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(platic.chat.send(undefined as never)).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(0);
  });

  it("is sent once: not after a lost answer, nor after a 502, 503 or 504", async () => {
    const lost = fakeFetch(dropped(), ok(COMPLETED));
    const error = (await client(lost.fetch)
      .chat.send({ agentId: "agent_1", message: "Hola" })
      .catch((e: unknown) => e)) as PlaticConnectionError;
    expect(error).toBeInstanceOf(PlaticConnectionError);
    expect(error.request.attempts).toBe(1);
    expect(lost.sent).toHaveLength(1);

    for (const status of [502, 503, 504]) {
      const { fetch, sent } = fakeFetch(failWith(status, { message: "Chat service timed out", conversationId: "chat_1" }), ok(COMPLETED));
      const failed = (await client(fetch)
        .chat.send({ conversationId: "chat_1", message: "Hola" })
        .catch((e: unknown) => e)) as ServiceUnavailableError;
      expect(failed).toBeInstanceOf(ServiceUnavailableError);
      expect(failed).toMatchObject({ status, code: "TEMPORARILY_UNAVAILABLE", message: "Chat service timed out", request: { attempts: 1 } });
      // The chat of the turn, to read before sending it again.
      expect(failed.details.conversationId).toBe("chat_1");
      expect(sent).toHaveLength(1);
    }
  });

  it("each attempt waits 550 s for the agent unless the call says otherwise", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    const platic = client(fetch, { timeoutMs: 15 });
    let outcome: unknown = "pending";
    const turn = platic.chat.send({ agentId: "agent_1", message: "Hola" }).then(
      () => (outcome = "answered"),
      (error: unknown) => (outcome = error),
    );
    await vi.advanceTimersByTimeAsync(549_999);
    expect(outcome).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    await turn;
    expect(outcome).toBeInstanceOf(PlaticTimeoutError);
    expect((outcome as PlaticTimeoutError).message).toContain("550000 ms (1 attempt)");

    const quick = platic.chat.send({ agentId: "agent_1", message: "Hola" }, { timeoutMs: 1_000 }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await quick).toBeInstanceOf(PlaticTimeoutError);
  });

  it("keeps the meaning of each refusal: validation, payment, not found, busy, gone", async () => {
    const issues = [{ code: "custom", path: ["message"], message: "message or at least one attachment is required" }];
    const { fetch } = fakeFetch(
      failWith(400, issues),
      failWith(402, "Workspace credit limit reached"),
      failWith(404, "Active chat agent not found"),
      failWith(409, "Chat conversation is busy"),
      failWith(410, "Chat conversation has expired"),
    );
    const platic = client(fetch);
    const send = () => platic.chat.send({ agentId: "agent_1" }).catch((e: unknown) => e);

    const invalid = (await send()) as InvalidRequestError;
    expect(invalid).toBeInstanceOf(InvalidRequestError);
    expect(invalid.issues).toEqual([{ path: ["message"], message: "message or at least one attachment is required" }]);
    const payment = (await send()) as PlaticApiError;
    expect(payment.constructor).toBe(PlaticApiError);
    expect(payment).toMatchObject({ status: 402, code: "PAYMENT_REQUIRED", message: "Workspace credit limit reached" });
    expect(await send()).toBeInstanceOf(NotFoundError);
    const busy = (await send()) as ConflictError;
    expect(busy).toBeInstanceOf(ConflictError);
    expect(busy).toMatchObject({ code: "CONFLICT", message: "Chat conversation is busy" });
    expect(await send()).toBeInstanceOf(GoneError);
  });
});

describe("chat.list, chat.iterate and chat.get", () => {
  it("list sends its filters and token and returns `data` with nextPageToken", async () => {
    const expected = chatPage([summary("a")], "token_2");
    const { fetch, sent } = fakeFetch(answer(expected));
    const chats = await client(fetch).chat.list({ clientId: "client 1", agentId: "agent_1", limit: 20, pageToken: "token_1" });
    expect(chats).toEqual(expected);
    expect(chats.nextPageToken).toBe("token_2");
    expectTypeOf(chats).toEqualTypeOf<ChatList>();
    expect(calls(sent)).toEqual(["GET /v1/chat"]);
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ clientId: "client 1", agentId: "agent_1", limit: "20", pageToken: "token_1" });
    const bare = fakeFetch(answer(chatPage([], null)));
    await client(bare.fetch).chat.list();
    expect(bare.sent[0]!.url.search).toBe("");
  });

  it("iterate follows nextPageToken with the same filters until it is null, empty pages included", async () => {
    const { fetch, sent } = fakeFetch(
      answer(chatPage([summary("a"), summary("b")], "token_2")),
      // With `agentId` a page can come back empty and still have more after it.
      answer(chatPage([], "token_3")),
      answer(chatPage([summary("c")], null)),
    );
    const ids: string[] = [];
    for await (const chat of client(fetch).chat.iterate({ agentId: "agent_1", limit: 2 })) ids.push(chat.id);
    expect(ids).toEqual(["a", "b", "c"]);
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([
      { agentId: "agent_1", limit: "2" },
      { agentId: "agent_1", limit: "2", pageToken: "token_2" },
      { agentId: "agent_1", limit: "2", pageToken: "token_3" },
    ]);
  });

  it("iterate takes the API's page size by default and stops when a token comes back twice", async () => {
    const { fetch, sent } = fakeFetch(answer(chatPage([summary("a")], "token_2")), answer(chatPage([summary("b")], "token_2")));
    const ids: string[] = [];
    const walk = async () => {
      for await (const chat of client(fetch).chat.iterate()) ids.push(chat.id);
    };
    await expect(walk()).rejects.toBeInstanceOf(PlaticError);
    expect(ids).toEqual(["a", "b"]);
    expect(sent.map((r) => r.url.searchParams.get("limit"))).toEqual([null, null]);
  });

  it("get reads a chat with its history and is repeated as a read", async () => {
    const chat = { ...summary("doc_1"), messages: [] } as Chat;
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), ok(chat));
    const read = await client(fetch).chat.get("chat_1/x");
    expect(read).toEqual(chat);
    expectTypeOf(read).toEqualTypeOf<Chat>();
    expect(calls(sent)).toEqual(["GET /v1/chat/chat_1%2Fx", "GET /v1/chat/chat_1%2Fx"]);
  });
});
