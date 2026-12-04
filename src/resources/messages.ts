import type { CallOptions, Transport } from "../core/http.js";
import type {
  ListScheduledMessagesParams,
  RescheduleMessageParams,
  ScheduledMessage,
  SendEmailParams,
  SendMessageParams,
  SendTemplateMessageParams,
  SendTemplateToConversationParams,
  SentEmail,
  SentMessage,
} from "../core/messages-contract.js";
import { paginate, type Page } from "../core/pagination.js";

/**
 * `/v1/messages`: messages the team sends on a channel to a contact, now or later. To talk to an agent as one of your
 * clients, use `platic.chat`.
 */
export class Messages {
  /** Messages waiting to go out: list, read, move, cancel. */
  readonly scheduled: ScheduledMessages;

  constructor(private readonly transport: Transport) {
    this.scheduled = new ScheduledMessages(transport);
  }

  /**
   * Sends a message on the channel to the contact, now or later (`delay`, `scheduleTime`). On WhatsApp, Instagram and
   * Messenger only within 24 hours of the contact's last message (`InvalidConfigError` `SERVICE_WINDOW_CLOSED`
   * otherwise: send a template); `ConflictError` `CONTACT_BLOCKED` for a blocked contact. Other refusals have their own
   * code: `NotFoundError` `CONVERSATION_NOT_FOUND`, `CHANNEL_NOT_FOUND`, `InvalidConfigError`
   * `CONVERSATION_PHONE_MISSING` or `UNSUPPORTED_MESSAGE_TYPE`, `ConflictError` `MULTIPLE_CONVERSATIONS_MATCH` or
   * `CHANNEL_MISMATCH`, `InvalidRequestError` `INVALID_SCHEDULE` (a `delay` out of range, or a `scheduleTime` that is
   * invalid, past or over 30 days ahead; `error.issues` says which) or `INVALID_PHONE_NUMBER`. On an email channel it only replies, in the contact's
   * latest thread (`type: "email"`, `EmailMessageContent`); on a mailbox of the workspace's own domain, `text` and media
   * go out as an email too. `sendEmail` starts threads and picks the thread. Sent once, never retried: after a timeout
   * or a lost answer it may have gone out.
   */
  async send(params: SendMessageParams, options: CallOptions = {}): Promise<SentMessage> {
    return this.transport.data("sendMessage", { body: params }, options);
  }

  /**
   * Sends a WhatsApp template, which may open a conversation outside the 24-hour window: `api_example` of
   * `templates.get` is a ready `template`, and `template.language` picks the language version. A version Meta would
   * not deliver (`PENDING`, `REJECTED`, `PAUSED`…) is `InvalidRequestError` `TEMPLATE_NOT_APPROVED` with
   * `details.status`, `details.name` and `details.language`; a name without that version, `NotFoundError`
   * `TEMPLATE_NOT_FOUND`. Sent once, never retried: after a timeout or a lost answer it may have gone out.
   *
   * With `conversation` (a conversation's document id) it goes in that conversation, as the inbox's template button
   * sends it: the channel, the phone and the contact come from the conversation, it keeps its agent and goes out now
   * (no `responderAgentId`, `client`, `campaignId`, `delay` or `scheduleTime`). The answer's `conversationId` says where
   * it went: a finished conversation sends it in the contact's active one on that channel, or opens a new one
   * (`newConversation: true`). A `channelId` or `conversationId` that is not the conversation's is
   * `InvalidRequestError` `CONVERSATION_MISMATCH` (400, with `issues`: send only `conversation`). A conversation that
   * is not WhatsApp is `InvalidConfigError` `TEMPLATE_CHANNEL_UNSUPPORTED` (422), one whose contact has no phone number
   * `CONVERSATION_NO_PHONE` (422), and a comment post `POST_CONVERSATION` (422). One marked as spam is `ConflictError`
   * `CONVERSATION_SPAM` (409): take it out of spam first. One the credential cannot see is `NotFoundError`
   * `CONVERSATION_NOT_FOUND`, and one it can only read is `PermissionDeniedError`. So is `CONVERSATION_NOT_WRITABLE`
   * (403): the conversation is finished and the contact's active conversation on that channel belongs to someone else
   * (`details.conversationId`). Sent to a phone, a contact whose conversation on that channel belongs to someone else
   * is `PermissionDeniedError` `CONVERSATION_NOT_WRITABLE` too.
   */
  async sendTemplate(params: SendTemplateMessageParams | SendTemplateToConversationParams, options: CallOptions = {}): Promise<SentMessage> {
    return this.transport.data("sendTemplateMessage", { body: params }, options);
  }

