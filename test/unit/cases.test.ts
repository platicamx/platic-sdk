import { createHmac } from "node:crypto";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  AuthenticationError,
  ConflictError,
  InternalServerError,
  InvalidConfigError,
  InvalidRequestError,
  NotFoundError,
  parseWebhookEvent,
  PermissionDeniedError,
  Platic,
  type PlaticApiError,
  PlaticConnectionError,
  PlaticUsageError,
  ServiceUnavailableError,
  type CaseConversationOutcome,
  type CaseManualNotAllowed,
  type ClientOptions,
  type ConversationCases,
  type ConversationOperation,
  type EscalationFieldSync,
  type OpenCaseResult,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, noContent, ok, page } from "./fake-fetch.js";

const fast: Partial<ClientOptions> = { retryDelayMs: 1, maxRetryDelayMs: 50 };
const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, ...fast, ...options });

const NOW = "2026-11-12T10:00:00.000Z";
const ESCALATION = { id: "esc_fac", name: "Facturación", prefix: "FAC", status: "active" };
const CASE = { id: "case_1", folio: "FAC-0143", escalationId: "esc_fac", status: "open", acceptedBy: null };
const OUTCOME = {
  conversationId: "conv1",
  threadId: null,
  openCount: 1,
  operationBefore: "supervised",
  operation: "supervised",
  operationChanged: false,
  ownersAdded: [],
  ownersAddedEmails: [],
  post: null,
};
const CHANGE = { changed: true, items: [{ escalationId: "esc_fac", enabled: true }], version: { versionId: "v5" }, publication: { agentId: "a1" } };
const SUMMARY: ConversationCases = {
  open: true,
  openCount: 1,
  openIds: ["case_1"],
  topPriority: "high",
  oldestOpenAt: NOW,
  releasedAt: null,
  untakenCount: 1,
  attention: true,
};

