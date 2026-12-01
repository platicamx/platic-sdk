import { describe, expect, it } from "vitest";
import {
  AuthenticationError,
  ConflictError,
  CONVERSATIONS_ERROR_STATUS,
  CONVERSATIONS_RETRYABLE_ERRORS,
  ERROR_STATUS,
  FILE_ERROR_STATUS,
  GoneError,
  InternalServerError,
  InvalidConfigError,
  InvalidRequestError,
  MESSAGING_ERROR_STATUS,
  NotFoundError,
  PermissionDeniedError,
  PlaticApiError,
  Platic,
  PreconditionFailedError,
  RateLimitError,
  ServiceUnavailableError,
  type ConversationsErrorCode,
  type ErrorCode,
  type FileErrorCode,
  type MessagingErrorCode,
} from "../../src/index.js";
import { fail, failWith, fakeFetch, json, legacyFail } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch) => new Platic({ apiKey: "k", fetch: fetchImpl, maxRetries: 0 });

const classOfStatus: Record<number, typeof PlaticApiError> = {
  400: InvalidRequestError,
  401: AuthenticationError,
  402: PlaticApiError,
  403: PermissionDeniedError,
  404: NotFoundError,
  409: ConflictError,
  410: GoneError,
  412: PreconditionFailedError,
  413: InvalidRequestError,
  422: InvalidConfigError,
  429: RateLimitError,
  500: InternalServerError,
  502: ServiceUnavailableError,
  503: ServiceUnavailableError,
};

describe("error matrix: every code of agents and evals becomes its class, with status, code and message", () => {
  for (const [code, status] of Object.entries(ERROR_STATUS) as Array<[ErrorCode, number]>) {
    it(`${status} ${code}`, async () => {
      const { fetch } = fakeFetch(fail(status, code, `message of ${code}`));
      const error = await client(fetch)
        .agents.get("a1")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(classOfStatus[status]);
      expect(error).toBeInstanceOf(PlaticApiError);
      expect(error).toMatchObject({ status, code, message: `message of ${code}`, details: { code, message: `message of ${code}` } });
      expect((error as PlaticApiError).request).toEqual({ operation: "getAgent", method: "GET", path: "/v1/agents/a1", attempts: 1 });
    });
  }
});

describe("error matrix of files: every code becomes the class of its status", () => {
  for (const [code, status] of Object.entries(FILE_ERROR_STATUS) as Array<[FileErrorCode, number]>) {
    it(`${status} ${code}`, async () => {
      const { fetch } = fakeFetch(fail(status, code, `message of ${code}`, { fileId: "f1" }));
      const error = await client(fetch)
        .files.get("f1")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(classOfStatus[status]);
      expect(error).toMatchObject({ status, code, message: `message of ${code}`, details: { fileId: "f1" } });
    });
  }
});

describe("error matrix of V2 conversations: every code becomes the class of its status", () => {
  for (const [code, status] of Object.entries(CONVERSATIONS_ERROR_STATUS) as Array<[ConversationsErrorCode, number]>) {
    it(`${status} ${code}`, async () => {
      const { fetch } = fakeFetch(fail(status, code, `message of ${code}`, { allowed: ["id"] }));
      const error = await client(fetch)
        .conversations.search({ query: "x" })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(classOfStatus[status]);
      expect(error).toMatchObject({ status, code, message: `message of ${code}`, details: { code, allowed: ["id"] } });
      expect((error as PlaticApiError).request).toEqual({ operation: "searchConversationsV2", method: "POST", path: "/v2/conversations/search", attempts: 1 });
    });
  }

  for (const [code, status] of Object.entries(CONVERSATIONS_ERROR_STATUS) as Array<[ConversationsErrorCode, number]>) {
    // Retried with the same request: the retryable 503s by the transport, an attempt still running by the action itself.
    const retried = CONVERSATIONS_RETRYABLE_ERRORS.has(code) || code === "IDEMPOTENCY_IN_PROGRESS";
    it(`an action that answers ${status} ${code} ${retried ? "is sent again with the same retry key" : "is thrown at once"}`, async () => {
      const { fetch, sent } = fakeFetch(fail(status, code, `message of ${code}`));
      const platic = new Platic({ apiKey: "k", fetch, maxRetries: 1, retryDelayMs: 0 });
      const error = await platic.conversations.archive("conv_1").catch((e: unknown) => e);
      expect(error).toBeInstanceOf(classOfStatus[status]);
      expect(error).toMatchObject({ status, code, message: `message of ${code}` });
      expect(sent).toHaveLength(retried ? 2 : 1);
      expect(new Set(sent.map((request) => request.headers["idempotency-key"])).size).toBe(1);
    });
  }

  it("a 412 without a code is VERSION_MISMATCH", async () => {
    const { fetch } = fakeFetch(failWith(412));
    const error = await client(fetch)
      .conversations.update("conv_1", { topic: "Refund" }, { expectedVersion: "v_1" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PreconditionFailedError);
    expect(error).toMatchObject({ status: 412, code: "VERSION_MISMATCH", currentVersion: null });
  });

  it("NOT_A_CONVERSATION keeps the post it points to", async () => {
    const { fetch } = fakeFetch(fail(404, "NOT_A_CONVERSATION", "This ID is a comment post", { postId: "post_1", href: "/v1/posts/post_1" }));
    const error = await client(fetch)
      .conversations.get("post_1")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as PlaticApiError).details).toMatchObject({ postId: "post_1", href: "/v1/posts/post_1" });
  });
});

