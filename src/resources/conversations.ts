import type {
  ConversationActionParams,
  ConversationActionResult,
  ConversationBulkParams,
  ConversationBulkResult,
  ConversationCountsParams,
  ConversationCountsResult,
  ConversationMessagePage,
  ConversationMessageResult,
  ConversationPage,
  ConversationResult,
  ConversationSearchPage,
  ConversationSearchParams,
  ConversationVersionedActionParams,
  GetConversationMessageParams,
  GetConversationParams,
  ListConversationMessagesParams,
  ListConversationsParams,
} from "../core/conversations-contract.js";
import type {
  BulkConversationActionResponse,
  Conversation,
  ConversationActionResponse,
  ConversationMessage,
  ConversationSearchHit,
  CountConversationsV2Answer,
  GetConversationMessageV2Answer,
  GetConversationV2Answer,
  ListConversationMessagesV2Answer,
  ListConversationsV2Answer,
  PatchConversationAssigneesRequest,
  PatchConversationTagsRequest,
  ReplaceConversationAssigneesRequest,
  ReplaceConversationTagsRequest,
  ResumeConversationRequest,
  SearchConversationsV2Answer,
  SetConversationSpamRequest,
  UpdateConversationRequest,
  WaitConversationRequest,
} from "../generated/conversations.js";
import type { ConversationOperationId } from "../generated/operations.js";
import { ConflictError } from "../core/errors.js";
import type { CallArgs, CallOptions, CallResult, Transport } from "../core/http.js";
import { paginate } from "../core/pagination.js";

/** A list as the API's query string takes it: `a,b,c`. */
const csv = (items?: readonly string[]) => (items && items.length > 0 ? items.join(",") : undefined);

/**
 * The messages of a conversation (`/v2/conversations/{conversationId}/messages`): only what the contact and the brand
 * wrote. System events and tool traces are never returned; `sender` says who wrote each message.
 */
export class ConversationMessages {
  constructor(private readonly transport: Transport) {}

  /**
   * One page of messages, most recent first by default, with `included` (when asked for) and `meta`.
   *
   * ```ts
   * const page = await platic.conversations.messages.list("conv_123", { limit: 20, include: ["agents", "members"] });
   * for (const message of page.data) console.log(message.sender?.type, message.content);
   * ```
   */
  async list(conversationId: string, params: ListConversationMessagesParams = {}, options: CallOptions = {}): Promise<ConversationMessagePage> {
    const query = {
      limit: params.limit,
      pageToken: params.pageToken,
      sortBy: params.sortBy,
      sortDirection: params.sortDirection,
      fields: csv(params.fields),
      include: csv(params.include),
    };
    const answer = await this.transport.call("listConversationMessagesV2", { params: { conversationId }, query }, options);
    const body = answer.body as ListConversationMessagesV2Answer;
    return { data: body.data, nextPageToken: body.nextPageToken ?? null, pagination: body.pagination, meta: body.meta, ...(body.included ? { included: body.included } : {}) };
  }

  /** Every message of the conversation, page after page. Use `list` to keep each page's `included`. */
  iterate(conversationId: string, params: Omit<ListConversationMessagesParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<ConversationMessage, void, undefined> {
    return paginate((pageToken) => this.list(conversationId, { ...params, pageToken }, options));
  }

  /**
   * One message, by the `id` that `list` returns (never the provider's message ID). A system event answers
   * `NotFoundError` `MESSAGE_NOT_FOUND`, like a message that does not exist.
   */
  async get(conversationId: string, messageId: string, params: GetConversationMessageParams = {}, options: CallOptions = {}): Promise<ConversationMessageResult> {
    const answer = await this.transport.call(
      "getConversationMessageV2",
      { params: { conversationId, messageId }, query: { fields: csv(params.fields), include: csv(params.include) } },
      options,
    );
    const body = answer.body as GetConversationMessageV2Answer;
    return { data: body.data, meta: body.meta, ...(body.included ? { included: body.included } : {}) };
  }
}

/**
 * The workspace's conversations, through V2 (`/v2/conversations`): one workspace per call, only what the credential
 * can see, `fields` and `include` to choose what is returned, and the history read separately through `messages`.
 *
 * Every action (`update`, `tags`, `assignees`, `pause`, `resume`, `wait`, `finish`, `archive`, `reopen`, `setAgent`,
 * `setSpam` and `bulk`) returns the conversation as it is afterwards and says in `meta.changed` whether anything
 * changed: an action whose result already holds changes nothing and notifies no one. Each action is safe to retry:
 * the SDK sends the same request on every attempt, so a retry after a lost answer returns the first outcome
 * (`meta.replayed: true`) instead of acting twice. Your application's own chats with an agent are also available at
 * `platic.chat`; comment threads are at `platic.posts`.
 */
export class Conversations {
  /** The visible history of a conversation. */
  readonly messages: ConversationMessages;
  /** The tags of a conversation: replace them (`set`) or add and remove some (`update`). */
  readonly tags: ConversationTags;
  /** The team members a conversation is assigned to: replace them (`set`) or add and remove some (`update`). */
  readonly assignees: ConversationAssignees;

