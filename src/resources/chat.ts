import type { Chat, ChatList, ChatSummary, ChatTurn, CompletedChatTurn, ListChatsParams, ScheduledChatTurn, SendChatParams, SendChatRequest } from "../core/chat-contract.js";
import { PlaticUsageError } from "../core/errors.js";
import type { CallOptions, Transport } from "../core/http.js";
import { paginate } from "../core/pagination.js";

/**
 * `/v1/chat`: your application talks to an agent as one of your clients. A turn waits for the agent's answer (there
 * is no streaming), or runs later with `delay` or `scheduleAt`. Finishing a chat, its owners and tags belong to the
 * conversations endpoints.
 */
export class Chats {
  constructor(private readonly transport: Transport) {}

  /**
   * Starts a chat (`agentId`) or sends the next turn of one (`conversationId`), with `message`, `attachments` or both.
   * Without `delay` or `scheduleAt` the agent answers within the call (`status: "completed"`, its replies in
   * `messages`); with one of them the turn is accepted for later (`status: "scheduled"`, no replies yet).
   *
   * Sent once, never retried: the API takes nothing that would keep a repeat from making the agent answer twice.
   * After a timeout or a 502 or 504 (`error.details.conversationId` names the chat), read the chat with `get` before
   * sending the turn again. The call waits at least 550 000 ms (the client's `timeoutMs` if longer), since a turn with
   * tools can take minutes; `options.timeoutMs` sets it for one call. A chat busy with another turn answers 409
   * (`ConflictError`), and so does a blocked contact, with `details.code` `CONTACT_BLOCKED`: the agent does not answer
   * it, so unblock the contact instead of trying again. A workspace without credit or with a pending payment answers
   * 402 (`PAYMENT_REQUIRED`).
   */
  send(params: SendChatParams & { delay?: undefined; scheduleAt?: undefined }, options?: CallOptions): Promise<CompletedChatTurn>;
  send(params: SendChatParams & ({ delay: number } | { scheduleAt: string | Date }), options?: CallOptions): Promise<ScheduledChatTurn>;
  send(params: SendChatParams, options?: CallOptions): Promise<ChatTurn>;
  async send(params: SendChatParams, options: CallOptions = {}): Promise<ChatTurn> {
    if (typeof params !== "object" || params === null) {
      throw new PlaticUsageError("chat.send needs { agentId, message } to start a chat or { conversationId, message } to continue one");
    }
    const { scheduleAt, ...rest } = params;
    const body: SendChatRequest = scheduleAt === undefined ? rest : { ...rest, scheduleAt: isoOf(scheduleAt) };
    return this.transport.data("sendChat", { body }, options);
  }

  /**
   * One page of the chats started through this API in the workspace (by any key), most recently updated first,
   * without their messages, in `data`. `limit` is 1 to 200 (default 50). `nextPageToken` brings the next page as
   * `pageToken`, with the same filters; it is `null` on the last page.
   */
  async list(params: ListChatsParams = {}, options: CallOptions = {}): Promise<ChatList> {
    const { clientId, agentId, limit, pageToken } = params;
    return this.transport.page("listChats", { query: { clientId, agentId, limit, pageToken } }, options);
  }

  /**
   * Every chat, page after page. The list is ordered by last update, so a chat started or updated during the walk
   * jumps to the front: it may be missed, and no chat comes twice.
   */
  iterate(params: Omit<ListChatsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<ChatSummary, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /**
   * A chat with its whole history, oldest message first. `chatId` is its `id`; its `conversationId` (`chat_…`) works
   * too. A scheduled turn that starts a chat answers 404 until it has run.
   */
  async get(chatId: string, options: CallOptions = {}): Promise<Chat> {
    return this.transport.data("getChat", { params: { chatId } }, options);
  }
}

function isoOf(value: string | Date): string {
  if (!(value instanceof Date)) return value;
  if (Number.isNaN(value.getTime())) throw new PlaticUsageError("scheduleAt is an invalid Date");
  return value.toISOString();
}
