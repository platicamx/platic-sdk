import { PlaticUsageError } from "../core/errors.js";
import type { CallOptions, Transport } from "../core/http.js";
import type {
  UsageActors,
  UsageActorsParams,
  UsageConversations,
  UsageConversationsParams,
  UsageCredentials,
  UsageDimension,
  UsageMessages,
  UsageMessagesParams,
  UsagePeriod,
  UsageQuery,
  UsageQueryCsv,
  UsageQueryParams,
  UsageQueryRange,
  UsageRange,
  UsageSummary,
} from "../core/usage-contract.js";

/** The dimensions `usage.query` filters by, in the order they are sent. */
const DIMENSIONS: readonly UsageDimension[] = ["origin", "channelType", "channelId", "agent", "rootAgent", "credential", "actingUser", "actingVia", "status", "type"];

/**
 * `/v1/usage`: messages, conversations and credits of one workspace, each with its `workspaceId`. A credential that
 * covers several workspaces needs the client's `workspace` option (else `InvalidRequestError`, with the workspaces in
 * `details.available`); an OAuth credential needs the dashboard there.
 *
 * Breakdowns by person and by key (`actors` users, `query` by `actingUser` or `credential`, `credentials`) are for
 * whoever holds the plan and billing permission; anyone else gets their own rows and the totals, and `restrictedTo`
 * says so.
 */
export class Usage {
  constructor(private readonly transport: Transport) {}

  /** Messages, comments and conversations of the range (default: the current billing period). */
  async summary(range: UsageRange = {}, options: CallOptions = {}): Promise<UsageSummary> {
    return this.transport.data("getUsageSummary", { query: { startDate: range.startDate, endDate: range.endDate } }, options);
  }

  /** The plan and the current billing period. */
  async period(options: CallOptions = {}): Promise<UsagePeriod> {
    return this.transport.data("getUsagePeriod", {}, options);
  }

  /** Messages by day and by group (`groupBy`), with their cost for workspaces that are not enterprise. */
  async messages(params: UsageMessagesParams = {}, options: CallOptions = {}): Promise<UsageMessages> {
    const query = { startDate: params.startDate, endDate: params.endDate, groupBy: params.groupBy, mode: params.mode, universe: params.universe };
    return this.transport.data("getUsageMessages", { query }, options);
  }

  /** Conversations in total and by day, broken down by `breakdown`. */
  async conversations(params: UsageConversationsParams = {}, options: CallOptions = {}): Promise<UsageConversations> {
    const query = { startDate: params.startDate, endDate: params.endDate, breakdown: params.breakdown };
    return this.transport.data("getUsageConversations", { query }, options);
  }

  /** Who sent the messages of the range: by kind of sender, and by user of the workspace. */
  async actors(params: UsageActorsParams = {}, options: CallOptions = {}): Promise<UsageActors> {
    return this.transport.data("getUsageActors", { query: { startDate: params.startDate, endDate: params.endDate, universe: params.universe } }, options);
  }

  /**
   * Messages of the range by day or hour and by one dimension: origin, channel type, channel, agent, root agent, key,
   * person, how they acted, status or type. A breakdown that did not exist yet on some days of the range counts those
   * days as «Sin dato» and says from when it exists in `dimensionsSince`. A combination the aggregates cannot answer
   * exactly is `InvalidRequestError` `UNSUPPORTED_COMBINATION`.
   */
  async query(params: UsageQueryParams = {}, options: CallOptions = {}): Promise<UsageQuery> {
    return this.transport.data("queryUsage", { query: queryOf(params) }, options);
  }

  /** The same rows as `query`, as the CSV file the API exports. */
  async queryCsv(params: UsageQueryParams = {}, options: CallOptions = {}): Promise<UsageQueryCsv> {
    const answer = await this.transport.text("queryUsage", { query: { ...queryOf(params), format: "csv" } }, "text/csv", options);
    return {
      csv: answer.text,
      filename: filenameOf(answer.headers.get("content-disposition")),
      dimensionsSince: answer.headers.get("x-dimensions-since") || null,
    };
  }

  /** The workspace's API keys and OAuth clients with their use: last use, and requests and errors per day and route. */
  async credentials(range: UsageQueryRange = {}, options: CallOptions = {}): Promise<UsageCredentials> {
    return this.transport.data("getUsageCredentials", { query: { start: range.start, end: range.end } }, options);
  }
}

function queryOf(params: UsageQueryParams): Record<string, string | undefined> {
  const groupBy = typeof params.groupBy === "string" ? [params.groupBy] : params.groupBy;
  const query: Record<string, string | undefined> = {
    start: params.start,
    end: params.end,
    groupBy: groupBy && groupBy.length > 0 ? groupBy.join(",") : undefined,
    universe: params.universe,
  };
  for (const dimension of DIMENSIONS) {
    const values = params.filters?.[dimension];
    if (values === undefined) continue;
    if (!Array.isArray(values)) throw new PlaticUsageError(`usage.query: filters.${dimension} must be a list of values`);
    // The API reads each filter as a comma-separated list: a value with a comma would become two.
    for (const value of values) {
      if (typeof value !== "string" || value === "" || value.includes(",")) {
        throw new PlaticUsageError(`usage.query: each value of filters.${dimension} must be a text without commas`);
      }
    }
    query[dimension] = values.length > 0 ? values.join(",") : undefined;
  }
  return query;
}

/** `filename` of a `Content-Disposition` header. */
function filenameOf(header: string | null): string | null {
  const match = header ? /filename="?([^";]+)"?/i.exec(header) : null;
  return match ? match[1]! : null;
}