  constructor(private readonly transport: Transport) {
    this.messages = new ConversationMessages(transport);
    this.tags = new ConversationTags(transport);
    this.assignees = new ConversationAssignees(transport);
  }

  /**
   * One page of conversations without their messages, most recent activity first, with `included` (when asked for)
   * and `meta`. A page can be short, or even empty, and still have a `nextPageToken`: keep going until it is `null`.
   *
   * ```ts
   * const page = await platic.conversations.list({ status: ["active"], operation: ["supervised"], include: ["agents"] });
   * console.log(page.data.length, page.included?.agents);
   * ```
   */
  async list(params: ListConversationsParams = {}, options: CallOptions = {}): Promise<ConversationPage> {
    const query = {
      limit: params.limit,
      pageToken: params.pageToken,
      sortBy: params.sortBy,
      sortDirection: params.sortDirection,
      contactId: params.contactId,
      channelId: params.channelId,
      agentId: params.agentId,
      platform: params.platform,
      status: csv(params.status),
      operation: csv(params.operation),
      tags: csv(params.tags),
      fields: csv(params.fields),
      include: csv(params.include),
    };
    const answer = await this.transport.call("listConversationsV2", { query }, options);
    const body = answer.body as ListConversationsV2Answer;
    return { data: body.data, nextPageToken: body.nextPageToken ?? null, pagination: body.pagination, meta: body.meta, ...(body.included ? { included: body.included } : {}) };
  }

