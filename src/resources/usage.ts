import type { CallOptions, Transport } from "../core/http.js";
import type {
  UsageActors,
  UsageConversations,
  UsageConversationsParams,
  UsageMessages,
  UsageMessagesParams,
  UsagePeriod,
  UsageRange,
  UsageSummary,
} from "../core/usage-contract.js";

/**
 * `/v1/usage`: messages, conversations and credits of one workspace, each with its `workspaceId`. A credential that
 * covers several workspaces needs the client's `workspace` option (else `InvalidRequestError`, with the workspaces in
 * `details.available`); an OAuth credential needs the dashboard there.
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
  async actors(range: UsageRange = {}, options: CallOptions = {}): Promise<UsageActors> {
    return this.transport.data("getUsageActors", { query: { startDate: range.startDate, endDate: range.endDate } }, options);
  }
}
