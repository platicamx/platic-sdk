/*
 * Types of `/v1/messages`, `/v1/messages/email` and `/v1/messages/scheduled`, written by hand from the API's route
 * handlers and its contract for email: the routes have no OpenAPI yet. Sending a message and the list of scheduled
 * messages answer without the envelope; sending an email and reading, moving or cancelling a scheduled message answer
 * `{ status, data }`. Fields the API adds later reach you at runtime even when they are not typed here.
 */

/** Contact fields saved with a message: the contact is created when it does not exist, updated when it does. */
export interface MessageClient {
  name?: string;
  firstname?: string;
  lastname?: string;
  /** `YYYY-MM-DD`. */
  birthdate?: string;
  email?: string;
  gender?: string;
  company?: string;
  country?: string;
  state?: string;
  city?: string;
  address?: string;
  postalCode?: string;
  /** Values by custom field id. */
  customFields?: Record<string, unknown>;
  /** Emails of the users in charge. */
  owners?: string[];
}

/**
 * When the message goes out: now (neither), after `delay` milliseconds (3 000 to 86 400 000) or at `scheduleTime` (ISO
 * 8601, in the future and at most 30 days ahead; without an offset it is read as UTC-6, Mexico City). Not both.
 */
export interface MessageSchedule {
  delay?: number;
  scheduleTime?: string;
}

/** A file to attach to an email: an `https` URL Platic downloads, and the name it carries (default: from the URL). */
export interface EmailAttachmentInput {
  url: string;
  filename?: string;
}

/**
 * `content` of `messages.send` with `type: "email"`: a reply in the contact's latest email thread on that mailbox (the
 * open one with the latest activity, else the latest one). `messages.sendEmail` does the same and more: it starts
 * threads and replies in the thread you choose.
 */
export interface EmailMessageContent {
  email: {
    /** Default: the thread's subject. */
    subject?: string;
    /** At least one of the two. */
    content: { text?: string; html?: string };
    /** Up to 10. */
    attachments?: EmailAttachmentInput[];
  };
}

/** What `messages.send` sends: a message written by the team, on a channel, to a contact. */
export interface SendMessageParams extends MessageSchedule {
  /**
   * The channel, with its prefix, as conversations carry it: `wb-…` (WhatsApp), `fb-…` (Messenger), `ig-…`
   * (Instagram), `wc-…` (web chat) or an email channel (`email…`, `em-<address>`).
   */
  channelId: string;
  /**
   * Who on that channel: the phone number on WhatsApp; the conversation's `conversationId` on Instagram, Messenger and
   * web chat; `chat_…` for an API chat. On an email channel, the conversation's document id, the contact's id or the
   * contact's email (then the contact's latest thread on that mailbox).
   */
  conversationId: string;
  /** Default `text`. `instruction` sends no message: it tells the agent what to do (`content: { text, mode }`). */
  type?: "text" | "image" | "video" | "file" | "audio" | "interactive" | "email" | "instruction";
  /**
   * The text, or the object of a media, interactive, email (`EmailMessageContent`) or instruction message. To start an
   * email thread, or choose the thread, use `messages.sendEmail`.
   */
  content: string | EmailMessageContent | Record<string, unknown>;
  client?: MessageClient;
  /** Counts the message toward this campaign. */
  campaignId?: string;
}

/** A dynamic button of a template: the value of its variable. Indices are unique. */
export interface TemplateButtonValue {
  type?: string;
  sub_type?: "url" | "phone_number" | "quick_reply" | "otp";
  /** Position of the button in the template, from 0. */
  index: number;
  parameters: Array<{ type: "text"; text: string }>;
}

