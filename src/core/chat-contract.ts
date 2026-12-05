/*
 * Types of `/v1/chat`, written from the API's route handlers: the routes have no OpenAPI yet. The three answers come
 * in the envelope (`{ status: "success", data }`; a turn's own state is `data.status`), for one workspace.
 */

import type { ConversationMessage } from "../generated/conversations.js";
import type { Page } from "./pagination.js";

/** Most attachments one turn takes. */
export const CHAT_MAX_ATTACHMENTS = 10;

/**
 * A file the agent receives with the turn, by URL: the API downloads it, nothing is uploaded through the SDK. The URL
 * must be `http(s)` and reachable by Platic (public or signed).
 */
export interface ChatAttachment {
  url: string;
  /** Such as `image/jpeg` or `application/pdf`, 1 to 200 characters. Images are seen; any other type is read as a file. */
  mimeType: string;
  /** 1 to 255 characters. Default: the last segment of the URL. */
  filename?: string;
}

/**
 * The person talking to the agent. To start a chat it needs `id`, `email` or `phoneNumber`. With `id`, that id is the
 * client (created when missing) and `email` and `phoneNumber` are only saved on it. Without `id`, Platic continues as
 * the existing client with that `phoneNumber` or `email`, or creates one, so send them without `id` only when your
 * application has verified them. In a later turn the fields sent update that client; `id` cannot change.
 */
export interface ChatClient {
  /** Your stable id of the person, up to 200 characters. */
  id?: string;
  /** Up to 200 characters. */
  name?: string;
  /** Up to 100 characters. */
  firstname?: string;
  /** Up to 100 characters. */
  lastname?: string;
  /** Up to 320 characters. */
  email?: string;
  /** Up to 30 characters. */
  phoneNumber?: string;
  /** Active custom fields of the workspace, merged with the values the client has. */
  customFields?: Record<string, unknown>;
}

/** One turn of `chat.send`. `message`, `attachments` or both. */
export interface SendChatParams {
  /** The agent that answers. Required to start a chat; with `conversationId`, another id changes the chat's principal agent. */
  agentId?: string;
  /**
   * `conversationId` of an earlier turn (`chat_…`, not its `id`), to continue that chat. Only the user whose key started
   * it can continue it (any other gets 404). A finished or expired chat reopens.
   */
  conversationId?: string;
  /** What the person says, up to 100 000 characters. */
  message?: string;
  /** Up to 10 files by URL. */
  attachments?: ChatAttachment[];
  /** Extra instructions for this turn only: the agent's config and later turns do not keep them. */
  additionalInstructions?: string;
  /** Who is talking. Default: the user who owns the API key. */
  client?: ChatClient;
  /** Runs the turn later: 3 000 to 86 400 000 ms (24 hours). Not with `scheduleAt`. */
  delay?: number;
  /** Runs the turn at this moment, in the future and at most 30 days ahead. Not with `delay`. */
  scheduleAt?: string | Date;
}

/** The body `POST /v1/chat` takes: `SendChatParams` with `scheduleAt` as an ISO 8601 text. */
export type SendChatRequest = Omit<SendChatParams, "scheduleAt"> & { scheduleAt?: string };

/** A reply of the agent in a completed turn. */
export interface ChatReply {
  id: string;
  role: "assistant";
  /** The text when `contentType` is `text`; otherwise the platform's object (an image, a file…). */
  content: unknown;
  contentType: string;
}

/** `chat.send` without `delay` or `scheduleAt`: the agent answered within the request. */
export interface CompletedChatTurn {
  status: "completed";
  /** Canonical id of the chat, for `chat.get` and the conversations endpoints. */
  id: string;
  /** The thread (`chat_…`): send it as `conversationId` to continue the chat. It does not identify the client. */
  conversationId: string;
  clientId: string;
  /** The chat's principal agent. */
  agentId: string;
  /** Id of the message this turn sent. */
  requestMessageId: string;
  /** The agent's replies, at least one. */
  messages: ChatReply[];
  /** The message reopened a finished or expired chat. */
  reactivated: boolean;
  /** This turn changed the principal agent. */
  agentChanged: boolean;
  /** When the turn ended, ISO 8601. */
  timestamp: string;
}

/** When a scheduled turn runs. */
export interface ChatSchedule {
  taskId: string;
  /** ISO 8601, UTC. */
  scheduleAt: string;
  /** Only when the turn was sent with `delay`. */
  delayMs?: number;
}

/**
 * `chat.send` with `delay` or `scheduleAt` (HTTP 202): the turn is accepted and runs later, without replies yet. Read
 * them with `chat.get` after `schedule.scheduleAt`; a new chat answers 404 until its turn has run.
 */
export interface ScheduledChatTurn {
  status: "scheduled";
  /** Canonical id the chat will have. */
  id: string;
  conversationId: string;
  clientId: string;
  agentId: string;
  /** Id reserved for the message of the turn. */
  requestMessageId: string;
  messages: [];
  schedule: ChatSchedule;
  /** When the API accepted the turn, ISO 8601. */
  timestamp: string;
}

