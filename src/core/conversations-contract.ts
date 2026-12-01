import type { ConversationEmail } from "./email-contract.js";
import type { ConversationCases } from "./support-contract.js";
import type { Page } from "./pagination.js";
import type {
  ActionMeta,
  BulkConversationActionRequest,
  BulkConversationActionResponse,
  BulkConversationActionResult,
  Conversation,
  ConversationCounts,
  ConversationCountsMeta,
  ConversationIncluded,
  ConversationMessage,
  ConversationSearchHit,
  ConversationSearchMeta,
  ConversationSearchRequest,
  ConversationsMeta,
  ConversationsPagination,
  MessageIncluded,
} from "../generated/conversations.js";

/*
 * Conversations. Reading, searching, counting and the actions use V2 (`/v2/conversations`). Their answer types, the
 * search request and the action bodies are generated from the V2 OpenAPI document (src/generated/conversations.ts);
 * the query parameters and the SDK's page and result types are declared below. The conversations of
 * `/v1/clients/{clientId}/conversations` still use V1, and their types are declared here as well.
 */

/**
 * The platform a conversation is on. `facebook` is Messenger, and `platica` a chat started through the API or in
 * Platica. Values written by older versions of Platica pass through.
 */
export type ConversationPlatform = "whatsapp" | "facebook" | "instagram" | "email" | "livechat" | "webchat" | "telegram" | "platica" | (string & {});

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

/**
 * Created or updated on a day, or within a range. `date`, `startDate` and `endDate` are `YYYY-MM-DD` (a whole day,
 * UTC) or an ISO 8601 moment.
 */
export type DateFilter = { type: "specific"; date: string } | { type: "range"; startDate?: string; endDate?: string };

/** A field of a V2 conversation, for `fields`. */
export type ConversationField = keyof Conversation;
/** A relation that `include` resolves in `included`: `agents`, `channels` or `assignees`. */
export type ConversationInclude = keyof ConversationIncluded;
/** A field of a message, for `fields`. */
export type ConversationMessageField = keyof ConversationMessage;
/** A relation of a message, resolved from `sender`: `agents` or `members`. */
export type ConversationMessageInclude = keyof MessageIncluded;
/** The visible state of a V2 conversation: `initiated`, `active`, `finished`, `archived` or `spam`. */
export type ConversationV2Status = NonNullable<Conversation["status"]>;
/** Who answers a V2 conversation: `automatic` (the agent), `supervised` (a person) or `assistance` (the agent asked for help). */
export type ConversationV2Operation = NonNullable<Conversation["operation"]>;

/**
 * What a read returns. `fields` replaces the default fields (`id` is always returned) and `include` resolves related
 * records once per response, in `included`.
 */
export interface ConversationProjection<F extends string, I extends string> {
  fields?: F[];
  include?: I[];
}

/** Filters, order, page and projection of `conversations.list`. Every filter applies within what the credential can see. */
export interface ListConversationsParams extends ConversationProjection<ConversationField, ConversationInclude> {
  /** 1 to 200 (default 50). */
  limit?: number;
  /** `nextPageToken` of the previous page. Only valid with the same filters and order; otherwise 400 `INVALID_CURSOR`. */
  pageToken?: string;
  /** `lastActivityAt` (default) or `createdAt`. */
  sortBy?: "lastActivityAt" | "createdAt";
  /** `desc` (default): most recent first. */
  sortDirection?: "asc" | "desc";
  /** Only the conversations of this contact (its `id` in `platic.clients`). */
  contactId?: string;
  /** Only the conversations on this channel. */
  channelId?: string;
  /** Only the conversations whose main agent is this one. */
  agentId?: string;
  /** Only the conversations on this platform. */
  platform?: ConversationPlatform;
  /** Any of these visible states. */
  status?: ConversationV2Status[];
  /** Any of these operation modes. */
  operation?: ConversationV2Operation[];
  /** Any of these tag names (up to 10). */
  tags?: string[];
}

/** Projection of `conversations.get`. By default, the list fields plus `createdAt` and `cases`. */
export type GetConversationParams = ConversationProjection<ConversationField, ConversationInclude>;

/** Page and projection of `conversations.messages.list`. */
export interface ListConversationMessagesParams extends ConversationProjection<ConversationMessageField, ConversationMessageInclude> {
  /** 1 to 100 (default 20). */
  limit?: number;
  /** `nextPageToken` of the previous page of the same conversation, with the same order. */
  pageToken?: string;
  /** The only order is by `createdAt` (the default). */
  sortBy?: "createdAt";
  /** `desc` (default): most recent first; `asc` starts from the first message. */
  sortDirection?: "asc" | "desc";
}

