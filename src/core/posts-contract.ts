import type { ConversationCases } from "./support-contract.js";

/*
 * Types of `/v1/posts`, written by hand from the API's route handlers: the routes have no OpenAPI yet. Every answer
 * comes in the envelope; the lists page with `nextPageToken`. The answers of the changes that publish, reply or send to the agent are Platica's as
 * they come: only their main fields are typed. Fields the API adds later reach you at runtime even when they are not
 * typed here.
 */

/** Who answers the comments of a post or a thread: the agent alone, or the agent with a person approving. */
export type CommentOperation = "automatic" | "supervised";

/** A Facebook or Instagram post of a comments channel, with the state of its comments. */
export interface Post {
  id: string;
  /** The post's id at Meta. */
  externalId: string | null;
  platform: "instagram" | "facebook" | null;
  /** The comments channel (`fbc-…`, `igc-…`). */
  channelId: string | null;
  title: string | null;
  permalink: string | null;
  /** The page or account that published it. */
  contactName: string | null;
  media: { type: string | null; productType: string | null; url: string | null; thumbnailUrl: string | null };
  publishedAt: string | null;
  operation: CommentOperation;
  /** Supervised because a person paused the agent. */
  paused: boolean;
  /** The agent that answers its comments; null: the channel's default agent. */
  agentId: string | null;
  status: string;
  topic: string | null;
  tags: string[];
  /** Emails of the users in charge. */
  owners: string[];
  openThreadsCount: number;
  /** Threads waiting for a person. */
  assistanceThreadsCount: number;
  /** The cases of its threads together: whether one is open, how many, which and whether the post asks for attention. */
  cases: ConversationCases;
  unreadCommentsCount: number;
  participantsCount: number;
  stats: { reactions: number; comments: number; shares: number };
  lastComment: { commentId: string | null; text: string; authorName: string | null; role: string | null; at: string | null } | null;
  creationDate: string | null;
  lastUpdate: string | null;
}

/** Filters, order and page of `posts.list`. */
export interface ListPostsParams {
  /** 1 to 100 (default 25). */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same filters and order, from a client with the same `workspace` option (else 400). */
  pageToken?: string;
  /** A comments channel (`fbc-…`, `igc-…`). Not with `platform`. */
  channelId?: string;
  platform?: "instagram" | "facebook";
  /** Published from this moment: ISO 8601 with an offset. */
  startDate?: string;
  /** Published until this moment: ISO 8601 with an offset. */
  endDate?: string;
  /** Default `desc`. */
  sortDirection?: "asc" | "desc";
}

/** What `posts.update` changes; at least one. */
export interface UpdatePostParams {
  operation?: CommentOperation;
  /** The agent that answers its comments; null unassigns it. */
  agentId?: string | null;
}

/** How a private reply to a comment went. */
export interface PrivateReplyState {
  status: string | null;
  sentAt: string | null;
  conversationId: string | null;
}

/** A thread: a root comment of a post and its replies. */
export interface CommentThread {
  /** The root comment's id. */
  id: string;
  postId: string;
  /** `open` or `resolved`. */
  status: string | null;
  needsReply: boolean;
  commentCount: number;
  topic: string | null;
  tags: string[];
  /** The thread's own operation; null follows the post's. */
  operation: string | null;
  /** What applies: the thread's operation, or the post's. */
  effectiveOperation: string;
  /** Emails of the users in charge. */
  owners: string[];
  /** Its cases (`cases.list({ threadId })`): attention means an open one nobody has taken. */
  cases: ConversationCases;
  clientId: string | null;
  authorName: string | null;
  authorPhotoUrl: string | null;
  authorType: string | null;
  authorRole: string | null;
  root: { text: string; isSpam: boolean; moderationAction: string };
  replyState: string | null;
  resolvedAt: string | null;
  resolvedReason: string | null;
  /** By comment id. */
  privateReplies: Record<string, PrivateReplyState>;
  rootCreatedAt: string | null;
  lastCommentAt: string | null;
}

/** A comment of a thread. */
export interface PostComment {
  id: string;
  postId: string | null;
  parentCommentId: string | null;
  rootCommentId: string | null;
  permalink: string | null;
  platform: string | null;
  channelId: string | null;
  content: string;
  contentType: string;
  attachments: Array<{ id: string | null; type: string; status: string; url: string | null; mime: string | null }>;
  creationDate: string | null;
  lastUpdate: string | null;
  /** `incoming` (a person) or `outgoing` (the page). */
  direction: "incoming" | "outgoing" | null;
  role: string | null;
  clientId: string | null;
  authorName: string | null;
  authorPhotoUrl: string | null;
  authorType: string | null;
  isSpam: boolean;
  moderation: { action: "none" | "hidden" | "deleted"; synced: boolean; moderatedAt: string | null };
}