/** The template of `messages.sendTemplate`: `api_example` of `templates.get` is a ready one. */
export interface TemplateMessage {
  name: string;
  /**
   * The language version to send, such as `es_MX` (`es-MX` and `es_mx` are read as `es_MX`). Without it, the only
   * one, or an `APPROVED` one before any other, then the lowest language code. A name without that version is
   * `NotFoundError` `TEMPLATE_NOT_FOUND` with `details.languages`.
   */
  language?: string;
  /** The header's media, when the template has one. */
  type?: "image" | "video" | "document";
  /** URL of the header's media. */
  file?: string;
  /** Values of the body's variables, in order. */
  params?: string[];
  /** Up to 3. */
  buttons?: TemplateButtonValue[];
  /** Meta's components, for what the fields above do not cover. */
  components?: Array<{
    type: string;
    parameters?: Array<{ type: string; video?: { url: string }; image?: { url: string }; document?: { url: string } }>;
  }>;
}

/** What `messages.sendTemplate` sends: a WhatsApp template, which may open a conversation outside the 24-hour window. */
export interface SendTemplateMessageParams extends MessageSchedule {
  /** Not used in this mode: to send in an existing conversation, see `SendTemplateToConversationParams`. */
  conversation?: undefined;
  channelId: string;
  /** The contact's phone number. */
  conversationId: string;
  template: TemplateMessage;
  /** The agent that answers when the contact replies; null leaves the channel's. */
  responderAgentId?: string | null;
  client?: MessageClient;
  campaignId?: string;
}

/**
 * `messages.sendTemplate` in a conversation that already exists, as the inbox's template button sends it: the channel,
 * the phone and the contact come from the conversation, it keeps the conversation's agent and goes out now. A finished
 * conversation sends it in the contact's active one on that channel, or opens a new one (`newConversation`). Only
 * WhatsApp conversations (`TEMPLATE_CHANNEL_UNSUPPORTED`); one marked as spam is `CONVERSATION_SPAM`.
 */
export interface SendTemplateToConversationParams {
  /** The conversation's document id (`id` of `conversations.list`). */
  conversation: string;
  /** Optional; when sent, it must be the conversation's (`CONVERSATION_MISMATCH`). */
  channelId?: string;
  /** Optional, the contact's phone; when sent, it must be the conversation's (`CONVERSATION_MISMATCH`). */
  conversationId?: string;
  template: TemplateMessage;
  /** Not accepted with `conversation`: the conversation keeps its agent. */
  responderAgentId?: undefined;
  /** Not accepted with `conversation`. */
  client?: undefined;
  /** Not accepted with `conversation`: it is not a campaign send. */
  campaignId?: undefined;
  /** Not accepted with `conversation`: it goes out now. */
  delay?: undefined;
  /** Not accepted with `conversation`: it goes out now. */
  scheduleTime?: undefined;
}

/** The email itself: at least one of `text` and `html`. With only one, Platic writes the other from it. */
export type EmailBody = { text: string; html?: string } | { html: string; text?: string };

/** Fields of `messages.sendEmail` in both modes. */
interface SendEmailCommon extends MessageSchedule {
  /**
   * The workspace's mailbox, `em-<address>` such as `em-sales@example.com`: a Gmail or Outlook account or a mailbox on
   * the workspace's own domain. Another channel is `EMAIL_CHANNEL_REQUIRED`.
   */
  channelId: string;
  /** Up to 10 files. */
  attachments?: EmailAttachmentInput[];
  /** Contact fields, saved like those of `messages.send`: the contact is created when it does not exist, updated when it does. */
  client?: MessageClient;
}

/** `messages.sendEmail` that starts a new thread: a new conversation with the contact. */
export interface StartEmailParams extends SendEmailCommon {
  conversationId?: undefined;
  /** The contact's email address, or the contact's id. A new address creates the contact (with `client`'s fields). */
  to: string;
  /** Sent as it is, without `Re:`. */
  subject: string;
  /**
   * The agent that answers when the contact replies (the conversation is `automatic`). Without it the conversation is
   * `supervised` and no agent answers (also with `null`). An agent that does not exist or is not active is
   * `AGENT_UNAVAILABLE`.
   */
  agentId?: string | null;
}

/** `messages.sendEmail` that replies in a thread: the conversation the thread is. */
export interface ReplyEmailParams extends SendEmailCommon {
  /** The conversation's document id (`id` of `conversations.list`). Not on this channel, or missing: `EMAIL_CONVERSATION_NOT_FOUND`. */
  conversationId: string;
  /** Ignored by the API in a reply: the thread decides who receives it. */
  to?: undefined;
  /** Ignored by the API in a reply: the thread keeps its subject. */
  subject?: undefined;
  /** Ignored by the API in a reply: the conversation keeps its agent. */
  agentId?: undefined;
}