describe("expected outcomes are values, not errors", () => {
  it("create answers each result of the contract as data, with 200 or 201", async () => {
    const results = [
      { result: "opened", replayed: true, case: CASE, conversation: OUTCOME },
      { result: "duplicate_open", caseId: "case_0", folio: "FAC-0142", conversationId: "conv1" },
      { result: "missing_fields", missingFields: [{ key: "invoice", label: "Factura" }] },
      { result: "escalation_not_linked", escalationId: "esc_fac", reason: "archived" },
    ];
    for (const result of results) {
      const { fetch } = fakeFetch(ok(result, result.result === "opened" ? 201 : 200));
      await expect(client(fetch).cases.create({ escalationId: "esc_fac", conversationId: "conv1" })).resolves.toEqual(result);
    }
    const narrow = (result: OpenCaseResult) => (result.result === "missing_fields" ? result.missingFields.map((field) => field.key) : []);
    expect(narrow(results[2] as OpenCaseResult)).toEqual(["invoice"]);
  });

  it("manual_not_allowed and the caseId and conversationId of duplicate_open come back as values", async () => {
    const { fetch } = fakeFetch(
      ok({ result: "manual_not_allowed", escalationId: "esc_fac" }),
      ok({ result: "duplicate_open", caseId: "case_0", folio: "FAC-0142", conversationId: "conv_other" }),
    );
    const platic = client(fetch);
    const manual = await platic.cases.create({ escalationId: "esc_fac", conversationId: "conv1" });
    expect(manual).toEqual({ result: "manual_not_allowed", escalationId: "esc_fac" });
    expectTypeOf<Extract<typeof manual, { result: "manual_not_allowed" }>>().toEqualTypeOf<CaseManualNotAllowed>();
    const duplicate = await platic.cases.create({ escalationId: "esc_fac", conversationId: "conv1" });
    if (duplicate.result !== "duplicate_open") throw new Error(duplicate.result);
    expect([duplicate.caseId, duplicate.conversationId]).toEqual(["case_0", "conv_other"]);
  });

  it("an escalation sends fields linked to the contact, its wait message, allowManual and the untaken discard as given", async () => {
    const { fetch, sent } = fakeFetch(ok(ESCALATION, 201), ok(ESCALATION));
    const platic = client(fetch);
    const body = {
      name: "Facturación",
      description: "Cobros",
      prefix: "FAC",
      fields: [{ key: "email", label: "Email", kind: "email" as const, customFieldId: "cf_email", sync: "overwrite" as const }],
      agent: { keepReplying: false, waitMessage: "Una persona te escribe en breve." },
      lifecycle: { untakenDiscardHours: 24 as const },
      allowManual: false,
    };
    await platic.escalations.create(body);
    await platic.escalations.update("esc_fac", { allowManual: true, agent: { keepReplying: true, waitMessage: null }, lifecycle: { untakenDiscardHours: null } });
    expect(sent.map((r) => r.body)).toEqual([body, { allowManual: true, agent: { keepReplying: true, waitMessage: null }, lifecycle: { untakenDiscardHours: null } }]);
    expect(calls(sent)).toEqual(["POST /v1/escalations", "PATCH /v1/escalations/esc_fac"]);
    expectTypeOf<EscalationFieldSync>().toEqualTypeOf<"fill_empty" | "overwrite">();
  });

  it("taking a case answers the conversation turned supervised", async () => {
    const outcome = { ...OUTCOME, operationBefore: "assistance", operation: "supervised", operationChanged: true };
    const { fetch } = fakeFetch(ok({ result: "accepted", case: CASE, notifyCustomer: false, conversation: outcome }));
    await expect(client(fetch).cases.accept("case_1", { userId: "u1" })).resolves.toMatchObject({ conversation: { operation: "supervised", operationChanged: true } });
  });

  it("already_accepted, already_closed and unchanged come back with the case", async () => {
    const { fetch } = fakeFetch(
      ok({ result: "already_accepted", case: CASE, notifyCustomer: false, conversation: OUTCOME }),
      ok({ result: "already_closed", case: CASE, conversation: OUTCOME }),
      ok({ result: "unchanged", case: CASE }),
    );
    const platic = client(fetch);
    await expect(platic.cases.accept("case_1", { userId: "u1", notifyCustomer: true })).resolves.toMatchObject({ result: "already_accepted", notifyCustomer: false });
    await expect(platic.cases.close("case_1", { reason: "resolved" })).resolves.toMatchObject({ result: "already_closed" });
    await expect(platic.cases.update("case_1", { priority: "high" })).resolves.toMatchObject({ result: "unchanged" });
  });

  it("accept without a body sends {}: the API decides who takes it from the credential", async () => {
    const { fetch, sent } = fakeFetch(ok({ result: "accepted", case: CASE, notifyCustomer: false, conversation: OUTCOME }));
    await client(fetch).cases.accept("case_1");
    expect(sent[0]!.body).toEqual({});
  });

  it("opening on a comment thread says what it did to the thread and to its post", async () => {
    const outcome = {
      ...OUTCOME,
      conversationId: "post1",
      threadId: "thread1",
      operationBefore: "automatic",
      operation: "assistance",
      operationChanged: true,
      ownersAdded: ["u1"],
      ownersAddedEmails: ["ana@example.com"],
      post: {
        operationBefore: "automatic",
        operation: "assistance",
        operationChanged: true,
        ownersAdded: ["u1"],
        ownersAddedEmails: ["ana@example.com"],
        assistanceThreadsCount: 2,
      },
    };
    const { fetch } = fakeFetch(ok({ result: "opened", replayed: false, case: CASE, conversation: outcome }, 201));
    const opened = await client(fetch).cases.create({ escalationId: "esc_fac", conversationId: "post1", threadId: "thread1" });
    if (opened.result !== "opened") throw new Error(opened.result);
    expect(opened.conversation.post?.assistanceThreadsCount).toBe(2);
    expectTypeOf(opened.conversation).toEqualTypeOf<CaseConversationOutcome>();
    expectTypeOf(opened.conversation.operation).toEqualTypeOf<ConversationOperation | null>();
  });
});

