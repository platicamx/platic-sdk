import { describe, expect, expectTypeOf, it } from "vitest";
import {
  ConflictError,
  InvalidConfigError,
  InvalidRequestError,
  NotFoundError,
  Platic,
  PlaticApiError,
  PlaticConnectionError,
  ServiceUnavailableError,
  type ClientOptions,
  type EmailMessageContent,
  type Page,
  type ScheduledMessage,
  type SendEmailParams,
  type SentEmail,
  type SentMessage,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const SENT: SentMessage = { messageId: "msg_1", kind: "service", status: "sent", timestamp: "2030-01-02T03:04:05.000Z" };
const scheduled = (messageId: string, status: ScheduledMessage["status"] = "scheduled") =>
  ({ messageId, kind: "service", status, executeAt: "2030-01-15T16:00:00.000Z", reschedulable: true }) as unknown as ScheduledMessage;

describe("messages.send and sendTemplate", () => {
  it("send posts the message as given and returns the API's answer, without a key", async () => {
    const { fetch, sent } = fakeFetch(json(200, SENT));
    const result = await client(fetch).messages.send({ channelId: "wb-1", conversationId: "5215512345678", content: "Hola", client: { name: "Ana" } });
    expectTypeOf(result).toEqualTypeOf<SentMessage>();
    expect(result).toEqual(SENT);
    expect(calls(sent)).toEqual(["POST /v1/messages"]);
    expect(sent[0]!.body).toEqual({ channelId: "wb-1", conversationId: "5215512345678", content: "Hola", client: { name: "Ana" } });
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("a delayed message answers 202 with when it goes out", async () => {
    const delayed: SentMessage = { ...SENT, status: "delayed", executeAt: "2030-01-02T03:05:05.000Z", delayMs: 60_000 };
    const { fetch, sent } = fakeFetch(json(202, delayed));
    await expect(client(fetch).messages.send({ channelId: "wb-1", conversationId: "5215512345678", content: "Hola", delay: 60_000 })).resolves.toEqual(delayed);
    expect(sent[0]!.body).toMatchObject({ delay: 60_000 });
  });

  it("is sent once: a 503 or a lost answer is not retried, because the message may have gone out", async () => {
    const busy = fakeFetch(failWith(503, "busy"), json(200, SENT));
    await expect(client(busy.fetch).messages.send({ channelId: "wb-1", conversationId: "1", content: "Hola" })).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(busy.sent).toHaveLength(1);
    const lost = fakeFetch(dropped(), json(200, SENT));
    await expect(client(lost.fetch).messages.sendTemplate({ channelId: "wb-1", conversationId: "1", template: { name: "aviso" } })).rejects.toBeInstanceOf(PlaticConnectionError);
    expect(lost.sent).toHaveLength(1);
  });

  it("outside the service window it is InvalidConfigError SERVICE_WINDOW_CLOSED (422); to a blocked contact, ConflictError CONTACT_BLOCKED", async () => {
    const window = "The service window is closed for this conversation. Send a template message first.";
    const { fetch } = fakeFetch(fail(422, "SERVICE_WINDOW_CLOSED", window), fail(409, "CONTACT_BLOCKED", "Contact is blocked", { clientId: "c1", status: "blocked" }));
    const platic = client(fetch);
    const closed = await platic.messages.send({ channelId: "wb-1", conversationId: "1", content: "Hola" }).catch((e: unknown) => e);
    expect(closed).toBeInstanceOf(InvalidConfigError);
    expect(closed).toMatchObject({ status: 422, code: "SERVICE_WINDOW_CLOSED", message: window });
    const blocked = await platic.messages.send({ channelId: "wb-1", conversationId: "1", content: "Hola" }).catch((e: unknown) => e);
    expect(blocked).toBeInstanceOf(ConflictError);
    expect(blocked).toMatchObject({ code: "CONTACT_BLOCKED", details: { clientId: "c1", status: "blocked" } });
  });

  it("send keeps the specific codes of the API, each with the class of its status", async () => {
    const cases: Array<[number, string, unknown]> = [
      [404, "CONVERSATION_NOT_FOUND", NotFoundError],
      [404, "CHANNEL_NOT_FOUND", NotFoundError],
      [422, "CONVERSATION_PHONE_MISSING", InvalidConfigError],
      [422, "UNSUPPORTED_MESSAGE_TYPE", InvalidConfigError],
      [409, "MULTIPLE_CONVERSATIONS_MATCH", ConflictError],
      [409, "CHANNEL_MISMATCH", ConflictError],
      [409, "CONTACT_INVALID", ConflictError],
      [400, "INVALID_PHONE_NUMBER", InvalidRequestError],
      [400, "INVALID_SCHEDULE", InvalidRequestError],
    ];
    const { fetch } = fakeFetch(...cases.map(([status, code]) => fail(status, code, `message of ${code}`)));
    const platic = client(fetch);
    for (const [status, code, Kind] of cases) {
      const error = await platic.messages.send({ channelId: "wb-1", conversationId: "1", content: "Hola" }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Kind);
      expect(error).toMatchObject({ status, code, message: `message of ${code}` });
    }
  });

  it("a validation error carries its issues with a path as a list, the code of the issue kept", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_REQUEST", "The request has validation errors", { issues: [{ path: ["content", "text"], message: "Required", code: "invalid_type", expected: "string" }] }),
    );
    const error = (await client(fetch)
      .messages.send({ channelId: "wb-1", conversationId: "1", content: "" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error.message).toBe("The request has validation errors");
    expect(error.issues).toEqual([{ path: ["content", "text"], message: "Required", code: "invalid_type", expected: "string" }]);
  });

  it("sendTemplate posts to /v1/messages/template with the template and the responder", async () => {
    const { fetch, sent } = fakeFetch(json(200, { ...SENT, kind: "template" }));
    await client(fetch).messages.sendTemplate({
      channelId: "wb-1",
      conversationId: "5215512345678",
      template: { name: "aviso", params: ["1001"], buttons: [{ index: 0, sub_type: "url", parameters: [{ type: "text", text: "abc" }] }] },
      responderAgentId: "agent_2",
      scheduleTime: "2030-01-15T16:00:00Z",
    });
    expect(calls(sent)).toEqual(["POST /v1/messages/template"]);
    expect(sent[0]!.body).toEqual({
      channelId: "wb-1",
      conversationId: "5215512345678",
      template: { name: "aviso", params: ["1001"], buttons: [{ index: 0, sub_type: "url", parameters: [{ type: "text", text: "abc" }] }] },
      responderAgentId: "agent_2",
      scheduleTime: "2030-01-15T16:00:00Z",
    });
  });

  it("sendTemplate with conversation posts only the conversation and the template, and answers where it went", async () => {
    const answer = { ...SENT, kind: "template", status: "sent", conversationId: "conv-nueva", newConversation: true };
    const { fetch, sent } = fakeFetch(json(200, answer));
    const result = await client(fetch).messages.sendTemplate({ conversation: "conv-1", template: { name: "aviso", language: "es_MX", params: ["Ana"] } });
    expect(calls(sent)).toEqual(["POST /v1/messages/template"]);
    expect(sent[0]!.body).toEqual({ conversation: "conv-1", template: { name: "aviso", language: "es_MX", params: ["Ana"] } });
    expect(result.conversationId).toBe("conv-nueva");
    expect(result.newConversation).toBe(true);
  });

  it("a template that does not fit its configuration is InvalidRequestError with issues by path, not details.errors by field", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_REQUEST", "WhatsAppTemplate payload is incompatible with template configuration", {
        template: "aviso",
        issues: [{ path: ["template", "params"], message: "Expected 2 parameters", expected: 2, received: 1 }],
      }),
    );
    const error = (await client(fetch)
      .messages.sendTemplate({ channelId: "wb-1", conversationId: "1", template: { name: "aviso", params: ["1"] } })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.message).toBe("WhatsAppTemplate payload is incompatible with template configuration");
    expect(error.issues[0]).toMatchObject({ path: ["template", "params"], message: "Expected 2 parameters", expected: 2, received: 1 });
    expect(error.details).not.toHaveProperty("errors");
  });

  it("sendTemplate sends the language version; a version Meta would not deliver or a missing language keep their code", async () => {
    const { fetch, sent } = fakeFetch(
      json(200, { ...SENT, kind: "template" }),
      fail(400, "TEMPLATE_NOT_APPROVED", 'WhatsAppTemplate "aviso" (en_US) is not available for sending (status: PENDING)', {
        status: "PENDING",
        name: "aviso",
        language: "en_US",
      }),
      fail(404, "TEMPLATE_NOT_FOUND", 'WhatsAppTemplate "aviso" has no "fr" version.', { language: "fr", languages: ["en_US", "es_MX"] }),
    );
    const platic = client(fetch);
    const send = (language: string) => platic.messages.sendTemplate({ channelId: "wb-1", conversationId: "5215512345678", template: { name: "aviso", language } });
    await send("en_US");
    expect(sent[0]!.body).toEqual({ channelId: "wb-1", conversationId: "5215512345678", template: { name: "aviso", language: "en_US" } });
    const pending = await send("en_US").catch((e: unknown) => e);
    expect(pending).toBeInstanceOf(InvalidRequestError);
    expect(pending).toMatchObject({ code: "TEMPLATE_NOT_APPROVED", details: { status: "PENDING", name: "aviso", language: "en_US" } });
    const french = await send("fr").catch((e: unknown) => e);
    expect(french).toBeInstanceOf(NotFoundError);
    expect(french).toMatchObject({ code: "TEMPLATE_NOT_FOUND", details: { languages: ["en_US", "es_MX"] } });
  });
});