  /** Every conversation, page after page. Use `list` to keep each page's `included`. */
  iterate(params: Omit<ListConversationsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<Conversation, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /**
   * One conversation by its `id`, without its history (read it with `messages`). A phone number or the V1
   * `conversationId` key is not accepted. A conversation outside the credential's reach answers `NotFoundError`
   * `CONVERSATION_NOT_FOUND`, like one that does not exist.
   *
   * ```ts
   * const { data } = await platic.conversations.get("conv_123", { fields: ["status", "operation", "cases"] });
   * ```
   */
  async get(conversationId: string, params: GetConversationParams = {}, options: CallOptions = {}): Promise<ConversationResult> {
    const answer = await this.transport.call("getConversationV2", { params: { conversationId }, query: { fields: csv(params.fields), include: csv(params.include) } }, options);
    const body = answer.body as GetConversationV2Answer;
    return { data: body.data, meta: body.meta, ...(body.included ? { included: body.included } : {}) };
  }

  /**
   * Searches the conversations the credential can see, by words (`lexical`), by meaning (`semantic`) or both
   * (`hybrid`, the default), with filters. Without `filters.from` and `filters.to`, the search covers the last 90
   * days; with only one of them, the other side is open. A date without a time (`YYYY-MM-DD`) is a whole day in UTC. Each result has the same shape as in `list`, plus the search signals:
   * `snippet` by default, and `score`, `sources` and `scores` when asked for in `fields`. `meta.search` says how the
   * search ran and what each engine did.
   *
   * Follow `nextPageToken` with the same query and filters: a token sent with a changed query or filters answers
   * `InvalidRequestError` `INVALID_CURSOR`. A search session expires 15 minutes after the first page: a later token
   * answers `GoneError` `SEARCH_SESSION_EXPIRED`, and the search must start again without `pageToken`. Each page is
   * checked again against the credential, so a conversation it can no longer see is left out.
   *
   * It only reads, so it is retried after a network failure or a transient error, `503 SEARCH_UNAVAILABLE` included
   * (the only engine the search needed failed). In `hybrid`, a failed engine does not fail the search: the results come
   * from the other one, and `meta.warnings` has a `SEARCH_ENGINE_FAILED` entry whose `engine` names the one that failed. A credential without access to conversations answers
   * `PermissionDeniedError` (403). Waits up to 130 s by default.
   *
   * ```ts
   * const page = await platic.conversations.search({
   *   query: "refund",
   *   semanticQueries: ["customer asks for their money back"],
   *   filters: { statuses: ["active", "finished"], from: "2026-11-01" },
   *   fields: ["contactName", "lastActivityAt", "snippet", "score", "sources"],
   * });
   * for (const hit of page.data) console.log(hit.id, hit.score, hit.snippet);
   * ```
   */
  async search(params: ConversationSearchParams = {}, options: CallOptions = {}): Promise<ConversationSearchPage> {
    const answer = await this.transport.call("searchConversationsV2", { body: params }, options);
    const body = answer.body as SearchConversationsV2Answer;
    return { data: body.data, nextPageToken: body.nextPageToken ?? null, pagination: body.pagination, meta: body.meta, ...(body.included ? { included: body.included } : {}) };
  }

  /**
   * Every result of a search, page after page, up to `candidateLimit`. It stops when `nextPageToken` is `null`, and
   * throws instead of looping if the API returns the same token twice. The whole iteration must finish within the
   * 15-minute search session; otherwise it throws `GoneError` `SEARCH_SESSION_EXPIRED`. Use `search` to keep each
   * page's `included` and `meta`.
   *
   * ```ts
   * for await (const hit of platic.conversations.iterateSearch({ query: "invoice", mode: "lexical", limit: 100 })) {
   *   console.log(hit.id, hit.snippet);
   * }
   * ```
   */
  iterateSearch(params: Omit<ConversationSearchParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<ConversationSearchHit, void, undefined> {
    return paginate((pageToken) => this.search({ ...params, pageToken }, options));
  }

  /**
   * Exact counts of the conversations the credential can see, with the same filters as `list`, broken down by
   * `groupBy` (`operation` by default; also `status`, `agent` and `channel`). Only the breakdowns asked for are
   * returned. Unlike `search`, there is no default date window: every matching conversation is counted. A credential
   * without access to conversations answers `PermissionDeniedError` (403); `503 SEARCH_UNAVAILABLE` (counting is
   * temporarily unavailable) is retried like any other 503.
   *
   * ```ts
   * const { data } = await platic.conversations.counts({ channelId: "wb-123", groupBy: ["operation", "status"] });
   * console.log(data.total, data.byOperation?.supervised, data.byStatus?.active);
   * ```
   */
  async counts(params: ConversationCountsParams = {}, options: CallOptions = {}): Promise<ConversationCountsResult> {
    const query = {
      contactId: params.contactId,
      channelId: params.channelId,
      agentId: params.agentId,
      platform: params.platform,
      status: csv(params.status),
      operation: csv(params.operation),
      tags: csv(params.tags),
      assigneeId: params.assigneeId,
      kind: params.kind,
      groupBy: csv(params.groupBy),
    };
    const answer = await this.transport.call("countConversationsV2", { query }, options);
    const body = answer.body as CountConversationsV2Answer;
    return { data: body.data, meta: { requestId: (body.meta as Partial<CountConversationsV2Answer["meta"]> | undefined)?.requestId ?? null } };
  }

  /**
   * Changes the editable details of a conversation: `topic`, and `title` on team chats (`platform: "platica"`), the
   * only ones with a title. Status, operation and the agent have their own actions. Sending the values it already has
   * changes nothing (`meta.changed: false`); `meta.effects.updatedFields` lists what changed. Pass `expectedVersion`
   * (the `meta.resourceVersion` of your last read) so a change made since then is not overwritten.
   *
   * ```ts
   * const { data, meta } = await platic.conversations.update("conv_123", { topic: "Refund for order 1042" });
   * console.log(data.topic, meta.changed, meta.resourceVersion);
   * ```
   */
  async update(
    conversationId: string,
    changes: UpdateConversationRequest,
    params: ConversationVersionedActionParams = {},
    options: CallOptions = {},
  ): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "updateConversationV2", actionArgs(conversationId, params, changes), options));
  }

