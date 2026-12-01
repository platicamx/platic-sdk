import type { ConversationEmail, EmailBlock } from "./email-contract.js";
import type { ConversationCases } from "./support-contract.js";

/*
 * Types of `/v1/conversations` and of the conversations of `/v1/clients/{clientId}/conversations`, written by hand
 * from the API's route handlers: the routes have no OpenAPI yet. The reads answer grouped by workspace and without
 * the envelope; `platic.conversations` joins the groups. Fields the API adds later reach you at runtime even when
 * they are not typed here.
 */

/**
 * The platform a conversation is on. `facebook` is Messenger, `platic` an API or internal chat. Values written by
 * older versions of Platica pass through.
 */
export type ConversationPlatform = "whatsapp" | "facebook" | "instagram" | "email" | "livechat" | "webchat" | "telegram" | "platic" | (string & {});

/** `chat` (a messaging conversation) or `post` (the comments of a post; see `platic.posts`). */
export type ConversationKind = "chat" | "post";

/** `active`, `finished`, `expired` or `spam`. Values written by older versions of Platica pass through. */
export type ConversationStatus = "active" | "finished" | "expired" | "spam" | (string & {});

/** Guardrail state the conversation accumulated: what explains a canned guardrail reply. */
export interface ConversationModeration {
  conversationStrikes: number;
  lastFlaggedAt: string | null;
  /** The layer that fired (`lexicon`, `llm`, …). */
  lastSource: string | null;
  lastAction: string | null;
  lastSeverity: string | null;
  lastCategories: string[];
  lastMatchedTerms: string[];
}

/** Guardrail verdict on one message. */
export interface ConversationMessageModeration {
  flagged: boolean;
  source: string | null;
  action: string | null;
  severity: string | null;
  categories: string[];
  matchedTerms: string[];
  lastUpdate: string | null;
}

/** A tool the agent called in a message. */
export interface ConversationToolCall {
  id: string | null;
  name: string | null;
  arguments: unknown;
}

/** What a tool returned to the agent. */
export interface ConversationToolResult {
  id: string | null;
  name: string | null;
  output: unknown;
  isError: boolean;
}

/** A message of a conversation's history. */
export interface ConversationMessage {
  id: string | null;
  /**
   * `user` (the contact), `assistant` (the agent or a person of the team), `tool` (tool calls and their results) or
   * `event` (a system event). Other values written by older versions of Platica pass through.
   */
  role: "user" | "assistant" | "tool" | "event" | (string & {}) | null;
  /**
   * The visible text (the model's reasoning is left out), the platform's object, or null for a turn of tools only. On
   * an email, the plain text; the rest is in `email`.
   */
  content: unknown;
  /** Subject, addresses, headers, text, HTML and files of an email; null on any other message. */
  email: EmailBlock | null;
  contentType: string | null;
  /** `incoming` or `outgoing`; null when it does not apply. Other values pass through. */
  direction: "incoming" | "outgoing" | (string & {}) | null;
  status: string | null;
  creationDate: string | null;
  lastUpdate: string | null;
  /** Who wrote it, when Platica recorded it: `{ id }`, or the stored value when it is not an object. */
  owner: { id: string } | string | null;
  files: unknown[];
  images: unknown[];
  toolCalls: ConversationToolCall[];
  toolResults: ConversationToolResult[];
  moderation: ConversationMessageModeration | null;
}