/** `posts.threads.get`: the thread with its comments, oldest first, up to 500. */
export interface CommentThreadDetail extends CommentThread {
  comments: PostComment[];
  /** More than 500 comments: the oldest are left out. */
  commentsTruncated: boolean;
}

/** Filter, order and page of `posts.threads.list`. One filter at a time. */
export interface ListCommentThreadsParams {
  /** 1 to 100 (default 25). */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same filter and order, from a client with the same `workspace` option (else 400). */
  pageToken?: string;
  /** Default `rootCreatedAt`. `lastCommentAt` only sorts descending. */
  sortBy?: "rootCreatedAt" | "lastCommentAt";
  /** Default `desc`. */
  sortDirection?: "asc" | "desc";
  /** Only sorts descending. */
  status?: "open" | "resolved";
  needsReply?: boolean;
  operation?: "automatic" | "supervised" | "assistance";
  /** Email of a user in charge. */
  owner?: string;
}

/** What `posts.threads.update` changes; at least one. */
export interface UpdateCommentThreadParams {
  /** null follows the post's operation. */
  operation?: CommentOperation | null;
  status?: "open" | "resolved";
  /** Emails of the users in charge, up to 25: replaces the list. */
  owners?: string[];
}

/**
 * A UUID that makes a publication safe to send again: the API answers a repeat with the same token with the first
 * result (`replayed: true`) instead of publishing twice. The SDK never sends a call of these again by itself; pass the
 * same `clientToken` when you do.
 */
export interface CommentClientToken {
  clientToken?: string;
}

/** What `posts.comments.publish` publishes on the post: text, an attachment (Facebook only) or both. */
export interface PublishCommentParams extends CommentClientToken {
  /** Up to 8 000 characters. */
  message?: string;
  /** URL of an image to attach; Instagram answers 415 `COMMENT_ATTACHMENT_NOT_SUPPORTED`. */
  attachmentUrl?: string;
}

/** What `posts.threads.reply` publishes in the thread. */
export interface ReplyToThreadParams extends CommentClientToken {
  /** 1 to 8 000 characters. */
  message: string;
  /** The comment answered: the root (default) or a reply of the thread. */
  parentCommentId?: string;
}

/** What `posts.threads.privateReply` sends to the author by direct message. */
export interface PrivateReplyParams extends CommentClientToken {
  /** 1 to 1 000 characters. */
  message: string;
  /** The comment answered privately: the root (default) or a reply of the thread. */
  commentId?: string;
  /** A public comment saying a private message was sent, 1 to 2 200 characters. */
  publicNotice?: string;
}

/** `posts.comments.publish` and `posts.threads.reply`: the comment published (or the first result, replayed). */
export interface PublishedComment {
  commentId: string;
  clientToken: string;
  mode: string;
  parentCommentId?: string | null;
  /** A repeat with the same `clientToken`: nothing was published again. */
  replayed?: boolean;
  [key: string]: unknown;
}

/** `posts.threads.privateReply`. */
export interface SentPrivateReply {
  clientToken: string;
  commentId: string;
  providerMessageId: string | null;
  replayed?: boolean;
  rootCommentId?: string;
  recipientId?: string;
  /** The conversation the direct message lives in. */
  conversationDocId?: string;
  clientId?: string;
  persistedConversation?: boolean;
  /** Sent, but Platica could not save it in a conversation. */
  persistenceError?: string;
  /** The private reply was sent but the public notice failed. */
  publicNoticeError?: string;
  [key: string]: unknown;
}

/** `posts.comments.moderate`. */
export type CommentModerationAction = "hide" | "unhide" | "delete" | "spam" | "unspam";

/** What `posts.comments.moderate` did, at Meta and in Platica. */
export interface CommentModerationResult {
  commentId: string;
  rootCommentId: string | null;
  moderation: { action: string; syncedToMeta: boolean; error: string | null };
  isSpam: boolean;
  openThreadsCount: number;
  unreadCommentsCount: number;
  /** The author, and whether the moderation blocked or unblocked it. */
  contact: { clientId: string; status: string; blocked: boolean; changed: boolean } | null;
  postOperationChange?: unknown;
  [key: string]: unknown;
}

/** Why `posts.threads.sendToAgent` left a thread out. */
export type SendToAgentSkipReason = "resolved" | "spam" | "assistance" | "not_supervised" | "answered" | "nothing_pending" | "dm_window";

/** `posts.threads.sendToAgent`: what went to the agent and what was left out. */
export interface SendToAgentResult {
  threads: Array<{ rootCommentId: string; turns: number }>;
  skipped: Array<{ rootCommentId: string; reason: SendToAgentSkipReason | (string & {}) }>;
  dmWindow: unknown;
  /** How many turns were queued; 0 with `dryRun`. */
  enqueued: number;
  failed: number;
  [key: string]: unknown;
}