  /**
   * Hands the conversation to the team: `operation` becomes `supervised` and the agent stops answering, including a
   * reply it is writing now (`meta.effects.interrupted`). The status does not change. Pausing a supervised conversation
   * changes nothing.
   *
   * ```ts
   * const { meta } = await platic.conversations.pause("conv_123");
   * if (meta.effects.interrupted) console.log("The agent's reply in progress was stopped");
   * ```
   */
  async pause(conversationId: string, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "pauseConversationV2", actionArgs(conversationId, params), options));
  }

  /**
   * Hands the conversation back to the agent, which replies to the contact now: `operation` becomes `automatic` and
   * the agent starts a reply, following `instruction` when given (a started reply is not a delivery receipt). Without
   * `instruction`, the agent picks up where the conversation left off. Resuming a conversation that is already
   * automatic changes nothing and starts no reply, and a retried call never makes the agent reply twice. To hand the
   * conversation back without replying now, use `wait`.
   *
   * A previous reply that is still stopping right after `pause` (`409 AGENT_STOPPING`) is waited for and the call is
   * sent again, up to `maxRetries` times. `503 CONTINUE_FAILED` (the conversation went back to the agent but its reply
   * could not be started) is retried like any other 503.
   *
   * ```ts
   * await platic.conversations.resume("conv_123", { instruction: "Offer the Monday 10:00 appointment." });
   * ```
   */
  async resume(conversationId: string, body: ResumeConversationRequest = {}, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "resumeConversationV2", actionArgs(conversationId, params, bodyOf(body)), options, AGENT_TRANSIENT));
  }

  /**
   * Hands the conversation back to the agent without writing to the contact now: `operation` becomes `automatic` and
   * the agent replies when the contact writes next, reading `instruction` on that turn (the contact never sees it).
   * Use it to leave the agent a note, such as an answer the team found or a promise made. On a conversation that is
   * already automatic, without an instruction, it changes nothing. A previous reply that is still stopping
   * (`409 AGENT_STOPPING`) is waited for, as in `resume`.
   *
   * ```ts
   * await platic.conversations.wait("conv_123", { instruction: "The refund was approved; confirm it if they ask." });
   * ```
   */
  async wait(conversationId: string, body: WaitConversationRequest = {}, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "waitConversationV2", actionArgs(conversationId, params, bodyOf(body)), options, AGENT_TRANSIENT));
  }

  /**
   * Marks an active conversation as `finished` and stops a reply the agent is writing (`meta.effects.interrupted`).
   * The thread stays open: if the contact writes again, it continues in this conversation (`meta.effects.reusable`).
   * Finishing does not archive, and finishing a finished conversation changes nothing.
   *
   * ```ts
   * await platic.conversations.finish("conv_123");
   * ```
   */
  async finish(conversationId: string, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "finishConversationV2", actionArgs(conversationId, params), options));
  }

  /**
   * Closes the conversation: the agent stops, its memory of this conversation is closed
   * (`meta.effects.memoryCycleClosed`) and the status becomes `archived`. The history stays readable. A conversation
   * with an open case throws `ConflictError` `CASE_OPEN` (with `caseIds`) until the case is closed or declined.
   * Archiving an archived conversation changes nothing.
   *
   * ```ts
   * await platic.conversations.archive("conv_123");
   * ```
   */
  async archive(conversationId: string, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "archiveConversationV2", actionArgs(conversationId, params), options));
  }

  /**
   * Makes a finished or archived conversation `active` again, `supervised` by the team. It never writes to the
   * contact. An archived conversation reopens only on channels that reuse the same thread (team chats, chats created
   * through the API, connected Gmail or Outlook mailboxes), with a new memory cycle (`meta.effects.newMemoryCycle`);
   * elsewhere it throws `ConflictError` `THREAD_CLOSED`, and the contact's next message opens a new conversation.
   * Reopening an active conversation changes nothing.
   *
   * ```ts
   * const { data } = await platic.conversations.reopen("conv_123");
   * console.log(data.status, data.operation); // "active", "supervised"
   * ```
   */
  async reopen(conversationId: string, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "reopenConversationV2", actionArgs(conversationId, params), options));
  }

  /**
   * Makes another active agent of the workspace the main agent of the conversation. It does not move the contact or
   * copy memory. `meta.effects.previousAgentId` is the agent it replaced; setting the current agent changes nothing.
   *
   * ```ts
   * const { meta } = await platic.conversations.setAgent("conv_123", "agent_sales");
   * console.log(meta.effects.previousAgentId);
   * ```
   */
  async setAgent(conversationId: string, agentId: string, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "setConversationAgentV2", actionArgs(conversationId, params, { agentId }), options));
  }

  /**
   * Marks the conversation as spam (`spam: true`, with `blockContact` saying whether the contact is blocked too) or
   * unmarks it (`spam: false`, without `blockContact`), which restores the status it had. Unmarking never unblocks the
   * contact. `meta.effects.contact` says what happened to the contact (`id`, `blocked`, `changed`). Blocking needs
   * write access to contacts.
   *
   * ```ts
   * await platic.conversations.setSpam("conv_123", { spam: true, blockContact: true });
   * ```
   */
  async setSpam(conversationId: string, body: SetConversationSpamRequest, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "setConversationSpamV2", actionArgs(conversationId, params, body), options));
  }

  /**
   * Runs one action (`assignees`, `tags`, `pause`, `finish` or `archive`) on up to 100 conversations, by ID. Each
   * conversation is handled on its own, with the same rules as the single action, and gets its own result: one failing
   * does not stop or undo the others, so the call succeeds with `ok: false` and the `error` for each conversation that
   * failed. A retried call never runs the action twice on any conversation.
   *
   * ```ts
   * const { data } = await platic.conversations.bulk({
   *   action: "tags",
   *   conversationIds: ["conv_1", "conv_2"],
   *   input: { mode: "patch", add: ["vip"] },
   * });
   * for (const result of data.results) {
   *   if (!result.ok) console.warn(result.id, result.error.code);
   * }
   * ```
   */
  async bulk(params: ConversationBulkParams, options: CallOptions = {}): Promise<ConversationBulkResult> {
    const answer = await runAction(this.transport, "bulkConversationActionV2", { body: params }, options);
    const body = answer.body as BulkConversationActionResponse;
    return { data: body.data, meta: body.meta };
  }
}

