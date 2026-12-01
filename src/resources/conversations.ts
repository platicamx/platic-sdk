import type {
  Conversation,
  ConversationPause,
  ConversationResume,
  ConversationSummary,
  ConversationUpdate,
  ListConversationsParams,
  ResumeConversationParams,
  UpdateConversationParams,
} from "../core/conversations-contract.js";
import { ConflictError } from "../core/errors.js";
import type { CallOptions, Transport } from "../core/http.js";
import { paginate, type Page } from "../core/pagination.js";
import { firstOfWorkspaces, joinWorkspaces, notFound, pathOf, tokenOf } from "./groups.js";

/** Options of `conversations.get` and `conversations.update`. */
export interface ConversationLookup {
  /**
   * Narrows the lookup to this channel when the id is not a document id but the contact on the channel (a phone number
   * on WhatsApp), which several conversations may share.
   */
  channelId?: string;
}

/** `resume` right after `pause`: how many more times it asks while the stopped answer finishes, and how long it waits. */
const AGENT_STOPPING_RETRIES = 2;
const AGENT_STOPPING_WAIT_MS = 1_000;

/**
 * `/v1/conversations`: the workspace's conversations on every channel, with their history. Your application's own
 * chats with an agent are also at `platic.chat`; comment threads are at `platic.posts`.
 */
export class Conversations {
  constructor(private readonly transport: Transport) {}

  /**
   * One page of conversations without their messages, most recently updated first, each with its `workspaceId`. The
   * API answers grouped by workspace; `list` joins them.
   */
  async list(params: ListConversationsParams = {}, options: CallOptions = {}): Promise<Page<ConversationSummary>> {
    const query = {
      limit: params.limit,
      pageToken: params.pageToken,
      channelId: params.channelId,
      platform: params.platform,
      clientId: params.clientId,
      agentId: params.agentId,
      sortBy: params.sortBy,
      sortDirection: params.sortDirection,
      kind: params.kind,
      tags: params.tags?.join(","),
      dateFilter: params.dateFilter ? JSON.stringify(params.dateFilter) : undefined,
      escalationId: typeof params.escalationId === "string" ? params.escalationId : params.escalationId?.join(","),
      caseStatus: params.caseStatus,
    };
    const answer = await this.transport.call("listConversations", { query }, options);
    const at = { operation: "listConversations" as const, path: pathOf("listConversations"), status: answer.status, attempts: answer.attempts };
    return { data: joinWorkspaces<ConversationSummary>(answer.data, "conversations", at), nextPageToken: tokenOf(answer.data) };
  }

  /** Every conversation, page after page. */
  iterate(params: Omit<ListConversationsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<ConversationSummary, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /**
   * A conversation with its whole history, oldest message first, by its document `id`. An id that is not a document id
   * is looked up as the contact on the channel and returns the first conversation found; narrow it with `channelId`.
   * The API answers 200 with nothing when there is no such conversation: `get` throws `NotFoundError` (`NOT_FOUND`,
   * with that 200 as `status`).
   */
  async get(conversationId: string, lookup: ConversationLookup = {}, options: CallOptions = {}): Promise<Conversation> {
    const answer = await this.transport.call("getConversation", { params: { conversationId }, query: { channelId: lookup.channelId } }, options);
    const at = { operation: "getConversation" as const, path: pathOf("getConversation", { conversationId }), status: answer.status, attempts: answer.attempts };
    return firstOfWorkspaces<Conversation>(answer.data, "conversations", at, () => notFound(at, `no conversation ${conversationId}`));
  }

  /**
   * Changes who is in charge (`owners`, replaced) or the status; `spam` also blocks the contact. An id that is not a
   * document id changes every conversation of that contact on the channel: `ids` lists them.
   */
  async update(conversationId: string, changes: UpdateConversationParams, lookup: ConversationLookup = {}, options: CallOptions = {}): Promise<ConversationUpdate> {
    return this.transport.data("updateConversation", { params: { conversationId }, query: { channelId: lookup.channelId }, body: changes }, options);
  }

  /**
   * Pauses the agent in this conversation: a person takes it (`operation: "supervised"`) and, if the agent is answering
   * right now, that answer stops before it sends anything else. What the contact writes in the meantime stays in the
   * history, and the agent does not answer until `resume`. Safe to repeat: `changed` says whether this call paused it
   * and `interrupted` whether it stopped an answer. By document `id` only.
   */
  async pause(conversationId: string, options: CallOptions = {}): Promise<ConversationPause> {
    return this.transport.data("pauseConversation", { params: { conversationId } }, options);
  }

  /**
   * Hands a paused conversation back to the agent (`operation: "automatic"`). It answers right away only with
   * `reply: true` or an `instruction`; otherwise it waits for the contact's next message. Only the call that changes
   * the mode wakes the agent, so repeating it never makes two answers.
   *
   * Right after `pause`, the stopped answer can still be on its way out: the API waits up to 5 s and then answers
   * `409 AGENT_STOPPING`, which `resume` asks again for by itself (twice, a second apart). The other conflicts are
   * thrown as `ConflictError`: `CASE_OPEN` (resolve or decline the conversation's open cases first),
   * `NO_ACTIVE_AGENT` and `CONVERSATION_CLOSED`.
   */
  async resume(conversationId: string, params: ResumeConversationParams = {}, options: CallOptions = {}): Promise<ConversationResume> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.transport.data("resumeConversation", { params: { conversationId }, body: params }, options);
      } catch (error) {
        if (!(error instanceof ConflictError) || error.code !== "AGENT_STOPPING" || attempt > AGENT_STOPPING_RETRIES) throw error;
        await this.transport.wait(AGENT_STOPPING_WAIT_MS, options.signal, {
          operation: "resumeConversation",
          method: "POST",
          path: pathOf("resumeConversation", { conversationId }),
          attempts: attempt,
        });
      }
    }
  }
}