/** What `chat.send` returns: `status` tells a completed turn from a scheduled one. */
export type ChatTurn = CompletedChatTurn | ScheduledChatTurn;

/** Guardrail verdicts the chat accumulated. */
export interface ChatModeration {
  conversationStrikes: number;
  lastFlaggedAt: string | null;
  lastSource: string | null;
  lastAction: string | null;
  lastSeverity: string | null;
  lastCategories: string[];
  lastMatchedTerms: string[];
}

/** Guardrail verdict on one message. */
export interface ChatMessageModeration {
  flagged: boolean;
  source: string | null;
  action: string | null;
  severity: string | null;
  categories: string[];
  matchedTerms: string[];
  lastUpdate: string | null;
}

/** A tool the agent called in a message. */
export interface ChatToolCall {
  id: string | null;
  name: string | null;
  arguments: unknown;
}

/** What a tool returned to the agent. */
export interface ChatToolResult {
  id: string | null;
  name: string | null;
  output: unknown;
  isError: boolean;
}

/**
 * A message of the chat's history: the same record as a message of V2 conversations (`conversations.messages`), with
 * `creationDate`, the same time as `createdAt`, kept for code written before. Only the public history is listed: no
 * tool calls, events or system notes, and a file without text comes with its `attachments`.
 *
 * Servers deployed before this shape answer the older record: `creationDate`, `files`, `images`, `owner`, `status`,
 * `toolCalls`… and also `tool` and `event` messages. Those fields stay here, optional and deprecated, so code works
 * against both: skip messages with `isInternalMessage` and read files with `messageAttachments`, which handle either
 * record.
 */
export interface ChatMessage extends Omit<ConversationMessage, "role" | "contentType"> {
  /** `user` (the client) or `assistant` (the agent or a person of the team). Older servers also list `tool` and `event`. */
  role?: ConversationMessage["role"] | "tool" | "event" | null;
  /** The V2 kinds; older servers answer the stored kind (`file`, `multimedia`, `tool_call`…). */
  contentType?: ConversationMessage["contentType"] | (string & {});
  /** When the message was created, ISO 8601: the same as `createdAt`. Older servers answer only this one. */
  creationDate?: string | null;
  /** @deprecated Older servers only: the delivery state. Read `deliveryStatus`. */
  status?: string | null;
  /** @deprecated Older servers only. Read `updatedAt`. */
  lastUpdate?: string | null;
  /** @deprecated Older servers only. Read `sender`. */
  owner?: { id: string } | string | null;
  /** @deprecated Older servers only. Read `attachments`, or `messageAttachments(message)` for either record. */
  files?: unknown[];
  /** @deprecated Older servers only. Read `attachments`, or `messageAttachments(message)` for either record. */
  images?: unknown[];
  /** @deprecated Older servers only: tool calls are not part of the public history. */
  toolCalls?: ChatToolCall[];
  /** @deprecated Older servers only: tool results are not part of the public history. */
  toolResults?: ChatToolResult[];
  /** @deprecated Older servers only. */
  moderation?: ChatMessageModeration | null;
}

/** A chat of the list: the same summary as the conversations endpoints, without `messages`. */
export interface ChatSummary {
  /** Canonical id, for `chat.get` and the conversations endpoints. */
  id: string;
  /** The thread (`chat_…`), for `chat.send`. */
  conversationId: string | null;
  clientId: string | null;
  /** The principal agent; a delegation to a subagent does not change it. */
  agentId: string | null;
  canSendDirectMessage: boolean;
  workspaceId: string;
  channelId: string | null;
  contactName: string | null;
  phoneNumber: string | null;
  topic: string | null;
  /** `platica` for these chats. */
  platform: string | null;
  kind: string;
  /** `api_chat` for these chats. */
  source: string | null;
  /** `active`, `finished` or `expired`. */
  status: string | null;
  operation: string | null;
  messageCount: number;
  moderation: ChatModeration | null;
  /** Emails of the users in charge. */
  owners: string[];
  tags: string[];
  creationDate: string | null;
  lastUpdate: string | null;
}

/** A chat with its public history, oldest message first. Its `messageCount` is the number of `messages`. */
export interface Chat extends ChatSummary {
  messages: ChatMessage[];
}

/** Filters and page of `chat.list`. */
export interface ListChatsParams {
  /** Only the chats of this client. */
  clientId?: string;
  /** Only the chats whose principal agent is this one. */
  agentId?: string;
  /** 1 to 200 (default 50). */
  limit?: number;
  /**
   * `nextPageToken` of the previous page, with the same `clientId` and `agentId`, from a client with the same
   * `workspace` option (other filters or another workspace answer `InvalidRequestError`).
   */
  pageToken?: string;
}

/**
 * One page of `chat.list`, most recently updated first: the chats in `data` and `nextPageToken` (`null` on the last
 * page). With `agentId` a page can hold fewer chats than `limit`, even none, and still have a next one: follow
 * `nextPageToken`, not the page's length.
 */
export type ChatList = Page<ChatSummary>;