/** The tags of a conversation. Every tag must already exist in the workspace: these actions never create one. */
export class ConversationTags {
  constructor(private readonly transport: Transport) {}

  /**
   * Sets exactly these tags, up to 20; an empty list removes them all. `meta.effects` has the tags `added` and
   * `removed`. Pass `expectedVersion` so a change made since your last read is not overwritten. A tag the workspace
   * does not have throws `InvalidConfigError` `UNKNOWN_TAG` (with `unknownTags`).
   *
   * ```ts
   * const { data, meta } = await platic.conversations.get("conv_123", { fields: ["tags"] });
   * await platic.conversations.tags.set("conv_123", { tags: [...(data.tags ?? []), "vip"] }, { expectedVersion: meta.resourceVersion });
   * ```
   */
  async set(
    conversationId: string,
    body: ReplaceConversationTagsRequest,
    params: ConversationVersionedActionParams = {},
    options: CallOptions = {},
  ): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "setConversationTagsV2", actionArgs(conversationId, params, body), options));
  }

  /**
   * Adds and removes tags in one step, without sending the whole list. `add` takes tags that exist in the workspace;
   * `remove` also takes a tag the conversation still has after it was deleted from the workspace. Adding a tag it has,
   * or removing one it lacks, changes nothing.
   *
   * ```ts
   * await platic.conversations.tags.update("conv_123", { add: ["vip"], remove: ["new-lead"] });
   * ```
   */
  async update(conversationId: string, body: PatchConversationTagsRequest, params: ConversationActionParams = {}, options: CallOptions = {}): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "patchConversationTagsV2", actionArgs(conversationId, params, body), options));
  }
}

