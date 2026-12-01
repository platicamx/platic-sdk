/*
 * Types of `POST /v1/search/conversations`, written by hand from the API's route handler and contract: the route has
 * no OpenAPI yet. The API takes a snake_case body, pages by number and answers without the envelope; the SDK takes
 * camelCase, pages by token and returns a `Page` like every other list (`SearchConversationsBody` and
 * `SearchConversationsAnswer` are the wire shapes, internal). Fields the API adds later reach you at runtime, in
 * `meta`, even when they are not typed here.
 */

/** One value or up to 50, each 1 to 500 characters. */
export type SearchFilterValue = string | string[];

/** Tags to match: any of a list, or `{ any, all, none }`. */
export type SearchTagFilter = SearchFilterValue | { any?: SearchFilterValue; all?: SearchFilterValue; none?: SearchFilterValue };

/** The filters as the API takes them. Internal. */
export interface SearchConversationFiltersBody {
  /** ISO 8601. */
  start_date?: string;
  end_date?: string;
  /** Which date `start_date` and `end_date` apply to. */
  date_field?: "lastUpdate" | "creationDate";
  tags?: SearchTagFilter;
  platforms?: SearchFilterValue;
  exclude_platforms?: SearchFilterValue;
  topics?: SearchFilterValue;
  statuses?: SearchFilterValue;
  agents?: SearchFilterValue;
  channel_ids?: SearchFilterValue;
  operations?: SearchFilterValue;
  owner_ids?: SearchFilterValue;
  conversation_ids?: SearchFilterValue;
  client_ids?: SearchFilterValue;
  phone_numbers?: SearchFilterValue;
  has_phone?: boolean;
  is_finished?: boolean;
}

/** A field a result can carry. */
export type SearchResultField =
  | "id"
  | "conversationId"
  | "contactName"
  | "phoneNumber"
  | "email"
  | "platform"
  | "topic"
  | "tags"
  | "status"
  | "agent"
  | "channelId"
  | "clientId"
  | "operation"
  | "owners"
  | "isFinished"
  | "creationDate"
  | "lastUpdate"
  | "snippet"
  | "messages"
  | "conversationUrl"
  | "contactUrl"
  | "score"
  | "sources"
  | "scores";

/** What the search keeps. Each list takes one value or up to 50, each 1 to 500 characters. */
export interface SearchConversationFilters {
  /** ISO 8601. */
  startDate?: string;
  endDate?: string;
  /** Which date `startDate` and `endDate` apply to (default `lastUpdate`). */
  dateField?: "lastUpdate" | "creationDate";
  tags?: SearchTagFilter;
  platforms?: SearchFilterValue;
  excludePlatforms?: SearchFilterValue;
  topics?: SearchFilterValue;
  statuses?: SearchFilterValue;
  agents?: SearchFilterValue;
  channelIds?: SearchFilterValue;
  operations?: SearchFilterValue;
  ownerIds?: SearchFilterValue;
  conversationIds?: SearchFilterValue;
  clientIds?: SearchFilterValue;
  phoneNumbers?: SearchFilterValue;
  hasPhone?: boolean;
  isFinished?: boolean;
}

/** What `search.conversations` looks for, and what each result carries. */
export interface SearchConversationsParams {
  /** Words to find, up to 2 000 characters. `"*"` or nothing browses by filters, most recent first. */
  query?: string;
  /** What the conversations are about, for the semantic engine: 1 to 5. */
  semanticQueries?: string | string[];
  /** Default `hybrid`. */
  mode?: "hybrid" | "lexical" | "semantic";
  /** Default `chat`. */
  kind?: "chat" | "post" | "all";
  filters?: SearchConversationFilters;
  /** Results per page: 1 to 100 (default 10). */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same search. */
  pageToken?: string;
  /**
   * How many candidates each engine brings before ranking: 25 to 1 000 (default 250). Pages stop there: the last page
   * is the one that reaches it.
   */
  candidateLimit?: number;
  /** 0 to 2 (default 0.8). */
  semanticScoreThreshold?: number;
  ranking?: { lexicalWeight?: number; semanticWeight?: number; rrfK?: number };
  /** The fields of each result (default: the API's set). */
  fields?: SearchResultField[];
  /** 40 to 2 000 (default 320). */
  maxSnippetChars?: number;
  /** 100 to 10 000 (default 2 000). */
  maxContentChars?: number;
  /** Adds `meta.analytics`. */
  includeAnalytics?: boolean;
  /** Adds `meta.engines`. */
  includeEngineMetadata?: boolean;
  /** Keeps the search for a while and returns its id in `meta`. */
  createSearchCache?: boolean;
  /** Only the counts and the CSV, no results: `data` comes empty. Default true. */
  includeResults?: boolean;
  /** A signed CSV of the results, in `csv`; `maxRows` 1 to 1 000 (100 with `snippet` or `messages`). */
  exportCsv?: boolean | { fields?: SearchResultField[]; maxRows?: number };
}