describe("messages.sendEmail", () => {
  const STARTED: SentEmail = { conversationId: "conv_1", messageId: "msg_1", clientId: "c1", threadStarted: true, scheduled: false };

  it("starts a thread: posts to /v1/messages/email as given, 201, and returns the answer", async () => {
    const { fetch, sent } = fakeFetch(ok(STARTED, 201));
    const params: SendEmailParams = {
      channelId: "em-sales@example.com",
      to: "ana@example.com",
      subject: "Tu cotización",
      text: "Hola Ana",
      attachments: [{ url: "https://example.com/cotizacion.pdf", filename: "cotizacion.pdf" }],
      agentId: "agent_1",
      client: { name: "Ana López" },
    };
    const result = await client(fetch).messages.sendEmail(params);
    expectTypeOf(result).toEqualTypeOf<SentEmail>();
    expect(result).toEqual(STARTED);
    expect(calls(sent)).toEqual(["POST /v1/messages/email"]);
    expect(sent[0]!.body).toEqual(params);
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("replies in a thread with conversationId", async () => {
    const replied: SentEmail = { ...STARTED, threadStarted: false };
    const { fetch, sent } = fakeFetch(ok(replied));
    await expect(client(fetch).messages.sendEmail({ channelId: "em-1", conversationId: "conv_1", html: "<p>¿Pudiste revisarla?</p>" })).resolves.toEqual(replied);
    expect(sent[0]!.body).toEqual({ channelId: "em-1", conversationId: "conv_1", html: "<p>¿Pudiste revisarla?</p>" });
  });

  it("a scheduled start answers 202 without a conversation yet", async () => {
    const later: SentEmail = {
      conversationId: null,
      messageId: "msg_2",
      clientId: null,
      threadStarted: true,
      scheduled: true,
      status: "scheduled",
      kind: "email",
      timestamp: "2030-01-01T00:00:00.000Z",
      scheduledTime: "2030-01-15T16:00:00.000Z",
    };
    const { fetch, sent } = fakeFetch(ok(later, 202));
    await expect(client(fetch).messages.sendEmail({ channelId: "em-1", to: "c1", subject: "Hola", text: "Hola", scheduleTime: "2030-01-15T16:00:00Z" })).resolves.toEqual(later);
    expect(sent[0]!.body).toMatchObject({ scheduleTime: "2030-01-15T16:00:00Z" });
  });

  it("is sent once: a 503 or a lost answer is not retried, because the email may have gone out", async () => {
    const busy = fakeFetch(failWith(503, "busy"), ok(STARTED, 201));
    await expect(client(busy.fetch).messages.sendEmail({ channelId: "em-1", conversationId: "conv_1", text: "Hola" })).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(busy.sent).toHaveLength(1);
    const lost = fakeFetch(dropped(), ok(STARTED, 201));
    await expect(client(lost.fetch).messages.sendEmail({ channelId: "em-1", to: "ana@example.com", subject: "Hola", text: "Hola" })).rejects.toBeInstanceOf(PlaticConnectionError);
    expect(lost.sent).toHaveLength(1);
  });

  it("keeps the API's codes: channel, conversation, agent and contact", async () => {
    const { fetch } = fakeFetch(
      fail(400, "EMAIL_CHANNEL_REQUIRED", "channelId must be an email channel"),
      fail(404, "EMAIL_CONVERSATION_NOT_FOUND", "Conversation not found on this channel"),
      fail(409, "EMAIL_CHANNEL_UNAVAILABLE", "The mailbox is paused"),
      fail(409, "AGENT_UNAVAILABLE", "The agent is not active"),
      fail(409, "CONTACT_UNAVAILABLE", "The contact is blocked"),
    );
    const platic = client(fetch);
    const send = () => platic.messages.sendEmail({ channelId: "wb-1", conversationId: "conv_1", text: "Hola" }).catch((e: unknown) => e);
    expect(await send()).toMatchObject({ constructor: InvalidRequestError, code: "EMAIL_CHANNEL_REQUIRED" });
    expect(await send()).toMatchObject({ constructor: NotFoundError, code: "EMAIL_CONVERSATION_NOT_FOUND" });
    for (const code of ["EMAIL_CHANNEL_UNAVAILABLE", "AGENT_UNAVAILABLE", "CONTACT_UNAVAILABLE"]) {
      expect(await send()).toMatchObject({ constructor: ConflictError, code });
    }
  });

  it("an answer without the envelope is UNEXPECTED_RESPONSE: the API no longer sends it", async () => {
    const { fetch } = fakeFetch(json(201, STARTED));
    const error = await client(fetch)
      .messages.sendEmail({ channelId: "em-1", to: "ana@example.com", subject: "Hola", text: "Hola" })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ constructor: PlaticApiError, code: "UNEXPECTED_RESPONSE" });
  });

  it("the codes of the send: schedule, payment, suppressed recipient, rejected by the provider, several contacts and several workspaces", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_SCHEDULE", "Invalid schedule", { issues: [{ path: ["scheduleTime"], message: "scheduleTime is in the past" }] }),
      fail(402, "PAYMENT_REQUIRED", "Workspace credit limit reached"),
      fail(409, "EMAIL_RECIPIENT_SUPPRESSED", "The recipient is suppressed"),
      fail(422, "EMAIL_REJECTED", "The provider refused it"),
      fail(409, "MULTIPLE_CONTACTS_MATCH", "Several contacts", { clientIds: ["c1", "c2"] }),
      fail(409, "AMBIGUOUS_CHANNEL", "The channel is in several workspaces", { channelId: "em-1", workspaces: ["ws1", "ws2"] }),
    );
    const platic = client(fetch);
    const send = () => platic.messages.sendEmail({ channelId: "em-1", to: "ana@example.com", subject: "Hola", text: "Hola" }).catch((e: unknown) => e);
    const invalid = (await send()) as InvalidRequestError;
    expect(invalid).toBeInstanceOf(InvalidRequestError);
    expect(invalid).toMatchObject({ code: "INVALID_SCHEDULE", message: "Invalid schedule" });
    expect(invalid.issues).toEqual([{ path: ["scheduleTime"], message: "scheduleTime is in the past" }]);
    expect(await send()).toMatchObject({ constructor: PlaticApiError, status: 402, code: "PAYMENT_REQUIRED" });
    expect(await send()).toMatchObject({ constructor: ConflictError, code: "EMAIL_RECIPIENT_SUPPRESSED" });
    expect(await send()).toMatchObject({ status: 422, code: "EMAIL_REJECTED" });
    expect(((await send()) as ConflictError).clientIds).toEqual(["c1", "c2"]);
    expect(await send()).toMatchObject({ constructor: ConflictError, code: "AMBIGUOUS_CHANNEL", details: { channelId: "em-1", workspaces: ["ws1", "ws2"] } });
  });

  it("types the two modes: a start needs to and subject, a reply does not take them, and a body needs text or html", () => {
    expectTypeOf({ channelId: "em-1", to: "ana@example.com", subject: "Hola", text: "Hola" }).toMatchTypeOf<SendEmailParams>();
    expectTypeOf({ channelId: "em-1", conversationId: "conv_1", html: "<p>Hola</p>" }).toMatchTypeOf<SendEmailParams>();
    expectTypeOf({ channelId: "em-1", to: "ana@example.com", text: "Hola" }).not.toMatchTypeOf<SendEmailParams>();
    expectTypeOf({ channelId: "em-1", conversationId: "conv_1", subject: "Otro", text: "Hola" }).not.toMatchTypeOf<SendEmailParams>();
    expectTypeOf({ channelId: "em-1", conversationId: "conv_1" }).not.toMatchTypeOf<SendEmailParams>();
    expectTypeOf({ channelId: "em-1", to: "ana@example.com", subject: "Hola", text: "Hola", agentId: null }).toMatchTypeOf<SendEmailParams>();
    expectTypeOf({ channelId: "em-1", conversationId: "conv_1", text: "Hola", agentId: null }).not.toMatchTypeOf<SendEmailParams>();
  });

  it("starts a thread from a mailbox on the own domain as given: the em-<address> id stays in the body, agentId null is supervised", async () => {
    const { fetch, sent } = fakeFetch(ok(STARTED));
    const params: SendEmailParams = { channelId: "em-sales+mx@example.com", to: "Ana@Example.com", subject: "Hola", html: "<p>Hola</p>", agentId: null };
    await client(fetch).messages.sendEmail(params);
    expect(calls(sent)).toEqual(["POST /v1/messages/email"]);
    expect(sent[0]!.body).toEqual(params);
  });

  it("messages.send still replies on an email channel with a typed EmailMessageContent", async () => {
    const { fetch, sent } = fakeFetch(json(200, SENT));
    const content: EmailMessageContent = { email: { content: { text: "Gracias" }, attachments: [{ url: "https://example.com/a.pdf" }] } };
    await client(fetch).messages.send({ channelId: "em-sales@example.com", conversationId: "ana@example.com", type: "email", content });
    expect(sent[0]!.body).toEqual({ channelId: "em-sales@example.com", conversationId: "ana@example.com", type: "email", content });
  });
});

