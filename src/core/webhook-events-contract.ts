import type { MessageAttachment, MessageSender } from "../generated/conversations.js";
import type { CaseWebhookPayload } from "../generated/support.js";
import type { ConversationEmail, EmailBlock } from "./email-contract.js";

/*
 * What Platic sends to a webhook's URL: the event envelope and the `data` of each documented event. Written from the
 * webhooks documentation (https://docs.platic.ai, "Webhooks": delivery and signatures, payloads, WhatsApp Flows) and
 * the publisher that builds the envelope; only documented fields are typed. Fields the documentation marks as
 * nullable are nullable here. Platic may add events and fields: handle an unknown `event` without failing.
 */

/** `data.client` of conversation, message, comment, referral and flow events: a short summary of the contact. */
export interface WebhookClientSummary {
  id: string;
  phoneNumber: string | null;
  creationDate: string | null;
  lastUpdate: string | null;
  name: string | null;
  firstname: string | null;
  email: string | null;
}

/** `data.conversation` of conversation and message events. */
export interface WebhookConversation {
  /** The conversation's canonical id. */
  id: string | null;
  /** The chat thread's id; it does not identify the contact. */
  conversationId: string | null;
  /** `false` only on WhatsApp, Instagram and Messenger, outside the window that follows the contact's last message. */
  canSendDirectMessage: boolean;
  workspaceId: string | null;
  channelId: string | null;
  contactName: string | null;
  phoneNumber: string | null;
  topic: string;
  /** `whatsapp`, `instagram`, `messenger`, `email`, `sms`… */
  platform: string | null;
  /** Subject, mailbox, provider and the contact's address, when `platform` is `email`; null otherwise. */
  email: ConversationEmail | null;
  /** Assigned owners, by email. */
  owners: string[];
  tags: string[];
  creationDate: string | null;
  lastUpdate: string | null;
  /** `open`, `pending`, `finished`, `blocked`, `spam` or `expired`. */
  status: string | null;
  /** `automatic` (the agent answers) or `manual` (a person does). */
  operation: string | null;
  messageCount: number;
  /** Only in `conversation.*` events: its messages, each as `data.message` of message events. */
  messages?: WebhookMessage[];
}

/**
 * `contentType` of a webhook message, as Platic stored it (unlike V2, which reads `file` as `document`). `tool_call` is
 * an agent's call to its tools (`internal: true`, empty `content`). New kinds may come: handle an unknown one.
 */
export type WebhookMessageContentType =
  "text" | "image" | "video" | "audio" | "file" | "document" | "sticker" | "location" | "multimedia" | "template" | "interactive" | "email" | "tool_call" | (string & {});

/**
 * `role` of a webhook message: `user` (the contact) or `assistant` (the brand: an agent or a person of the team). Any
 * other (`tool`, `event`, `system`…) is internal to Platic.
 */
export type WebhookMessageRole = "user" | "assistant" | "tool" | "event" | "system" | (string & {});

/**
 * `data.message` of message events. To forward a conversation to another channel, skip the messages
 * `isInternalMessage` says are internal and send the files of `messageAttachments`.
 */
export interface WebhookMessage {
  id: string | null;
  /**
   * Plain text of the message; on an email, its text (the rest is in `email`); a file's caption, or `""` when it has
   * none. Always `""` on a `tool_call`.
   */
  content: string;
  /** Subject, addresses, headers, text, HTML and files of an email; null on any other message. */
  email: EmailBlock | null;
  contentBlocks: unknown[];
  /** `text` by default. */
  contentType: WebhookMessageContentType;
  creationDate: string | null;
  /** Always normalized to `incoming` or `outgoing`. */
  direction: "incoming" | "outgoing" | (string & {}) | null;
  /** The message's files as stored: each item a URL (text) or an object with one. Prefer `attachments`. */
  files: unknown[];
  /** The message's images as stored: each item a URL (text) or an object with one. Prefer `attachments`. */
  images: unknown[];
  /**
   * Every file of the message, each once, with the same shape as in V2 conversations; `[]` when it has none. Absent
   * from servers before this field: `messageAttachments` reads `files` and `images` then.
   */
  attachments?: MessageAttachment[];
  /**
   * Who wrote it, as in V2 conversations: the `contact`, an `agent`, a `member` of the team (`id` is the user's id) or
   * the `brand` when the author was not recorded. Absent from servers before this field.
   */
  sender?: MessageSender;
  /**
   * `true` when the message is not part of the conversation the contact sees: tool calls, events, system notes,
   * scheduled-message records. Skip these when forwarding messages to a contact. Absent from servers before this
   * field: `isInternalMessage` decides by `role` and `contentType` then.
   */
  internal?: boolean;
  /** The author; `id` is the operator's email when a person sent it. */
  owner: { id: string } | null;
  lastUpdate: string | null;
  role: WebhookMessageRole | null;
  /** `received`, `sent`, `delivered`, `read`, `failed`… */
  status: string | null;
}