describe("escalations and cases errors: the /v1 body, the stable code in details.code", () => {
  const errors: Array<[number, string, Record<string, unknown>, typeof PlaticApiError]> = [
    [400, "INVALID_REQUEST", { issues: [{ path: ["note"], message: "Required" }] }, InvalidRequestError],
    [400, "CUSTOM_FIELD_NOT_FOUND", { issues: [{ path: ["fields", 0, "customFieldId"], message: "cf_none does not exist" }] }, InvalidRequestError],
    [400, "CUSTOM_FIELD_INCOMPATIBLE", { issues: [{ path: ["fields", 0, "customFieldId"], message: "number does not fit text" }] }, InvalidRequestError],
    [401, "UNAUTHENTICATED", {}, AuthenticationError],
    [403, "FORBIDDEN", {}, PermissionDeniedError],
    [404, "CASE_NOT_FOUND", {}, NotFoundError],
    [404, "ESCALATION_NOT_FOUND", {}, NotFoundError],
    [404, "CONVERSATION_NOT_FOUND", {}, NotFoundError],
    [409, "CASE_CLOSED", { caseId: "case_1" }, ConflictError],
    [409, "ESCALATION_ARCHIVED", {}, ConflictError],
    [409, "CONFLICT", {}, ConflictError],
    [422, "INVALID_ESCALATION", { escalations: [{ escalationId: "esc_fac", reason: "archived" }] }, InvalidConfigError],
    [500, "INTERNAL_ERROR", {}, InternalServerError],
    [503, "SUPPORT_SERVICE_UNAVAILABLE", {}, ServiceUnavailableError],
  ];
  for (const [status, code, extra, Kind] of errors) {
    it(`${status} ${code}`, async () => {
      const { fetch, sent } = fakeFetch(fail(status, code, `m ${code}`, extra));
      const error = (await client(fetch, { maxRetries: 0 })
        .cases.get("case_1")
        .catch((e: unknown) => e)) as PlaticApiError;
      expect(error).toBeInstanceOf(Kind);
      expect(error).toMatchObject({ status, code, message: `m ${code}`, request: { operation: "getCase", attempts: 1 } });
      expect(sent).toHaveLength(1);
    });
  }

  it("addNote sends the conversation the note came through only when it is given", async () => {
    const answer = { case: { ...CASE, relatedConversationIds: ["conv_ig"] }, event: { id: "000002-1", kind: "note" } };
    const { fetch, sent } = fakeFetch(ok(answer), ok(answer));
    const platic = client(fetch);
    await platic.cases.addNote("case_1", { text: "Called the customer" });
    const noted = await platic.cases.addNote("case_1", { text: "Wrote on Instagram", viaConversationId: "conv_ig" });
    expect(sent.map((r) => r.body)).toEqual([{ text: "Called the customer" }, { text: "Wrote on Instagram", viaConversationId: "conv_ig" }]);
    expect(calls(sent)).toEqual(["POST /v1/cases/case_1/notes", "POST /v1/cases/case_1/notes"]);
    expect(noted.case.relatedConversationIds).toEqual(["conv_ig"]);
  });

  it("a viaConversationId that is not a direct-message conversation of the contact is INVALID_REQUEST on that path, sent once", async () => {
    const issue = { path: ["viaConversationId"], code: "custom", message: "viaConversationId is not a direct-message conversation of the case's contact" };
    const { fetch, sent } = fakeFetch(fail(400, "INVALID_REQUEST", issue.message, { issues: [issue] }));
    const refused = (await client(fetch)
      .cases.addNote("case_1", { text: "x", viaConversationId: "conv_other" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(refused).toBeInstanceOf(InvalidRequestError);
    expect(refused.code).toBe("INVALID_REQUEST");
    expect(refused.issues.map((entry) => entry.path)).toEqual([["viaConversationId"]]);
    expect(sent).toHaveLength(1);
  });

  it("names what each error carries: caseId and escalations, empty when absent", async () => {
    const closed = (await client(fakeFetch(fail(409, "CASE_CLOSED", "closed", { caseId: "case_1" })).fetch)
      .cases.addNote("case_1", { text: "x" })
      .catch((e: unknown) => e)) as ConflictError;
    expect(closed.caseId).toBe("case_1");
    const conflict = (await client(fakeFetch(fail(409, "CONFLICT")).fetch)
      .escalations.update("esc_fac", { name: "x" })
      .catch((e: unknown) => e)) as ConflictError;
    expect(conflict.caseId).toBeNull();
    const invalid = { issues: [{ path: ["assistance", "escalations", 0], message: "archived" }], escalations: [{ escalationId: "esc_fac", reason: "archived" }] };
    const connected = (await client(fakeFetch(fail(422, "INVALID_ESCALATION", "no", invalid)).fetch)
      .agents.escalations.connect("a1", "esc_fac")
      .catch((e: unknown) => e)) as InvalidConfigError;
    expect(connected.escalations).toEqual([{ escalationId: "esc_fac", reason: "archived" }]);
    expect(connected.issues).toHaveLength(1);
    const plain = (await client(fakeFetch(fail(422, "INVALID_CONFIG")).fetch)
      .agents.escalations.connect("a1", "esc_fac")
      .catch((e: unknown) => e)) as InvalidConfigError;
    expect(plain.escalations).toEqual([]);
  });

  it("a text in details (authentication, the module gate) gets the code of its status", async () => {
    const { fetch } = fakeFetch(failWith(403, "The conversations module is not enabled"));
    await expect(client(fetch).escalations.list()).rejects.toMatchObject({
      name: "PermissionDeniedError",
      code: "FORBIDDEN",
      message: "The conversations module is not enabled",
    });
  });
});

describe("retries: only what a repeat cannot apply twice", () => {
  it("opening a case and creating an escalation keep their key on every attempt", async () => {
    for (const call of [
      (p: Platic) => p.cases.create({ escalationId: "esc_fac", conversationId: "conv1" }),
      (p: Platic) => p.escalations.create({ name: "F", description: "d", prefix: "FAC" }),
    ]) {
      const { fetch, sent } = fakeFetch(dropped(), fail(503, "TEMPORARILY_UNAVAILABLE"), ok(ESCALATION, 201));
      await call(client(fetch));
      expect(sent).toHaveLength(3);
      expect(new Set(sent.map((r) => r.headers["idempotency-key"])).size).toBe(1);
      expect(sent[0]!.headers["idempotency-key"]).toMatch(/^platic-sdk-[0-9a-f-]{36}$/);
    }
  });

  it("archive, update, accept and close are repeated without a key, as the API repeats them", async () => {
    const repeated: Array<[string, (p: Platic) => Promise<unknown>, Response]> = [
      ["accept", (p) => p.cases.accept("case_1", { userId: "u1" }), ok({ result: "already_accepted", case: CASE, notifyCustomer: false, conversation: OUTCOME })],
      ["close", (p) => p.cases.close("case_1", { reason: "resolved" }), ok({ result: "already_closed", case: CASE, conversation: OUTCOME })],
      ["update", (p) => p.cases.update("case_1", { summary: "s" }), ok({ result: "unchanged", case: CASE })],
      ["archive", (p) => p.escalations.archive("esc_fac"), ok({ ...ESCALATION, status: "archived" })],
    ];
    for (const [name, call, reply] of repeated) {
      const { fetch, sent } = fakeFetch(dropped(), reply);
      await expect(call(client(fetch)), name).resolves.toBeDefined();
      expect(sent, name).toHaveLength(2);
      expect(sent[0]!.headers["idempotency-key"], name).toBeUndefined();
    }
  });

  it("a note and an escalation change are sent once", async () => {
    const note = fakeFetch(dropped(), ok({ case: CASE, event: {} }, 201));
    await expect(client(note.fetch).cases.addNote("case_1", { text: "x" })).rejects.toBeInstanceOf(PlaticConnectionError);
    expect(note.sent).toHaveLength(1);
    const change = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE"), ok(ESCALATION));
    await expect(client(change.fetch).escalations.update("esc_fac", { name: "Otro" })).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(change.sent).toHaveLength(1);
  });

  it("connecting keeps its key on a retry; SUPPORT_SERVICE_UNAVAILABLE is retried, then thrown", async () => {
    const { fetch, sent } = fakeFetch(fail(503, "SUPPORT_SERVICE_UNAVAILABLE"));
    await expect(client(fetch, { maxRetries: 2 }).agents.escalations.connect("a1", "esc_fac")).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((r) => r.headers["idempotency-key"])).size).toBe(1);
  });
});

describe("what each method sends and returns", () => {
  it("update sends only the changes and refuses an empty one before sending", async () => {
    const { fetch, sent } = fakeFetch(ok(ESCALATION));
    const platic = client(fetch);
    await platic.escalations.update("esc_fac", { name: "Facturas" });
    expect(calls(sent)).toEqual(["PATCH /v1/escalations/esc_fac"]);
    expect(sent[0]!.body).toEqual({ name: "Facturas" });
    await expect(platic.escalations.update("esc_fac", {})).rejects.toBeInstanceOf(PlaticUsageError);
    await expect(platic.cases.update("case_1", { summary: undefined })).rejects.toBeInstanceOf(PlaticUsageError);
    expect(sent).toHaveLength(1);
  });

  it("archive sends no body; list leaves out empty ids and an unset includeArchived", async () => {
    const { fetch, sent } = fakeFetch(ok([]));
    const platic = client(fetch);
    await platic.escalations.archive("esc_fac");
    await platic.escalations.list({ ids: [] });
    await platic.escalations.list({ includeArchived: false });
    expect(calls(sent)).toEqual(["POST /v1/escalations/esc_fac/archive", "GET /v1/escalations", "GET /v1/escalations"]);
    expect(sent[0]!.body).toBeUndefined();
    expect(Object.fromEntries(sent[1]!.url.searchParams)).toEqual({});
    expect(Object.fromEntries(sent[2]!.url.searchParams)).toEqual({ includeArchived: "false" });
  });

  it("connect sends {} or { enabled }; disconnect sends no body and returns null on 204", async () => {
    const { fetch, sent } = fakeFetch(ok(CHANGE), ok(CHANGE), noContent());
    const platic = client(fetch);
    await expect(platic.agents.escalations.connect("a1", "esc_fac")).resolves.toEqual(CHANGE);
    await platic.agents.escalations.connect("a1", "esc_fac", { enabled: false });
    await expect(platic.agents.escalations.disconnect("a1", "esc_fac")).resolves.toBeNull();
    expect(sent.map((r) => r.body)).toEqual([{}, { enabled: false }, undefined]);
    expect(calls(sent)).toEqual(["PUT /v1/agents/a1/escalations/esc_fac", "PUT /v1/agents/a1/escalations/esc_fac", "DELETE /v1/agents/a1/escalations/esc_fac"]);
  });

  it("list answers the page; iterate follows nextPageToken; listEvents answers the list", async () => {
    const { fetch, sent } = fakeFetch(page([{ id: "c1" }, { id: "c2" }], "p2"), page([{ id: "c3" }], null), ok([{ id: "ev1", kind: "note" }]));
    const platic = client(fetch);
    const ids: string[] = [];
    for await (const item of platic.cases.iterate({ status: "open", escalationId: "esc_fac", limit: 2 })) ids.push(item.id);
    expect(ids).toEqual(["c1", "c2", "c3"]);
    expect(sent.map((r) => r.url.searchParams.get("pageToken"))).toEqual([null, "p2"]);
    expect(sent.map((r) => r.url.searchParams.get("escalationId"))).toEqual(["esc_fac", "esc_fac"]);
    await expect(platic.cases.listEvents("case_1")).resolves.toEqual([{ id: "ev1", kind: "note" }]);
    expect(calls(sent)).toEqual(["GET /v1/cases", "GET /v1/cases", "GET /v1/cases/case_1/events"]);
  });
});

describe("conversations: the case filters and summary", () => {
  it("sends one or several escalations comma separated, and caseStatus", async () => {
    const { fetch, sent } = fakeFetch(json(200, { workspaces: [{ id: "ws", name: "W", conversations: [{ id: "c1", cases: SUMMARY }] }], nextPageToken: null }));
    const platic = client(fetch);
    const answer = await platic.conversations.list({ escalationId: ["esc_fac", "esc_dev"], caseStatus: "any" });
    await platic.conversations.list({ escalationId: "esc_fac" });
    await platic.conversations.list({ caseStatus: "closed", escalationId: [] });
    expect(sent.map((r) => Object.fromEntries(r.url.searchParams))).toEqual([
      { escalationId: "esc_fac,esc_dev", caseStatus: "any" },
      { escalationId: "esc_fac" },
      { caseStatus: "closed" },
    ]);
    expect(answer.data[0]!.cases).toEqual(SUMMARY);
    expect(answer.data[0]!.cases).not.toHaveProperty("keys");
    expectTypeOf(answer.data[0]!.cases.untakenCount).toEqualTypeOf<number>();
    expectTypeOf(answer.data[0]!.cases.attention).toEqualTypeOf<boolean>();
  });
});

describe("case.* webhooks", () => {
  it("parseWebhookEvent returns them typed by event", async () => {
    const secret = "whsec_test_cases";
    const delivery = {
      id: "evt_case",
      event: "case.closed",
      workspaceId: "ws_1",
      source: "user.case.closed",
      resourceType: "case",
      resourceId: "case_1",
      timestamp: NOW,
      changes: { status: { before: "open", after: "closed" }, closeReason: { before: null, after: "resolved" } },
      data: { case: { id: "case_1", revision: 3 }, event: null, conversation: { ...OUTCOME, ownersAddedEmails: undefined } },
      eventId: "a".repeat(64),
    };
    const payload = JSON.stringify(delivery);
    const signature = `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
    const event = await parseWebhookEvent({ payload, signature, secret });
    if (event.event !== "case.closed") throw new Error(event.event);
    expect(event.data.conversation.operationBefore).toBe("supervised");
    expect(event.data.case.id).toBe("case_1");
    expect(event.changes.closeReason.after).toBe("resolved");
  });
});
