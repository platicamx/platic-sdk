import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import {
  Platic,
  PlaticApiError,
  PlaticConnectionError,
  PlaticTimeoutError,
  ServiceUnavailableError,
  type ClientOptions,
  type CommentModerationResult,
  type CommentThread,
  type CommentThreadDetail,
  type Page,
  type Post,
  type PublishedComment,
  type SendToAgentResult,
  type SentPrivateReply,
} from "../../src/index.js";
import { calls, dropped, fail, failWith, fakeFetch, json, ok, page as pageOf } from "./fake-fetch.js";

const client = (fetchImpl: typeof fetch, options: Partial<ClientOptions> = {}) =>
  new Platic({ apiKey: "pl_key_k_secret", baseUrl: "https://api.example.test", fetch: fetchImpl, retryDelayMs: 1, maxRetryDelayMs: 5, ...options });

const post = (id: string) => ({ id, platform: "instagram", channelId: "ig-1", operation: "automatic", agentId: "agent_1" }) as unknown as Post;
const thread = (id: string) => ({ id, rootCommentId: `c-${id}`, status: "open", needsReply: true }) as unknown as CommentThread;
const detail = (id: string) => ({ ...thread(id), comments: [], commentsTruncated: false }) as unknown as CommentThreadDetail;
const PUBLISHED = { commentId: "cm_9", replayed: false } as unknown as PublishedComment;
const TOKEN = "0b6f3c1e-4c0a-4f8e-9d55-2b8f1d1c9a77";

afterEach(() => {
  vi.useRealTimers();
});

describe("posts", () => {
  it("list reads { data, nextPageToken } and iterate follows it", async () => {
    const { fetch, sent } = fakeFetch(pageOf([post("p1")], "n2"), pageOf([post("p2")], null));
    const platic = client(fetch);
    const page = await platic.posts.list({ platform: "instagram", sortDirection: "asc" });
    expectTypeOf(page).toEqualTypeOf<Page<Post>>();
    expect(page).toEqual({ data: [post("p1")], nextPageToken: "n2" });
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ platform: "instagram", sortDirection: "asc" });
    const ids: string[] = [];
    for await (const item of platic.posts.iterate()) ids.push(item.id);
    expect(ids).toEqual(["p2"]);
  });

  it("get and update return `data`; update is repeated after a lost answer, without a key", async () => {
    const { fetch, sent } = fakeFetch(ok(post("p 1")), dropped(), json(200, { status: "success", message: "Post updated", data: post("p 1") }));
    const platic = client(fetch);
    const read = await platic.posts.get("p 1");
    expectTypeOf(read).toEqualTypeOf<Post>();
    expect(read).toEqual(post("p 1"));
    await expect(platic.posts.update("p 1", { operation: "supervised", agentId: null })).resolves.toEqual(post("p 1"));
    expect(calls(sent)).toEqual(["GET /v1/posts/p%201", "PATCH /v1/posts/p%201", "PATCH /v1/posts/p%201"]);
    expect(sent[2]!.body).toEqual({ operation: "supervised", agentId: null });
    expect(sent.every((r) => r.headers["idempotency-key"] === undefined)).toBe(true);
  });

  it("an answer in the old shape, without the envelope, is UNEXPECTED_RESPONSE", async () => {
    const { fetch } = fakeFetch(json(200, { workspaceId: "ws1", posts: [], nextPageToken: null }), json(200, { post: post("p1") }));
    const platic = client(fetch);
    await expect(platic.posts.list()).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
    await expect(platic.posts.get("p1")).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });
});

