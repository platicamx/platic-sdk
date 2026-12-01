import { PlaticUsageError } from "../core/errors.js";
import type { CallOptions, Transport } from "../core/http.js";
import { paginate } from "../core/pagination.js";
import type {
  SearchConversationFilters,
  SearchConversationFiltersBody,
  SearchConversationResult,
  SearchConversationsBody,
  SearchConversationsMeta,
  SearchConversationsPage,
  SearchConversationsParams,
} from "../core/search-contract.js";

/** `/v1/search`: search across the workspace's conversations. */
export class Search {
  constructor(private readonly transport: Transport) {}

  /**
   * One page of the conversations that match words (`query`), meaning (`semanticQueries`) or both, with filters. Follow
   * `nextPageToken` like any other list; `total` says how many match. It only reads, so it is repeated after a
   * failure; waits up to 130 s by default.
   */
  async conversations(params: SearchConversationsParams = {}, options: CallOptions = {}): Promise<SearchConversationsPage> {
    const page = pageOf(params.pageToken);
    const answer = await this.transport.data("searchConversations", { body: bodyOf(params, page) }, options);
    const { results, success: _success, warnings, export: exported, ...rest } = answer as typeof answer & { export?: unknown; downloadUrl?: unknown };
    const meta = rest as SearchConversationsMeta;
    const pagination = answer.pagination;
    const current = typeof pagination?.currentPage === "number" ? pagination.currentPage : page;
    const size = typeof pagination?.pageSize === "number" ? pagination.pageSize : (params.limit ?? 10);
    const window = typeof pagination?.candidateWindow === "number" ? pagination.candidateWindow : (params.candidateLimit ?? 250);
    const fits = (current + 1) * size <= window;
    return {
      data: Array.isArray(results) ? results : [],
      nextPageToken: pagination?.hasNextPage === true && fits ? `p:${current + 1}` : null,
      total: typeof answer.totalFound === "number" ? answer.totalFound : 0,
      totalIsExact: answer.totalRelation === "exact" || answer.totalRelation === "eq",
      csv: csvOf(exported, (answer as { downloadUrl?: unknown }).downloadUrl),
      warnings: Array.isArray(warnings) ? warnings.filter((w): w is string => typeof w === "string") : [],
      meta,
    };
  }

  /** Every conversation that matches, page after page, up to `candidateLimit`. */
  iterate(params: Omit<SearchConversationsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<SearchConversationResult, void, undefined> {
    return paginate((pageToken) => this.conversations({ ...params, pageToken }, options));
  }
}

function pageOf(pageToken: string | undefined): number {
  if (pageToken === undefined || pageToken === "") return 1;
  const page = pageToken.startsWith("p:") ? Number(pageToken.slice(2)) : NaN;
  if (!Number.isSafeInteger(page) || page < 1) throw new PlaticUsageError("search.conversations: pageToken is not a nextPageToken of search.conversations");
  return page;
}

function csvOf(exported: unknown, downloadUrl: unknown): SearchConversationsPage["csv"] {
  const info = exported && typeof exported === "object" ? (exported as { url?: unknown; filename?: unknown }) : {};
  const url = typeof info.url === "string" ? info.url : typeof downloadUrl === "string" ? downloadUrl : null;
  if (!url) return null;
  return { url, filename: typeof info.filename === "string" ? info.filename : null };
}

/** Leaves out what was not given, so the API applies its defaults. */
function defined<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

function filtersOf(filters: SearchConversationFilters | undefined): SearchConversationFiltersBody | undefined {
  if (!filters) return undefined;
  return defined({
    start_date: filters.startDate,
    end_date: filters.endDate,
    date_field: filters.dateField,
    tags: filters.tags,
    platforms: filters.platforms,
    exclude_platforms: filters.excludePlatforms,
    topics: filters.topics,
    statuses: filters.statuses,
    agents: filters.agents,
    channel_ids: filters.channelIds,
    operations: filters.operations,
    owner_ids: filters.ownerIds,
    conversation_ids: filters.conversationIds,
    client_ids: filters.clientIds,
    phone_numbers: filters.phoneNumbers,
    has_phone: filters.hasPhone,
    is_finished: filters.isFinished,
  });
}

function bodyOf(params: SearchConversationsParams, page: number): SearchConversationsBody {
  const response = defined({
    fields: params.fields,
    include_results: params.includeResults,
    include_analytics: params.includeAnalytics,
    include_engine_metadata: params.includeEngineMetadata,
    create_search_cache: params.createSearchCache,
    max_snippet_chars: params.maxSnippetChars,
    max_content_chars: params.maxContentChars,
  });
  const ranking = params.ranking
    ? defined({ lexical_weight: params.ranking.lexicalWeight, semantic_weight: params.ranking.semanticWeight, rrf_k: params.ranking.rrfK })
    : undefined;
  const exportCsv = typeof params.exportCsv === "object" ? defined({ fields: params.exportCsv.fields, max_rows: params.exportCsv.maxRows }) : params.exportCsv;
  return defined({
    query: params.query,
    semantic_queries: params.semanticQueries,
    mode: params.mode,
    kind: params.kind,
    filters: filtersOf(params.filters),
    page: page === 1 ? undefined : page,
    page_size: params.limit,
    candidate_limit: params.candidateLimit,
    semantic_score_threshold: params.semanticScoreThreshold,
    ranking,
    response: Object.keys(response).length > 0 ? response : undefined,
    export_csv: exportCsv,
  });
}