/**
 * What `messages.sendEmail` sends: without `conversationId` it starts a thread (`to` and `subject` required); with it,
 * it replies in that thread.
 */
export type SendEmailParams = (StartEmailParams | ReplyEmailParams) & EmailBody;

/**
 * `messages.sendEmail`. A scheduled start (`delay`, `scheduleTime`) creates its conversation when it goes out, so
 * `conversationId` is null until then; manage it with `messages.scheduled`.
 */
export interface SentEmail {
  /** The conversation of the thread; null for a start that is scheduled. */
  conversationId: string | null;
  messageId: string;
  /** The contact; null when Platic does not know it yet (a scheduled start). */
  clientId: string | null;
  /** True when it started a thread, false when it replied in one. */
  threadStarted: boolean;
  /** True for `delay` or `scheduleTime` (HTTP 202). */
  scheduled: boolean;
  /** As in `messages.send`: `sent`, `delayed` or `scheduled`. */
  status?: SentMessage["status"];
  /** Always `email`. */
  kind?: "email";
  timestamp?: string;
  /** When it goes out, for a delayed or scheduled email. */
  executeAt?: string;
  delayMs?: number;
  scheduledTime?: string;
}

/**
 * `messages.send` and `messages.sendTemplate`: `sent`, `queued` (a template waiting for its turn), `delayed` or
 * `scheduled`. The last three are HTTP 202; manage them with `messages.scheduled`.
 */
export interface SentMessage {
  messageId: string;
  kind: "service" | "template";
  status: "sent" | "queued" | "delayed" | "scheduled";
  timestamp: string;
  /** When it goes out, for a delayed or scheduled message. */
  executeAt?: string;
  delayMs?: number;
  scheduledTime?: string;
  /**
   * `messages.sendTemplate`: the conversation the template went to. With `conversation` it is not the one sent when that
   * one was finished: then it is the contact's active one on the channel, or a new one. Null while a send to a phone is
   * queued, delayed or scheduled (the conversation is chosen when it goes out).
   */
  conversationId?: string | null;
  /** `messages.sendTemplate`: true when the template opened a new conversation; null when `conversationId` is. */
  newConversation?: boolean | null;
}

/** Where a scheduled message is. `creating`, `delayed`, `scheduled` and `processing` are pending. */
export type ScheduledMessageStatus = "creating" | "delayed" | "scheduled" | "processing" | "sent" | "cancelled" | "failed";

/** A message waiting to go out, or one that went out, was cancelled or failed. */
export interface ScheduledMessage {
  messageId: string;
  kind: "service" | "template";
  status: ScheduledMessageStatus;
  channelId: string | null;
  conversationId: string | null;
  campaignId: string | null;
  messageType: string | null;
  templateName: string | null;
  /** The first 240 characters. */
  preview: string | null;
  phoneNumber: string | null;
  name: string | null;
  executeAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  cancelledAt: string | null;
  sentAt: string | null;
  failedAt: string | null;
  error: string | null;
  /** Whether `reschedule` can move it. */
  reschedulable: boolean;
}

/** Filters and page of `messages.scheduled.list`. */
export interface ListScheduledMessagesParams {
  /** Default: the pending ones (`creating`, `delayed`, `scheduled`, `processing`). */
  status?: readonly ScheduledMessageStatus[];
  kind?: "service" | "template";
  campaignId?: string;
  /** Going out from this moment (ISO 8601). */
  from?: string;
  /** Going out until this moment (ISO 8601). */
  to?: string;
  /** 1 to 200 (default 50). */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same filters, from a client with the same `workspace` option (else 400). */
  pageToken?: string;
}

/** `messages.scheduled.reschedule`: exactly one. */
export type RescheduleMessageParams = { scheduleTime: string; delay?: never } | { delay: number; scheduleTime?: never };