/** Projection of `conversations.messages.get`. */
export type GetConversationMessageParams = ConversationProjection<ConversationMessageField, ConversationMessageInclude>;

/** A page of V2 conversations, with the related records and what the API applied. */
export interface ConversationPage extends Page<Conversation> {
  /** The relations asked for with `include`, each record once. Absent without `include`. */
  included?: ConversationIncluded;
  pagination: ConversationsPagination;
  meta: ConversationsMeta;
}

/** One V2 conversation, with its related records. */
export interface ConversationResult {
  data: Conversation;
  included?: ConversationIncluded;
  meta: ConversationsMeta;
}

/** A page of messages, with the related records and what the API applied (`meta.history`: `current` or `legacy`). */
export interface ConversationMessagePage extends Page<ConversationMessage> {
  included?: MessageIncluded;
  pagination: ConversationsPagination;
  meta: ConversationsMeta;
}

/** One message, with its related records. */
export interface ConversationMessageResult {
  data: ConversationMessage;
  included?: MessageIncluded;
  meta: ConversationsMeta;
}

// --- Search (`POST /v2/conversations/search`) ---
// The request, filters, result, scores and meta are generated from the V2 OpenAPI document (src/generated/conversations.ts:
// `ConversationSearchRequest`, `ConversationSearchFilters`, `ConversationSearchHit`, `ConversationSearchScores`,
// `ConversationSearchMeta`). The names below are the SDK's views of them.

/** A search engine: `lexical` matches words, `semantic` matches meaning. */
export type ConversationSearchEngine = NonNullable<ConversationSearchHit["sources"]>[number];

/**
 * How a search ranks conversations: `hybrid` (default) fuses both engines, `lexical` matches words only and
 * `semantic` matches meaning only.
 */
export type ConversationSearchMode = NonNullable<ConversationSearchRequest["mode"]>;

/** What a search or a count covers: `chat` (default, messaging conversations), `post` (comment threads) or `all`. */
export type ConversationKindFilter = NonNullable<ConversationSearchRequest["kind"]>;

/** How a `hybrid` search fuses the two engines, and how close a semantic match must be. */
export type ConversationSearchRanking = NonNullable<ConversationSearchRequest["ranking"]>;

/**
 * Why a conversation matched. `snippet` is returned by default (`null` when the conversation matched by filters
 * only); `score` (the fused rank score, higher is better), `sources` (the engines that found it) and `scores` (each
 * engine's score) only when asked for in `fields`.
 */
export type ConversationSearchSignals = Pick<ConversationSearchHit, "snippet" | "score" | "sources" | "scores">;

/** A field of a search result, for `fields`: any field of a V2 conversation, or a search signal. */
export type ConversationSearchField = NonNullable<ConversationSearchRequest["fields"]>[number];

/**
 * What `conversations.search` looks for, and what each result returns. Without `filters.from` and `filters.to`, the
 * search covers the last 90 days; with only one of them, the other side is open. A date without a time (`YYYY-MM-DD`) is a whole day in UTC. A `pageToken` is only
 * valid for the same query and filters (otherwise 400 `INVALID_CURSOR`) and for 15 minutes (then 410
 * `SEARCH_SESSION_EXPIRED`); `limit`, `fields` and `include` may change between pages.
 */
export type ConversationSearchParams = ConversationSearchRequest;

/** How a search ran: its mode, how complete the results are, the candidate window and what each engine did. */
export type ConversationSearchReport = ConversationSearchMeta["search"];

/**
 * A note about a search: `code` and `message`, plus `id` when it is about one conversation and `engine` (`lexical` or
 * `semantic`) on `SEARCH_ENGINE_FAILED`, when one engine failed in `hybrid` and the results come from the other one.
 */
export type ConversationSearchWarning = ConversationSearchMeta["warnings"][number];

/** One page of `conversations.search`. */
export interface ConversationSearchPage extends Page<ConversationSearchHit> {
  /** The relations asked for with `include`, each record once. Absent without `include`. */
  included?: ConversationIncluded;
  pagination: ConversationsPagination;
  meta: ConversationSearchMeta;
}

// --- Counts (`GET /v2/conversations/counts`) ---
// The answer is generated from the V2 OpenAPI document (`ConversationCounts`, `ConversationCountsMeta`).

/** A dimension that `conversations.counts` can break the total down by. */
export type ConversationCountsGroup = "operation" | "status" | "agent" | "channel";