/** The body as the API takes it. Internal. */
export interface SearchConversationsBody {
  /** Words to find, up to 2 000 characters. */
  query?: string;
  /** What the conversations are about, for the semantic engine: 1 to 5. */
  semantic_queries?: string | string[];
  /** Default `hybrid`. */
  mode?: "hybrid" | "lexical" | "semantic";
  /** Default `chat`. */
  kind?: "chat" | "post" | "all";
  filters?: SearchConversationFiltersBody;
  /** From 1. */
  page?: number;
  /** 1 to 100 (default 10). */
  page_size?: number;
  /** How many candidates each engine brings before ranking: 25 to 1 000 (default 250). */
  candidate_limit?: number;
  /** 0 to 2 (default 0.8). */
  semantic_score_threshold?: number;
  ranking?: { lexical_weight?: number; semantic_weight?: number; rrf_k?: number };
  response?: {
    fields?: SearchResultField[];
    /** Default true. */
    include_results?: boolean;
    include_analytics?: boolean;
    include_engine_metadata?: boolean;
    create_search_cache?: boolean;
    /** 40 to 2 000. */
    max_snippet_chars?: number;
    /** 100 to 10 000. */
    max_content_chars?: number;
  };
  /** A CSV of the results; `max_rows` 1 to 1 000. Default false. */
  export_csv?: boolean | { fields?: SearchResultField[]; max_rows?: number };
}

/** A conversation found: the fields asked for in `response.fields`, and its `kind`. */
export interface SearchConversationResult {
  kind?: "chat" | "post";
  [field: string]: unknown;
}

/** The answer as the API writes it: one numbered page. Internal. */
export interface SearchConversationsAnswer {
  success: boolean;
  mode: string;
  matchCount: number;
  candidateCount: number;
  totalFound: number;
  totalRelation: string;
  returnedCount: number;
  truncated: boolean;
  fields: string[];
  /** Left out with `response.include_results: false`. */
  results?: SearchConversationResult[];
  pagination: {
    currentPage: number;
    totalPages: number;
    pageSize: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    candidateWindow: number;
  };
  analytics?: Record<string, unknown>;
  engines?: Record<string, unknown>;
  warnings: unknown[];
  tookMs: number;
  [key: string]: unknown;
}

/** Everything the API says about a search besides its results: counts, window, timing and, when asked, analytics. */
export interface SearchConversationsMeta {
  mode: string;
  matchCount: number;
  candidateCount: number;
  returnedCount: number;
  /** The candidate window was cut short: there may be more matches than the pages reach. */
  truncated: boolean;
  fields: string[];
  pagination: SearchConversationsAnswer["pagination"];
  analytics?: Record<string, unknown>;
  engines?: Record<string, unknown>;
  tookMs: number;
  [key: string]: unknown;
}

/** `search.conversations`: one page of results, like every other list, plus the search's totals. */
export interface SearchConversationsPage {
  data: SearchConversationResult[];
  /** The next page as `pageToken`; `null` on the last one, or when the next would go past `candidateLimit`. */
  nextPageToken: string | null;
  /** Conversations that match. A lower bound unless `totalIsExact` (lexical searches count exactly). */
  total: number;
  totalIsExact: boolean;
  /** The CSV asked for with `exportCsv`. */
  csv: { url: string; filename: string | null } | null;
  /** Notes of the API, e.g. a window cut short. */
  warnings: string[];
  meta: SearchConversationsMeta;
}