/** `data.post` of comment events. `id` is the `postId` of `platic.posts`. */
export interface WebhookPost {
  id: string | null;
  externalId: string | null;
  platform: string | null;
  channelId: string | null;
  title: string | null;
  permalink: string | null;
  contactName: string | null;
}

/** `data.thread` of comment events. `id` is the `threadId` of `platic.posts.threads`. */
export interface WebhookCommentThread {
  id: string | null;
  status: string | null;
  needsReply: boolean;
  commentCount: number;
  topic: string | null;
  tags: string[];
}

/** One attachment of a comment. */
export interface WebhookCommentAttachment {
  id?: string | null;
  /** `image`, `video`, `link` or `unsupported`. */
  type?: string;
  status?: string;
  url?: string | null;
  mime?: string | null;
  title?: string | null;
  bytes?: number | null;
}

/** `data.comment` of comment events. `id` is the `commentId` of `platic.posts.comments`. */
export interface WebhookComment {
  id: string | null;
  /** The post's id on the platform (`post.externalId`). */
  postId: string | null;
  parentCommentId: string | null;
  rootCommentId: string | null;
  permalink: string | null;
  platform: string | null;
  channelId: string | null;
  content: string;
  contentType: string;
  attachments: WebhookCommentAttachment[];
  creationDate: string | null;
  lastUpdate: string | null;
  /** `incoming` from a person, `outgoing` from the brand. */
  direction: "incoming" | "outgoing" | null;
  role: string | null;
  clientId: string | null;
  authorName: string | null;
  authorPhotoUrl: string | null;
  authorType: string | null;
  isSpam: boolean;
  moderation: { action: "none" | "hidden" | "deleted"; synced: boolean; moderatedAt: string | null };
}

/** `data` of `client.*` events: the normalized contact. */
export interface WebhookClient {
  id: string;
  workspaceId: string;
  phoneNumber: string | null;
  name: string | null;
  firstname: string | null;
  lastname: string | null;
  email: string | null;
  birthdate: string | null;
  gender: string | null;
  company: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  address: string | null;
  postalCode: string | null;
  status: string;
  /** Always complete, even for a contact without incidents. */
  moderation: Record<string, unknown>;
  tags: string[];
  owners: string[];
  /** List fields keep their last 5 items here; `changes` of `client.customFields.updated` has them all. */
  customFields: Record<string, unknown>;
  creationDate: string | null;
  lastUpdate: string | null;
  deleted: boolean;
}

/** `data.referral` of `referral.received`: the Meta ad a message came from. Fields Meta does not send are null. */
export interface WebhookReferral {
  /** `whatsapp`, `messenger` or `instagram`. */
  platform: string;
  source: string | null;
  ad_id: string | null;
  ctwa_clid: string | null;
  ref: string | null;
  headline: string | null;
  body: string | null;
  media_type: string | null;
  image_url: string | null;
  video_url: string | null;
  thumbnail_url: string | null;
  welcome_message: string | null;
  user_text: string | null;
  channelId: string | null;
  messageId: string | null;
  conversationId: string | null;
  receivedAt: string | null;
}

/** `data.flowExchange` of `whatsapp.flows.*`: the step Meta sent. */
export interface WebhookFlowExchange {
  action: "init" | "data_exchange" | "back";
  screen: string | null;
  version: string | null;
  /** What the person entered or Meta sent for this step. */
  payload: Record<string, unknown>;
}

/** Common fields of every event: what to read of one whose `event` this SDK does not know yet. */
export interface WebhookEnvelope<Name extends string = string, Data = unknown> {
  /** The event's unique id: deduplicate deliveries by it. */
  id: string;
  event: Name;
  workspaceId: string;
  /** ISO 8601. */
  timestamp: string;
  /** Where the event came from, `<origin>.<resource>.<action>[.<qualifier>]` (`whatsapp.flows` for flows). For audit and debugging. */
  source?: string;
  resourceType?: "conversation" | "message" | "comment" | "client" | "flow_response" | "case" | "template" | "model_provider" | (string & {});
  resourceId?: string | null;
  /** What changed (`{ field: { before, after } }` or `{ field: { added, removed } }`); null when a resource is created or deleted. */
  changes: Record<string, unknown> | null;
  data: Data;
}

/** One envelope per event name, so `event` narrows to a single name. */
type Each<Name extends string, Data> = Name extends string ? WebhookEnvelope<Name, Data> : never;

export type WebhookConversationEventName =
  "conversation.created" | "conversation.status.updated" | "conversation.operation.updated" | "conversation.owners.updated" | "conversation.tags.updated" | "conversation.expired";
export type WebhookMessageEventName = "message.created" | "message.updated" | "message.deleted";
export type WebhookCommentEventName = "comment.created" | "comment.updated" | "comment.deleted";
export type WebhookClientEventName = "client.created" | "client.updated" | "client.owners.updated" | "client.tags.updated" | "client.customFields.updated";
export type WebhookFlowEventName = "whatsapp.flows.init" | "whatsapp.flows.screen_advance" | "whatsapp.flows.back";