/**
 * Filters and breakdown of `conversations.counts`. Names and formats match `conversations.list`. There is no default
 * date window: the counts cover every conversation that matches.
 */
export interface ConversationCountsParams {
  /** Only the conversations of this contact. */
  contactId?: string;
  /** Only the conversations on this channel. */
  channelId?: string;
  /** Only the conversations whose main agent is this one. */
  agentId?: string;
  /** Only the conversations on this platform. */
  platform?: ConversationPlatform;
  /** Any of these visible states. */
  status?: ConversationV2Status[];
  /** Any of these operation modes. */
  operation?: ConversationV2Operation[];
  /** Any of these tag names (up to 10). */
  tags?: string[];
  /** Only the conversations assigned to this team member (member ID or email address), or `"team"`. */
  assigneeId?: string;
  /** `chat` (default), `post` or `all`. */
  kind?: ConversationKindFilter;
  /** The breakdowns to return (default `["operation"]`). */
  groupBy?: ConversationCountsGroup[];
}

/** The answer of `conversations.counts`. Only the breakdowns asked for in `groupBy` are present in `data`. */
export interface ConversationCountsResult {
  data: ConversationCounts;
  meta: ConversationCountsMeta;
}

// --- Actions (`/v2/conversations/{conversationId}/…` and `/v2/conversations/bulk`) ---
// The request bodies, the answer and its `meta` are generated from the V2 OpenAPI document (`UpdateConversationRequest`,
// `ReplaceConversationTagsRequest`, `PatchConversationTagsRequest`, `ReplaceConversationAssigneesRequest`,
// `PatchConversationAssigneesRequest`, `ResumeConversationRequest`, `WaitConversationRequest`,
// `SetConversationSpamRequest`, `BulkConversationActionRequest`, `ActionMeta`). The names below are the SDK's views of them.

/**
 * What an action returns besides what it changes: `fields` replaces the fields of the conversation returned (the
 * detail defaults otherwise; `id` is always returned) and `include` resolves related records once, in `included`.
 */
export type ConversationActionParams = ConversationProjection<ConversationField, ConversationInclude>;

/** The options of an action that can be guarded against concurrent changes: `update`, `tags.set` and `assignees.set`. */
export interface ConversationVersionedActionParams extends ConversationActionParams {
  /**
   * The `meta.resourceVersion` of your last read or action. When the conversation changed since then, the call throws
   * `PreconditionFailedError` `VERSION_MISMATCH` (with `currentVersion`) and nothing changes. Left out or `null`,
   * the last write wins.
   */
  expectedVersion?: string | null;
}

/** The action a result reports in `meta.action`. */
export type ConversationAction = ActionMeta["action"];

/**
 * What an action did. `changed` is `false` when the result already held: nothing was written and no one was notified.
 * `effects` reports what else happened, with keys specific to each action (`updatedFields`, `added`, `removed`,
 * `notified`, `interrupted`, `reusable`, `memoryCycleClosed`, `newMemoryCycle`, `previousAgentId`, `contact`).
 * `replayed` is `true` when the API answered with the outcome of an earlier attempt of the same call, without running
 * the action again. `resourceVersion` is the conversation's version afterwards, for the next `expectedVersion`.
 */
export type ConversationActionMeta = ActionMeta;

/** The answer of an action: the conversation as it is afterwards, with `included` (when asked for) and `meta`. */
export interface ConversationActionResult {
  data: Conversation;
  /** The relations asked for with `include`, each record once. Absent without `include`. */
  included?: ConversationIncluded;
  meta: ConversationActionMeta;
}

/** An action `conversations.bulk` can run: `assignees`, `tags`, `pause`, `finish` or `archive`. */
export type ConversationBulkAction = BulkConversationActionRequest["action"];

/**
 * What `conversations.bulk` takes: the action, up to 100 conversation IDs without repeats, and the action's `input`.
 * `tags` and `assignees` say with `mode` whether they replace (`replace`, as `tags.set` and `assignees.set`) or add and
 * remove (`patch`, as `tags.update` and `assignees.update`); `pause`, `finish` and `archive` take no `input`.
 */
export type ConversationBulkParams = BulkConversationActionRequest;

/**
 * The outcome for one conversation of a bulk action: `ok: true` with `changed` and `effects`, or `ok: false` with the
 * `error` (`code` and `message`, the same codes as the single action).
 */
export type ConversationBulkItemResult = BulkConversationActionResult;

/** The answer of `conversations.bulk`: one result per conversation ID, and `meta`. */
export interface ConversationBulkResult {
  data: BulkConversationActionResponse["data"];
  meta: BulkConversationActionResponse["meta"];
}