/**
 * The team members a conversation is assigned to, by member ID or email, and whether it is assigned to the whole team
 * (`assignedToTeam`). Only the members added are notified, once.
 */
export class ConversationAssignees {
  constructor(private readonly transport: Transport) {}

  /**
   * Sets exactly these assignees, up to 50; an empty list removes them all. `assignedToTeam` switches the whole team
   * and, left out, does not change. `meta.effects` has `added`, `removed` and `notified`. Pass `expectedVersion` so a
   * change made since your last read is not overwritten. A member who is not active in the workspace throws
   * `InvalidConfigError` `INVALID_ASSIGNEE` (with `invalidAssigneeIds`).
   *
   * ```ts
   * await platic.conversations.assignees.set("conv_123", { assigneeIds: ["ana@example.com"], assignedToTeam: false });
   * ```
   */
  async set(
    conversationId: string,
    body: ReplaceConversationAssigneesRequest,
    params: ConversationVersionedActionParams = {},
    options: CallOptions = {},
  ): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "setConversationAssigneesV2", actionArgs(conversationId, params, body), options));
  }

  /**
   * Adds and removes assignees in one step, and optionally switches `assignedToTeam`. Adding someone already assigned
   * changes nothing and notifies no one.
   *
   * ```ts
   * await platic.conversations.assignees.update("conv_123", { add: ["luis@example.com"], remove: ["ana@example.com"] });
   * ```
   */
  async update(
    conversationId: string,
    body: PatchConversationAssigneesRequest,
    params: ConversationActionParams = {},
    options: CallOptions = {},
  ): Promise<ConversationActionResult> {
    return actionResult(await runAction(this.transport, "patchConversationAssigneesV2", actionArgs(conversationId, params, body), options));
  }
}

/** The conflicts every action waits out: an earlier attempt of the same call is still running. */
const ACTION_TRANSIENT: readonly string[] = ["IDEMPOTENCY_IN_PROGRESS"];
/** `resume` and `wait` also wait out a previous reply of the agent that is still stopping. */
const AGENT_TRANSIENT: readonly string[] = [...ACTION_TRANSIENT, "AGENT_STOPPING"];

/** The path, projection, version and body of an action on one conversation. */
function actionArgs<Op extends ConversationOperationId>(conversationId: string, params: ConversationVersionedActionParams, body?: CallArgs<Op>["body"]): CallArgs<Op> {
  return {
    params: { conversationId },
    query: { fields: csv(params.fields), include: csv(params.include) },
    // Forwarded whenever it is set: an action that takes no version refuses it before anything is sent.
    ...(params.expectedVersion !== undefined && params.expectedVersion !== null ? { expectedVersion: params.expectedVersion } : {}),
    ...(body !== undefined ? { body } : {}),
  };
}

/** An optional body, left out when it carries nothing. */
const bodyOf = <T extends object>(body: T): T | undefined => (Object.values(body).some((value) => value !== undefined) ? body : undefined);

/**
 * Sends one action with a single retry key, kept for every attempt: the transport's own retries (network failures,
 * timeouts, 503) and the short-lived conflicts in `transient`, which are asked again after a backoff, up to
 * `maxRetries` times. A repeat therefore returns the first outcome instead of acting twice.
 */
async function runAction<Op extends ConversationOperationId>(
  transport: Transport,
  operationId: Op,
  args: CallArgs<Op>,
  options: CallOptions,
  transient: readonly string[] = ACTION_TRANSIENT,
): Promise<CallResult<Op>> {
  const key = transport.newKey();
  const retries = transport.retriesOf(options);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await transport.call(operationId, { ...args, key }, options);
    } catch (error) {
      if (!(error instanceof ConflictError) || !transient.includes(error.code) || attempt > retries) throw error;
      const delay = transport.backoff(attempt, error.retryAfterMs);
      if (delay === null) throw error;
      await transport.wait(delay, options.signal, error.request);
    }
  }
}

/** The conversation after an action, with `included` (when asked for) and `meta`. */
function actionResult(answer: { body: unknown }): ConversationActionResult {
  const body = answer.body as ConversationActionResponse;
  return { data: body.data, meta: body.meta, ...(body.included ? { included: body.included } : {}) };
}