  /**
   * Sends an email from one of the workspace's mailboxes (`em-<address>`: a Gmail or Outlook account, or a mailbox on
   * the workspace's own domain), now or later (`delay`, `scheduleTime`). At least one of `text` and `html`; up to 10
   * `attachments` (`https` URLs); no cc or bcc.
   *
   * Without `conversationId` it starts a new thread, a new conversation (`threadStarted: true`): `to` (an address or a
   * contact id; a new address creates the contact) and `subject` are required, and with `agentId` that agent answers
   * when the contact replies. With `conversationId` (the conversation's document id) it replies in that thread; `to`,
   * `subject` and `agentId` do not apply.
   *
   * ```ts
   * // Start a thread: a new conversation
   * const started = await platic.messages.sendEmail({
   *   channelId: "em-sales@example.com",
   *   to: "ana@example.com",
   *   subject: "Your quote",
   *   text: "Hi Ana, here is your quote.",
   *   attachments: [{ url: "https://example.com/quote.pdf" }],
   * });
   *
   * // Reply in a thread: the conversation's document id, such as `started.conversationId`
   * await platic.messages.sendEmail({ channelId: "em-sales@example.com", conversationId: "conv_123", text: "Did you get a chance to look?" });
   * ```
   *
   * `InvalidRequestError` `EMAIL_CHANNEL_REQUIRED` for a channel that is not a mailbox, or `INVALID_RECIPIENT`;
   * `ConflictError` `EMAIL_CHANNEL_UNAVAILABLE` (mailbox disconnected or paused), `AGENT_UNAVAILABLE` or
   * `CONTACT_UNAVAILABLE` (blocked or deleted contact); `NotFoundError` `EMAIL_CONVERSATION_NOT_FOUND`. Sent once,
   * never retried: after a timeout or a lost answer it may have gone out (the API does not send the same start twice
   * within 60 seconds, and answers the conversation it already made).
   */
  async sendEmail(params: SendEmailParams, options: CallOptions = {}): Promise<SentEmail> {
    return this.transport.data("sendEmail", { body: params }, options);
  }
}

/** `/v1/messages/scheduled`: the messages sent with `delay` or `scheduleTime`, and campaign sends, of the workspace. */
export class ScheduledMessages {
  constructor(private readonly transport: Transport) {}

  /** One page, by the moment they go out. Without `status`, the pending ones. */
  async list(params: ListScheduledMessagesParams = {}, options: CallOptions = {}): Promise<Page<ScheduledMessage>> {
    const query = {
      status: params.status?.join(","),
      kind: params.kind,
      campaignId: params.campaignId,
      from: params.from,
      to: params.to,
      limit: params.limit,
      pageToken: params.pageToken,
    };
    const answer = await this.transport.data("listScheduledMessages", { query }, options);
    return { data: answer.messages, nextPageToken: answer.nextPageToken || null };
  }

  /** Every one, page after page. */
  iterate(params: Omit<ListScheduledMessagesParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<ScheduledMessage, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /** One message. `NotFoundError` `SCHEDULED_MESSAGE_NOT_FOUND` when the workspace has none with that id. */
  async get(messageId: string, options: CallOptions = {}): Promise<ScheduledMessage> {
    return this.transport.data("getScheduledMessage", { params: { messageId } }, options);
  }

  /**
   * Moves a pending message to `scheduleTime` or to `delay` milliseconds from now. `InvalidRequestError`
   * `INVALID_SCHEDULE` for a `scheduleTime` that is invalid, past or over 30 days ahead. `ConflictError` when it can no
   * longer move (`SCHEDULE_NOT_RESCHEDULABLE`, with `error.details.status`; `reschedulable` says so beforehand), when it
   * came from the old scheduler (`LEGACY_SCHEDULE_NOT_RESCHEDULABLE`: cancel it and send it again) or when it changed
   * meanwhile (`SCHEDULE_VERSION_CONFLICT`: read it and try again).
   */
  async reschedule(messageId: string, when: RescheduleMessageParams, options: CallOptions = {}): Promise<ScheduledMessage> {
    return this.transport.data("rescheduleMessage", { params: { messageId }, body: when }, options);
  }

  /**
   * Cancels a pending message and returns it, `cancelled`; cancelling a cancelled one answers the same, so it is
   * repeated after a failure. `ConflictError` `SCHEDULE_NOT_CANCELLABLE` (`error.details.status`) once it is going out,
   * sent or failed; `LEGACY_TASK_ALREADY_DISPATCHED` for an old-scheduler message that already left the queue.
   */
  async cancel(messageId: string, options: CallOptions = {}): Promise<ScheduledMessage> {
    return this.transport.data("cancelScheduledMessage", { params: { messageId } }, options);
  }
}