describe("error matrix of contacts, conversations and messages: every code becomes the class of its status, with its extra details", () => {
  for (const [code, status] of Object.entries(MESSAGING_ERROR_STATUS) as Array<[MessagingErrorCode, number]>) {
    it(`${status} ${code}`, async () => {
      const { fetch } = fakeFetch(fail(status, code, `message of ${code}`, { clientIds: ["c1", "c2"], status: "sent" }));
      const error = await client(fetch)
        .clients.get("c1")
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(classOfStatus[status]);
      expect(error).toMatchObject({ status, code, message: `message of ${code}`, details: { code, message: `message of ${code}`, clientIds: ["c1", "c2"], status: "sent" } });
      expect((error as PlaticApiError).request).toEqual({ operation: "getClient", method: "GET", path: "/v1/clients/c1", attempts: 1 });
    });
  }

  it("the error text of the API is not the message: details.message is, and the validation issues keep Zod's own fields", async () => {
    const body = {
      code: 400,
      error: "Bad Request - The request has validation errors",
      details: {
        code: "INVALID_REQUEST",
        message: "The request has validation errors",
        issues: [{ path: ["perPage"], message: "Too small", code: "too_small", minimum: 1 }],
      },
    };
    const { fetch } = fakeFetch(json(400, body));
    const error = (await client(fetch)
      .clients.get("c1")
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toMatchObject({ status: 400, code: "INVALID_REQUEST", message: "The request has validation errors" });
    expect(error.issues).toEqual([{ path: ["perPage"], message: "Too small", code: "too_small", minimum: 1 }]);
  });

  it("the typed getters read the new details and are empty without them", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_REQUEST", "Must specify a valid workspace", { available: ["ws1"], requested: "ws9" }),
      fail(409, "MULTIPLE_CONTACTS_MATCH", "Several contacts", { clientIds: ["c1", "c2"] }),
      fail(409, "SCHEDULE_NOT_CANCELLABLE", "Already sent", { status: "sent" }),
      fail(409, "CONVERSATION_BUSY", "Busy"),
    );
    const platic = client(fetch);
    const read = (run: Promise<unknown>) => run.catch((e: unknown) => e);
    const invalid = (await read(platic.clients.get("c1"))) as InvalidRequestError;
    expect(invalid.available).toEqual(["ws1"]);
    expect(invalid.details.requested).toBe("ws9");
    const several = (await read(platic.clients.get("c1"))) as ConflictError;
    expect(several.clientIds).toEqual(["c1", "c2"]);
    expect(several.scheduledStatus).toBeNull();
    expect(((await read(platic.messages.scheduled.cancel("m1"))) as ConflictError).scheduledStatus).toBe("sent");
    const busy = (await read(platic.conversations.update("c1", { status: "closed" } as never))) as ConflictError;
    expect(busy).toMatchObject({ code: "CONVERSATION_BUSY" });
    expect(busy.clientIds).toEqual([]);
    expect(busy.scheduledStatus).toBeNull();
  });
});