export type WebhookConversationEvent = Each<WebhookConversationEventName, { client: WebhookClientSummary; conversation: WebhookConversation }>;
export type WebhookMessageEvent = Each<WebhookMessageEventName, { client: WebhookClientSummary; conversation: Omit<WebhookConversation, "messages">; message: WebhookMessage }>;
export type WebhookCommentEvent = Each<WebhookCommentEventName, { client: WebhookClientSummary | null; post: WebhookPost; thread: WebhookCommentThread; comment: WebhookComment }>;
export type WebhookClientEvent = Each<WebhookClientEventName, WebhookClient>;
export type WebhookReferralEvent = Each<
  "referral.received",
  {
    client: WebhookClientSummary;
    conversation: Pick<WebhookConversation, "id" | "conversationId" | "platform" | "channelId">;
    referral: WebhookReferral;
  }
>;
/**
 * WhatsApp Flows: Platic waits for your JSON answer (`{ data }` and/or `{ screen }`, within 700 ms) to go on with the
 * flow. `resourceId` is Meta's flow token.
 */
export type WebhookFlowEvent = Each<
  WebhookFlowEventName,
  {
    client: WebhookClientSummary | null;
    conversation: Omit<WebhookConversation, "messages"> | null;
    flow: Record<string, unknown>;
    flowResponse: Record<string, unknown> | null;
    flowExchange: WebhookFlowExchange;
  }
>;

/**
 * `case.*`: the support body (`CaseWebhookPayload` of openapi/support-v1.json, with `data = { case, event }`,
 * user ids only, and `case.closed` adds `conversation`), delivered in the same envelope. `eventId` is the same on every
 * delivery of one change.
 */
export type WebhookCaseEvent = CaseWebhookPayload & Pick<WebhookEnvelope, "id">;

/**
 * `data.template` of `template.status.updated`: the WhatsApp template as it is now. Meta's values are in uppercase
 * (`APPROVED`, `MARKETING`, `GREEN`); every field is null when Meta did not say.
 */
export interface WebhookTemplate {
  /** Meta's id of the template (the event's `resourceId`). */
  id: string | null;
  name: string | null;
  /** Such as `es_MX`. */
  language: string | null;
  /** `MARKETING`, `UTILITY` or `AUTHENTICATION`. */
  category: string | null;
  /** Meta's review status now: `APPROVED`, `REJECTED`, `PAUSED`, `DISABLED`… */
  status: string | null;
  /** The status the workspace had for it before; null when it did not have the template yet. */
  previousStatus: string | null;
  /** Meta's quality rating: `GREEN`, `YELLOW`, `RED` or `UNKNOWN`. */
  quality: string | null;
  /** Only when `status` is `REJECTED`: Meta's reason code, such as `INVALID_FORMAT` or `TAG_CONTENT_MISMATCH`. */
  rejectedReason: string | null;
  /** Only when `status` is `REJECTED`, if Meta explained it: why, and what to change. */
  rejectionInfo: { reason: string | null; recommendation: string | null } | null;
  /** The WhatsApp Business account the template belongs to. */
  wabaId: string | null;
}

/** One field of `changes` of `template.status.updated`. */
export interface WebhookTemplateChange {
  before: string | null;
  after: string | null;
}

/**
 * `template.status.updated`: Meta changed a WhatsApp template's review status (approved, rejected with its reason,
 * paused, disabled…) and, with the same notice, maybe its category or quality. Sent once per workspace that has the
 * template's account, only when one of the three changed: wait for Meta's review of `templates.create` here instead
 * of reading the template again and again. `source` says which notice of Meta it came from; `resourceId` is Meta's id
 * of the template. A repeated notice of Meta arrives with the same `id`.
 */
export type WebhookTemplateEvent = Omit<WebhookEnvelope<"template.status.updated", { template: WebhookTemplate }>, "source" | "resourceType" | "changes"> & {
  source: "inbound.template.status_updated" | "inbound.template.category_updated" | "inbound.template.quality_updated";
  resourceType: "template";
  /** What changed: `status`, `category` and/or `quality`, each `{ before, after }`. */
  changes: Partial<Record<"status" | "category" | "quality", WebhookTemplateChange>>;
};

/**
 * An event Platic delivered to your webhook, as `parseWebhookEvent` returns it. `event` tells them apart:
 *
 * ```ts
 * switch (event.event) {
 *   case "message.created":
 *     console.log(event.data.message.content);
 *     break;
 *   case "client.updated":
 *     console.log(event.data.phoneNumber, event.changes);
 *     break;
 * }
 * ```
 */
export type PlaticaWebhookEvent =
  WebhookConversationEvent | WebhookMessageEvent | WebhookCommentEvent | WebhookClientEvent | WebhookReferralEvent | WebhookFlowEvent | WebhookCaseEvent | WebhookTemplateEvent;

/** The event of one name: `WebhookEventOf<"message.created">`. */
export type WebhookEventOf<Name extends PlaticaWebhookEvent["event"]> = Extract<PlaticaWebhookEvent, { event: Name }>;