describe("messages.scheduled", () => {
  it("list joins the statuses with commas and pages by nextPageToken", async () => {
    const { fetch, sent } = fakeFetch(json(200, { messages: [scheduled("m1")], count: 1, nextPageToken: "s2" }), json(200, { messages: [scheduled("m2")], count: 1 }));
    const platic = client(fetch);
    const page = await platic.messages.scheduled.list({ status: ["scheduled", "delayed"], kind: "service" });
    expectTypeOf(page).toEqualTypeOf<Page<ScheduledMessage>>();
    expect(page).toEqual({ data: [scheduled("m1")], nextPageToken: "s2" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ status: "scheduled,delayed", kind: "service" });
    const ids: string[] = [];
    for await (const message of platic.messages.scheduled.iterate({ campaignId: "cmp_1" })) ids.push(message.messageId);
    expect(ids).toEqual(["m2"]);
  });

  it("iterate reads every page", async () => {
    const { fetch, sent } = fakeFetch(
      json(200, { messages: [scheduled("m1")], count: 1, nextPageToken: "s2" }),
      json(200, { messages: [scheduled("m2")], count: 1, nextPageToken: null }),
    );
    const ids: string[] = [];
    for await (const message of client(fetch).messages.scheduled.iterate()) ids.push(message.messageId);
    expect(ids).toEqual(["m1", "m2"]);
    expect(sent.map((r) => r.url.searchParams.get("pageToken"))).toEqual([null, "s2"]);
  });

  it("get, reschedule and cancel act on one message by id, encoded; reschedule and cancel are repeated as they are", async () => {
    const { fetch, sent } = fakeFetch(ok(scheduled("m 1")), dropped(), ok(scheduled("m 1")), failWith(503, "busy"), ok(scheduled("m 1", "cancelled")));
    const platic = client(fetch);
    const read = await platic.messages.scheduled.get("m 1");
    expectTypeOf(read).toEqualTypeOf<ScheduledMessage>();
    expect(read).toEqual(scheduled("m 1"));
    await platic.messages.scheduled.reschedule("m 1", { scheduleTime: "2030-01-16T16:00:00Z" });
    const cancelled = await platic.messages.scheduled.cancel("m 1");
    expect(cancelled.status).toBe("cancelled");
    expect(calls(sent)).toEqual([
      "GET /v1/messages/scheduled/m%201",
      "PATCH /v1/messages/scheduled/m%201",
      "PATCH /v1/messages/scheduled/m%201",
      "DELETE /v1/messages/scheduled/m%201",
      "DELETE /v1/messages/scheduled/m%201",
    ]);
    expect(sent[2]!.body).toEqual({ scheduleTime: "2030-01-16T16:00:00Z" });
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("reschedule and cancel return the message of data, as the list's items; the bare message is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(
      ok({ ...scheduled("m1", "scheduled"), executeAt: "2030-01-16T16:00:00.000Z" }),
      ok({ ...scheduled("m1", "cancelled"), reschedulable: false }),
      json(200, scheduled("m1")),
    );
    const platic = client(fetch);
    await expect(platic.messages.scheduled.reschedule("m1", { delay: 5000 })).resolves.toMatchObject({
      messageId: "m1",
      status: "scheduled",
      executeAt: "2030-01-16T16:00:00.000Z",
    });
    await expect(platic.messages.scheduled.cancel("m1")).resolves.toMatchObject({ status: "cancelled", reschedulable: false });
    await expect(platic.messages.scheduled.get("m1")).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });

  it("the codes of get, reschedule and cancel, with their classes and details", async () => {
    const { fetch } = fakeFetch(
      fail(404, "SCHEDULED_MESSAGE_NOT_FOUND", "Scheduled message not found"),
      fail(400, "INVALID_SCHEDULE", "scheduleTime must be within 30 days", { issues: [{ path: ["scheduleTime"], message: "too far" }] }),
      fail(409, "SCHEDULE_NOT_RESCHEDULABLE", "It can no longer move", { status: "sent" }),
      fail(409, "LEGACY_SCHEDULE_NOT_RESCHEDULABLE", "Created by the old scheduler"),
      fail(409, "SCHEDULE_VERSION_CONFLICT", "It changed while rescheduling"),
      fail(409, "SCHEDULE_NOT_CANCELLABLE", "It is already being sent", { status: "processing" }),
      fail(409, "LEGACY_TASK_ALREADY_DISPATCHED", "The task already left the queue"),
      fail(502, "LEGACY_TASK_DELETE_FAILED", "Could not delete the task"),
      fail(400, "INVALID_REQUEST", "The request has validation errors", { issues: [{ path: ["messageId"], message: "messageId must not contain /" }] }),
    );
    const platic = client(fetch, { maxRetries: 0 });
    const scheduledOps = platic.messages.scheduled;
    const caught = (run: Promise<unknown>) => run.catch((e: unknown) => e);
    expect(await caught(scheduledOps.get("x"))).toMatchObject({ constructor: NotFoundError, status: 404, code: "SCHEDULED_MESSAGE_NOT_FOUND" });
    const schedule = (await caught(scheduledOps.reschedule("x", { scheduleTime: "2031-01-01T00:00:00Z" }))) as InvalidRequestError;
    expect(schedule).toMatchObject({ constructor: InvalidRequestError, code: "INVALID_SCHEDULE" });
    expect(schedule.issues).toEqual([{ path: ["scheduleTime"], message: "too far" }]);
    const sent = (await caught(scheduledOps.reschedule("x", { delay: 5000 }))) as ConflictError;
    expect(sent).toMatchObject({ constructor: ConflictError, code: "SCHEDULE_NOT_RESCHEDULABLE", details: { status: "sent" } });
    expect(sent.scheduledStatus).toBe("sent");
    expect(await caught(scheduledOps.reschedule("x", { delay: 5000 }))).toMatchObject({ constructor: ConflictError, code: "LEGACY_SCHEDULE_NOT_RESCHEDULABLE" });
    expect(await caught(scheduledOps.reschedule("x", { delay: 5000 }))).toMatchObject({ constructor: ConflictError, code: "SCHEDULE_VERSION_CONFLICT" });
    const processing = (await caught(scheduledOps.cancel("x"))) as ConflictError;
    expect(processing).toMatchObject({ code: "SCHEDULE_NOT_CANCELLABLE" });
    expect(processing.scheduledStatus).toBe("processing");
    expect(await caught(scheduledOps.cancel("x"))).toMatchObject({ constructor: ConflictError, code: "LEGACY_TASK_ALREADY_DISPATCHED" });
    expect(await caught(scheduledOps.cancel("x"))).toMatchObject({ constructor: ServiceUnavailableError, status: 502, code: "LEGACY_TASK_DELETE_FAILED" });
    expect(await caught(scheduledOps.get("a/b"))).toMatchObject({ constructor: InvalidRequestError, code: "INVALID_REQUEST", message: "The request has validation errors" });
  });

  it("a credential of several workspaces needs the workspace option to read a message", async () => {
    const { fetch, sent } = fakeFetch(fail(400, "INVALID_REQUEST", "Must specify a valid workspace", { available: ["ws1", "ws2"] }), ok(scheduled("m1")));
    await expect(client(fetch).messages.scheduled.get("m1")).rejects.toMatchObject({ code: "INVALID_REQUEST", details: { available: ["ws1", "ws2"] } });
    await client(fetch, { workspace: "ws2" }).messages.scheduled.get("m1");
    expect(sent.map((r) => r.url.searchParams.get("workspace"))).toEqual([null, "ws2"]);
  });

  it("a message that can no longer move is ConflictError SCHEDULE_NOT_RESCHEDULABLE", async () => {
    const { fetch } = fakeFetch(fail(409, "SCHEDULE_NOT_RESCHEDULABLE", "The message is already being sent"));
    const error = await client(fetch)
      .messages.scheduled.reschedule("m1", { delay: 1000 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error).toMatchObject({ code: "SCHEDULE_NOT_RESCHEDULABLE" });
  });

  it("reschedule takes exactly one of scheduleTime and delay", () => {
    expectTypeOf<{ scheduleTime: string; delay: number }>().not.toMatchTypeOf<Parameters<Platic["messages"]["scheduled"]["reschedule"]>[1]>();
  });
});