describe("posts.threads", () => {
  it("list sends the filters and pages by nextPageToken", async () => {
    const { fetch, sent } = fakeFetch(pageOf([thread("t1")], "h2"), pageOf([], null));
    const platic = client(fetch);
    const page = await platic.posts.threads.list("p1", { needsReply: true, operation: "assistance" });
    expectTypeOf(page).toEqualTypeOf<Page<CommentThread>>();
    expect(page).toEqual({ data: [thread("t1")], nextPageToken: "h2" });
    expect(sent[0]!.url.pathname).toBe("/v1/posts/p1/threads");
    expect(Object.fromEntries(sent[0]!.url.searchParams)).toEqual({ needsReply: "true", operation: "assistance" });
    const all: CommentThread[] = [];
    for await (const item of platic.posts.threads.iterate("p1")) all.push(item);
    expect(all).toEqual([]);
  });

  it("get and update return `data`; an answer without the envelope is UNEXPECTED_RESPONSE", async () => {
    const { fetch, sent } = fakeFetch(ok(detail("t1")), json(200, { status: "success", message: "Thread updated", data: detail("t1") }), json(200, { thread: detail("t1") }));
    const platic = client(fetch);
    const read = await platic.posts.threads.get("p1", "t1");
    expectTypeOf(read).toEqualTypeOf<CommentThreadDetail>();
    expect(read).toEqual(detail("t1"));
    await platic.posts.threads.update("p1", "t1", { status: "resolved", operation: null });
    expect(sent[1]!.body).toEqual({ status: "resolved", operation: null });
    await expect(platic.posts.threads.get("p1", "t1")).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE" });
  });

  it("reply, privateReply and sendToAgent post to their routes and are sent once", async () => {
    const reply: SentPrivateReply = { messageId: "dm_1" } as unknown as SentPrivateReply;
    const toAgent: SendToAgentResult = { threads: [{ rootCommentId: "c-t1", turns: 1 }] } as unknown as SendToAgentResult;
    const { fetch, sent } = fakeFetch(ok(PUBLISHED, 201), ok(reply, 201), json(200, { status: "success", message: "Send to agent preview", data: toAgent }));
    const platic = client(fetch);
    await expect(platic.posts.threads.reply("p1", "t 1", { message: "Hola", parentCommentId: "cm_2", clientToken: TOKEN })).resolves.toEqual(PUBLISHED);
    await expect(platic.posts.threads.privateReply("p1", "t 1", { message: "Te escribimos", publicNotice: "Te mandamos un mensaje" })).resolves.toEqual(reply);
    const sentToAgent = await platic.posts.threads.sendToAgent("p1", "t 1", { dryRun: true });
    expectTypeOf(sentToAgent).toEqualTypeOf<SendToAgentResult>();
    expect(calls(sent)).toEqual(["POST /v1/posts/p1/threads/t%201/replies", "POST /v1/posts/p1/threads/t%201/private-replies", "POST /v1/posts/p1/threads/t%201/send-to-agent"]);
    expect(sent.map((r) => r.body)).toEqual([
      { message: "Hola", parentCommentId: "cm_2", clientToken: TOKEN },
      { message: "Te escribimos", publicNotice: "Te mandamos un mensaje" },
      { dryRun: true },
    ]);
  });
});

describe("posts.comments", () => {
  it("publish passes the clientToken through for a safe manual retry, and never sends an Idempotency-Key", async () => {
    const { fetch, sent } = fakeFetch(json(201, { status: "success", message: "Comment published", data: PUBLISHED }));
    const result = await client(fetch).posts.comments.publish("p1", { message: "Gracias", clientToken: TOKEN });
    expectTypeOf(result).toEqualTypeOf<PublishedComment>();
    expect(result).toEqual(PUBLISHED);
    expect(sent[0]!.body).toEqual({ message: "Gracias", clientToken: TOKEN });
    expect(sent[0]!.headers["idempotency-key"]).toBeUndefined();
  });

  it("moderate sends the action", async () => {
    const moderated = { commentId: "cm 1", action: "hide", contact: null } as unknown as CommentModerationResult;
    const { fetch, sent } = fakeFetch(ok(moderated));
    await expect(client(fetch).posts.comments.moderate("p1", "cm 1", "hide")).resolves.toEqual(moderated);
    expect(calls(sent)).toEqual(["POST /v1/posts/p1/comments/cm%201/moderation"]);
    expect(sent[0]!.body).toEqual({ action: "hide" });
  });

  it("every comment action is sent once: a 503 or a lost answer is not retried", async () => {
    const { fetch, sent } = fakeFetch(failWith(503, "busy"), dropped(), failWith(502, "upstream"), dropped(), failWith(503, "busy"));
    const platic = client(fetch);
    await expect(platic.posts.comments.publish("p1", { message: "Hola" })).rejects.toBeInstanceOf(ServiceUnavailableError);
    await expect(platic.posts.comments.moderate("p1", "cm1", "spam")).rejects.toBeInstanceOf(PlaticConnectionError);
    await expect(platic.posts.threads.reply("p1", "t1", { message: "Hola" })).rejects.toBeInstanceOf(ServiceUnavailableError);
    await expect(platic.posts.threads.privateReply("p1", "t1", { message: "Hola" })).rejects.toBeInstanceOf(PlaticConnectionError);
    await expect(platic.posts.threads.sendToAgent("p1", "t1")).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(sent).toHaveLength(5);
    expect(sent[4]!.body).toEqual({});
  });

  it("Meta's refusal keeps its code", async () => {
    const { fetch } = fakeFetch(fail(415, "COMMENT_ATTACHMENT_NOT_SUPPORTED", "Instagram does not take attachments on comments"));
    const error = (await client(fetch)
      .posts.comments.publish("p1", { attachmentUrl: "https://example.com/a.png" })
      .catch((e: unknown) => e)) as PlaticApiError;
    expect(error).toBeInstanceOf(PlaticApiError);
    expect(error).toMatchObject({ status: 415, code: "COMMENT_ATTACHMENT_NOT_SUPPORTED" });
  });

  it("comment actions wait 70 s unless the call says otherwise", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { fetch } = fakeFetch("hang");
    const platic = client(fetch, { timeoutMs: 15 });
    let outcome: unknown = "pending";
    const pending = platic.posts.comments.publish("p1", { message: "Hola" }).then(
      () => (outcome = "answered"),
      (error: unknown) => (outcome = error),
    );
    await vi.advanceTimersByTimeAsync(69_999);
    expect(outcome).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(outcome).toBeInstanceOf(PlaticTimeoutError);
  });
});