/** A conversation without its messages, as the lists return it. */
export interface ConversationSummary {
  /** Document id: unique, what `conversations.get` and `update` take first. */
  id: string;
  /**
   * The contact on the channel (a phone number on WhatsApp): every conversation of that contact on the channel shares
   * it. API chats (`chat_…`) are the exception: theirs is unique.
   */
  conversationId: string | null;
  clientId: string | null;
  /** The principal agent; a delegation to a subagent does not change it. */
  agentId: string | null;
  /**
   * Whether `messages.send` may write now: false on a WhatsApp, Instagram or Messenger conversation whose contact has
   * not written in the last 24 hours (send a template instead).
   */
  canSendDirectMessage: boolean;
  workspaceId: string;
  channelId: string | null;
  contactName: string | null;
  phoneNumber: string | null;
  topic: string | null;
  platform: ConversationPlatform | null;
  /** Subject, mailbox, provider and the contact's address, when `platform` is `email`; null otherwise. */
  email: ConversationEmail | null;
  kind: ConversationKind;
  source: string | null;
  status: ConversationStatus | null;
  /** Who answers: the agent alone, with supervision, or a person. */
  operation: string | null;
  messageCount: number;
  moderation: ConversationModeration | null;
  /** Emails of the users in charge. */
  owners: string[];
  tags: string[];
  /**
   * Its cases: whether one is open, how many, which, the highest priority, since when, when the last one closed
   * (`releasedAt`), how many nobody has taken yet (`untakenCount`) and whether it asks for attention in the inbox
   * (`attention`). The empty summary without any.
   */
  cases: ConversationCases;
  creationDate: string | null;
  lastUpdate: string | null;
}

/** A conversation with its history, oldest message first. */
export interface Conversation extends ConversationSummary {
  messages: ConversationMessage[];
}

/**
 * Created or updated on a day, or within a range. `date`, `startDate` and `endDate` are `YYYY-MM-DD` (a whole day,
 * UTC) or an ISO 8601 moment.
 */
export type DateFilter = { type: "specific"; date: string } | { type: "range"; startDate?: string; endDate?: string };

/** Filters, order and page of `conversations.list`. */
export interface ListConversationsParams {
  /** 1 to 200 (default 50). */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same filters and order, from a client with the same `workspace` option (else 400). */
  pageToken?: string;
  /** Only this channel's conversations. Not with `clientId` or `agentId`. */
  channelId?: string;
  /** Only the conversations on this platform: `email` lists the email threads. */
  platform?: ConversationPlatform;
  /** Only this contact's conversations. Not with `agentId`, `channelId` or `tags`. */
  clientId?: string;
  /** Only the conversations whose principal agent is this one. Not with `clientId`, `channelId` or `tags`. */
  agentId?: string;
  /** Default `lastUpdate`. `dateFilter` applies to this field too. */
  sortBy?: "lastUpdate" | "creationDate";
  /** Default `desc`. */
  sortDirection?: "asc" | "desc";
  /** Default `chat`; `post` lists comment threads by post (see `platic.posts`); `all` both. */
  kind?: ConversationKind | "all";
  /** Conversations with any of these tags (names), up to 10. Not with `clientId` or `agentId`. */
  tags?: readonly string[];
  dateFilter?: DateFilter;
  /** Conversations with a case of this escalation, or of any of these (up to 100). */
  escalationId?: string | readonly string[];
  /** `open`, `closed` or `any`. With `escalationId` and no status, `open`; alone, a case of any escalation in that status. */
  caseStatus?: "open" | "closed" | "any";
}

/** What `conversations.update` changes; at least one. */
export interface UpdateConversationParams {
  /** Emails of the users in charge: replaces the list. */
  owners?: string[];
  /** `spam` also blocks the contact. */
  status?: "active" | "finished" | "expired" | "spam";
}

/**
 * `conversations.update`: the documents it changed. An id that is not a document id is looked up as the contact on
 * the channel, which can match several conversations.
 */
export interface ConversationUpdate {
  ids: string[];
}

/** What `conversations.resume` takes. Without either, the agent takes the conversation back and waits for the next message. */
export interface ResumeConversationParams {
  /** The agent answers what is pending right away. Default `false`. */
  reply?: boolean;
  /** Guidance for the agent as it picks up, up to 4000 characters; the contact does not see it. Implies `reply`. */
  instruction?: string;
}

/** `conversations.pause`: the conversation is with a person now. */
export interface ConversationPause {
  id: string;
  operation: "supervised";
  /** This call paused it; `false` when it was already paused. */
  changed: boolean;
  /** The agent was answering and that answer was stopped before it sent anything else. */
  interrupted: boolean;
}

/** `conversations.resume`: the conversation is with the agent again. */
export interface ConversationResume {
  id: string;
  operation: "automatic";
  /** This call handed it back; `false` when the agent already had it. */
  changed: boolean;
  /** The agent is answering now: only on the call that handed it back, with `reply` or `instruction`. */
  replying: boolean;
}