describe("reading error bodies", () => {
  it("422 lists each issue with its path", async () => {
    const issues = [{ path: ["guardrails", "conversationStrikeThreshold"], message: "too big" }];
    const { fetch } = fakeFetch(fail(422, "INVALID_CONFIG", "invalid", { issues }));
    const error = (await client(fetch)
      .agents.draft.update("a1", { instructions: "x" })
      .catch((e: unknown) => e)) as InvalidConfigError;
    expect(error).toBeInstanceOf(InvalidConfigError);
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.issues).toEqual(issues);
  });

  it("details as a list of validation issues: issues and a message made of them", async () => {
    const { fetch } = fakeFetch(failWith(400, [{ code: "too_small", path: ["description"], message: "description must be at least 10 characters" }]));
    const error = (await client(fetch)
      .tools.apis.create({ name: "x", description: "short" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.code).toBe("INVALID_REQUEST");
    expect(error.issues).toEqual([{ path: ["description"], message: "description must be at least 10 characters" }]);
    expect(error.message).toBe("description: description must be at least 10 characters");
  });

  it("issues whose path is text (web chats) are read into the same list, keeping their code", async () => {
    const { fetch } = fakeFetch(
      fail(400, "INVALID_REQUEST", "The web chat is not valid.", {
        issues: [
          { path: "config.launcher.size", code: "too_big", message: "Number must be less than or equal to 88" },
          { path: "allowedDomains.0", code: "too_small", message: "String must contain at least 1 character(s)" },
          { path: "$", code: "custom", message: "Send at least one of name, agentId, mode, allowedDomains or config." },
          { path: "colour", code: "unrecognized_keys", message: "Unknown field." },
        ],
      }),
    );
    const error = (await client(fetch)
      .webchats.create({ name: "Support" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error).toBeInstanceOf(InvalidRequestError);
    expect(error.message).toBe("The web chat is not valid.");
    expect(error.issues).toEqual([
      { path: ["config", "launcher", "size"], code: "too_big", message: "Number must be less than or equal to 88" },
      { path: ["allowedDomains", 0], code: "too_small", message: "String must contain at least 1 character(s)" },
      { path: [], code: "custom", message: "Send at least one of name, agentId, mode, allowedDomains or config." },
      { path: ["colour"], code: "unrecognized_keys", message: "Unknown field." },
    ]);
  });

  it("details as a text: the message, and details normalized to an object", async () => {
    const { fetch } = fakeFetch(failWith(404, "Webhook not found"));
    const error = (await client(fetch)
      .webhooks.get("w1")
      .catch((e: unknown) => e)) as NotFoundError;
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ code: "NOT_FOUND", message: "Webhook not found", details: { message: "Webhook not found" } });
  });

  it("details missing (a 401): the code comes from the status, the message is the fixed text", async () => {
    const { fetch } = fakeFetch(failWith(401, undefined, { "www-authenticate": 'Bearer resource_metadata="x"' }));
    const error = (await client(fetch)
      .agents.list()
      .catch((e: unknown) => e)) as AuthenticationError;
    expect(error).toBeInstanceOf(AuthenticationError);
    expect(error).toMatchObject({ code: "UNAUTHENTICATED", message: "Unauthorized", details: {} });
    expect(error.wwwAuthenticate).toBe('Bearer resource_metadata="x"');
  });

  it("a code of the tools routes is kept as it comes", async () => {
    const { fetch } = fakeFetch(fail(409, "NOT_OAUTH", "This server does not use OAuth"));
    const error = (await client(fetch)
      .tools.mcp.startOAuth("m1")
      .catch((e: unknown) => e)) as ConflictError;
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.code).toBe("NOT_OAUTH");
  });

  it("an older body `{ error: CODE, message }` keeps its code and message", async () => {
    const { fetch } = fakeFetch(legacyFail(503, "TEMPORARILY_UNAVAILABLE", "Try again later"));
    const error = (await client(fetch)
      .agents.get("a1")
      .catch((e: unknown) => e)) as ServiceUnavailableError;
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", message: "Try again later" });
  });

  it("EVAL_SCENARIO_IN_USE names the suites", async () => {
    const { fetch } = fakeFetch(fail(409, "EVAL_SCENARIO_IN_USE", "in use", { suiteIds: ["s1", "s2"] }));
    const error = (await client(fetch)
      .evals.scenarios.archive("sc1")
      .catch((e: unknown) => e)) as ConflictError;
    expect(error.suiteIds).toEqual(["s1", "s2"]);
  });

  it("files: the refused fields", async () => {
    const { fetch } = fakeFetch(fail(400, "INVALID_INPUT", "bad refresh", { fields: ["refresh"] }));
    const error = (await client(fetch)
      .files.update("f1", { title: "x" })
      .catch((e: unknown) => e)) as InvalidRequestError;
    expect(error.fields).toEqual(["refresh"]);
  });

  it("an answer that is not the API's error body keeps its status class with code UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(new Response("<html>Not Found</html>", { status: 404, headers: { "content-type": "text/html" } }));
    const error = (await client(fetch)
      .agents.get("a1")
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.code).toBe("UNEXPECTED_RESPONSE");
    expect(error.status).toBe(404);
    expect(error.message).toBe("HTTP 404 from GET /v1/agents/a1");
  });

  it("a 2xx that is not the envelope is an error, not data", async () => {
    const { fetch } = fakeFetch(json(200, { id: "a1" }));
    const error = (await client(fetch)
      .agents.get("a1")
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error.code).toBe("UNEXPECTED_RESPONSE");
  });

  it("Retry-After is read in seconds and as an HTTP date", async () => {
    const inSeconds = fakeFetch(fail(429, "RATE_LIMITED", "slow", {}, { "retry-after": "2" }));
    expect(
      (
        (await client(inSeconds.fetch)
          .agents.list()
          .catch((e: unknown) => e)) as RateLimitError
      ).retryAfterMs,
    ).toBe(2000);
    const date = new Date(Date.now() + 5000).toUTCString();
    const asDate = fakeFetch(fail(503, "TEMPORARILY_UNAVAILABLE", "later", {}, { "retry-after": date }));
    const ms = (
      (await client(asDate.fetch)
        .agents.list()
        .catch((e: unknown) => e)) as ServiceUnavailableError
    ).retryAfterMs!;
    expect(ms).toBeGreaterThan(3000);
    expect(ms).toBeLessThanOrEqual(5000);
  });

  it("no error message mentions ETags, If-Match or idempotency keys", async () => {
    const { fetch } = fakeFetch(fail(409, "CONFLICT", "The resource changed while it was being saved; try again"));
    const error = (await client(fetch)
      .agents.publish("a1")
      .catch((e: unknown) => e)) as ConflictError;
    expect(error.message).not.toMatch(/etag|if-match|idempotency/i);
  });
});
