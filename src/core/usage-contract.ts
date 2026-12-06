/*
 * Types of `/v1/usage`, written by hand from the API's route handlers: the routes have no OpenAPI schema yet. Every answer
 * comes in the envelope, with `data` the metrics of one workspace. Fields the API adds later reach you at runtime even
 * when they are not typed here.
 */

/**
 * A range of dates, ISO 8601 with an offset. Default: the current billing period (the subscription's, or the calendar
 * month in Mexico City).
 */
export interface UsageRange {
  startDate?: string;
  endDate?: string;
}

/** A billing period, ISO 8601. */
export interface UsageBillingPeriod {
  startDate: string;
  endDate: string;
}

/** How fresh the numbers are: they come from daily aggregates. */
export interface UsageFreshness {
  source: "daily_aggregations" | "transactions";
  lastUpdated: string | null;
  expectedLagSeconds: number;
}

/** `usage.period`: the plan and the current billing period of a workspace. */
export interface UsagePeriod {
  workspaceId: string;
  /** `subscription`, `trial`, `enterprise`, … */
  billingType: string;
  plan: { name: string; credits: number };
  billingPeriod: UsageBillingPeriod;
  /** When the credits reset: the end of the period. */
  resetDate: string;
  /** Usage is counted from this moment on. */
  dataSince: string;
}

/**
 * Message counts. Enterprise workspaces have their own prices, so they carry no `creditsUsed` (nor the cost fields of
 * `usage.messages`).
 */
export interface UsageMessageTotals {
  /** Every message of the range, failed and non-billable ones included. */
  totalMessages: number;
  billableMessages: number;
  nonBillableMessages: number;
  failedMessages: number;
  serviceCount: number;
  /** The part of `serviceCount` that a person sent from the inbox. */
  humanServiceCount: number;
  campaignCount: number;
  /** Credits of the plan. */
  credits: number;
  creditsUsed?: number;
  totalChangePct: number | null;
  serviceChangePct: number | null;
  campaignChangePct: number | null;
}

/** Comment activity of the range; null when it could not be counted. */
export interface UsageComments {
  received: number | null;
  agentReplies: number | null;
}

/** Conversation counts of the range. */
export interface UsageConversationTotals {
  conversationCount: number;
  /** Conversations where a person took part. */
  assistedConversationCount: number;
  assistanceRequestCount: number;
  /** Share of conversations the agent handled alone, 0 to 1. */
  autonomyRate: number;
}

/** `usage.summary`: messages, comments and conversations of a workspace in the range. */
export interface UsageSummary {
  workspaceId: string;
  billingType: string;
  plan: { name: string; credits: number };
  billingPeriod: UsageBillingPeriod;
  range: UsageBillingPeriod;
  dataSince: string;
  messages: UsageMessageTotals;
  comments: UsageComments;
  conversations: UsageConversationTotals;
  freshness: {
    usage: UsageFreshness;
    conversations: { source: "daily_aggregations"; lastUpdated: string | null; expectedLagMinutes: number };
  };
  generatedAt: string;
}

/** How `usage.messages` groups the messages. */
export type UsageGroupBy = "type" | "channel" | "templateCategory" | "campaign" | "status" | "country";

/** Options of `usage.messages`. */
export interface UsageMessagesParams extends UsageRange {
  /** Default `type`. */
  groupBy?: UsageGroupBy;
  /**
   * `fast` (default) reads daily aggregates; `full` counts every transaction, for ranges up to 92 days. Enterprise
   * workspaces always read aggregates.
   */
  mode?: "fast" | "full";
  /** `all` (default) includes failed and non-billable messages in series and groups; `billable` only what is charged. */
  universe?: "all" | "billable";
}

/** The messages of one group, with their cost in centavos (MXN). Enterprise workspaces carry no cost fields. */
export interface UsageGroupTotal {
  group: string;
  messages: number;
  nonBillableMessages: number;
  creditsUsed?: number;
  includedValueCentavos?: number;
  overageCentavos?: number;
  changePct: number | null;
}

/** The counts of `usage.messages` and, for workspaces that are not enterprise, their cost in centavos (MXN). */
export interface UsageMessagesSummary extends UsageMessageTotals {
  includedUsedCentavos?: number;
  overageServiceBaseCentavos?: number;
  overageHumanServiceBaseCentavos?: number;
  overageMarketingBaseCentavos?: number;
  overageUtilityAuthBaseCentavos?: number;
  overageCampaignBaseCentavos?: number;
  overageBaseCentavos?: number;
  overageWithIvaCentavos?: number;
}

/** `usage.messages`: message usage of a workspace, by day and by group. */
export interface UsageMessages {
  workspaceId: string;
  billingPeriod: UsageBillingPeriod;
  dataSince: string;
  universe: "all" | "billable";
  usage: {
    planName: string;
    credits: number;
    mode: "fast" | "full";
    groupBy: UsageGroupBy;
    range: UsageBillingPeriod;
    freshness: UsageFreshness;
    series: Array<{ date: string; group: string; value: number }>;
    totalsByGroup: UsageGroupTotal[];
    summary: UsageMessagesSummary;
    comments: UsageComments;
  };
}

/** How `usage.conversations` breaks the conversations down. */
export type UsageConversationBreakdown = "platform" | "agent" | "channel" | "tag";

/** Options of `usage.conversations`. */
export interface UsageConversationsParams extends UsageRange {
  /** Default `platform`. */
  breakdown?: UsageConversationBreakdown;
}

/** `usage.conversations`: conversations of a workspace, in total and by day. */
export interface UsageConversations {
  workspaceId: string;
  billingPeriod: UsageBillingPeriod;
  conversations: {
    range: UsageBillingPeriod;
    freshness: { source: "daily_aggregations"; lastUpdated: string | null; expectedLagMinutes: number };
    summary: UsageConversationTotals;
    breakdown: {
      dimension: UsageConversationBreakdown;
      totals: Array<{ key: string; label: string; value: number }>;
      series: Array<{ date: string; key: string; label: string; value: number }>;
    };
  };
}

/** Options of `usage.actors`. */
export interface UsageActorsParams extends UsageRange {
  /** `all` (default) counts every message; `billable` only what is charged. */
  universe?: "all" | "billable";
}

/** `usage.actors`: who sent the messages of a workspace: by kind, and by user of the workspace. */
export interface UsageActors {
  workspaceId: string;
  billingPeriod: UsageBillingPeriod;
  /** Servers deployed before it do not send it. */
  universe?: "all" | "billable";
  actors: {
    range: UsageBillingPeriod;
    freshness: { source: "daily_aggregations"; lastUpdated: string | null; expectedLagSeconds: number };
    actorTypes: Array<{ actorType: string; messages: number }>;
    /** Without the plan and billing permission, only your own row. */
    workspaceUsers: Array<{ userId: string; email: string | null; messages: number }>;
    summary: { totalMessages: number };
    /** Days of the range that, asked in `all`, only had what was charged. */
    billableFallbackDays?: string[];
  };
  /** Present when `workspaceUsers` holds only your own row: you lack the plan and billing permission. */
  restrictedTo?: { workspaceUsers: "self" };
}

/**
 * A range of `usage.query` and `usage.credentials`. Each end is a Mexico City day (`2026-12-01`, the whole day) or an
 * ISO 8601 instant with an offset. Default: the current billing period.
 */
export interface UsageQueryRange {
  start?: string;
  end?: string;
}

/**
 * A dimension of `usage.query`. `agent` is the agent that answered (a subagent included), `rootAgent` the agent of
 * the conversation, `credential` the API key or OAuth client, `actingUser` the person of the team (directly, through
 * an assistant or with their key) and `actingVia` how they acted.
 */
export type UsageDimension = "origin" | "channelType" | "channelId" | "agent" | "rootAgent" | "credential" | "actingUser" | "actingVia" | "status" | "type";

/** What `usage.query` groups by: a time (`day` or `hour`), a dimension, or a time and a dimension. */
export type UsageQueryGroupKey = "day" | "hour" | UsageDimension;

/** Where a message came from: each message falls in exactly one. Open to new values. */
export type UsageOrigin =
  | "customer"
  | "agent"
  | "team_inbox"
  | "coexistence_echo"
  | "campaign"
  | "followup"
  | "comment_reply"
  | "api"
  | "api_chat"
  | "chat_module"
  | "inbox_panel"
  | "playground"
  | "platform_assistant"
  | "eval"
  | "other"
  | (string & {});

/** How a person of the team acted: in the app, through one of Platic's assistants, or with their key or connection. */
export type UsageActingVia = "direct" | "assistant" | "api";

/** Filters of `usage.query`: the values to keep, of one dimension (the one grouped by, or the only one read). */
export interface UsageQueryFilters {
  origin?: readonly UsageOrigin[];
  /** `whatsapp`, `instagram`, `webchat`, … */
  channelType?: readonly string[];
  /** Channel ids. */
  channelId?: readonly string[];
  /** Ids of the agents that answered. */
  agent?: readonly string[];
  /** Ids of the conversations' root agents. */
  rootAgent?: readonly string[];
  /** Ids of API keys or OAuth clients. */
  credential?: readonly string[];
  /** User ids of people of the team. */
  actingUser?: readonly string[];
  actingVia?: readonly UsageActingVia[];
  /** `sent`, `delivered`, `read`, `failed`, … */
  status?: readonly string[];
  /** `service`, `humanService`, `comment`, `campaign`. */
  type?: readonly string[];
}

/** Options of `usage.query` and `usage.queryCsv`. */
export interface UsageQueryParams extends UsageQueryRange {
  /**
   * One or two keys: `day` or `hour`, one dimension, or a time and one dimension (never two dimensions). By hour only
   * `origin` and `channelType`. Without it, one row with the total.
   */
  groupBy?: UsageQueryGroupKey | readonly UsageQueryGroupKey[];
  /** `all` (default) counts every message, in `messages`; `billable` only the units charged, in `units`. */
  universe?: "all" | "billable";
  /** Up to 50 values each, of the dimension grouped by (or the only one read). A value cannot contain a comma. */
  filters?: UsageQueryFilters;
}

/**
 * A row of `usage.query`: a column per `groupBy` key with its raw value (`day` `YYYY-MM-DD` in Mexico City, `hour`
 * `YYYY-MM-DDTHH:00` in the workspace's time zone), `{dimension}Label` with a readable name next to `origin`,
 * `channelId`, `agent`, `rootAgent`, `credential`, `actingUser` and `actingVia`, and the value in `messages`
 * (`universe=all`) or `units` (`universe=billable`). Messages from days before a breakdown existed come with the
 * dimension empty and the label «Sin dato».
 */
export interface UsageQueryRow {
  day?: string;
  hour?: string;
  messages?: number;
  units?: number;
  [column: string]: string | number | undefined;
}

/** `usage.query`: the messages of a workspace, by time and by one dimension. */
export interface UsageQuery {
  workspaceId: string;
  /** The range read, ISO 8601. */
  start: string;
  end: string;
  groupBy: UsageQueryGroupKey[];
  universe: "all" | "billable";
  /** The column with the value: `messages` or `units`. */
  valueColumn: "messages" | "units";
  /** The filter applied, as lists. */
  filters: Partial<Record<UsageDimension, string[]>>;
  /** Zone of the `hour` values: the workspace's, or America/Mexico_City. */
  timeZone: string;
  rows: UsageQueryRow[];
  /** Sum of the rows' values. */
  total: number;
  /**
   * First day with the breakdown asked for (`YYYY-MM-DD`), when the range starts before it; null otherwise. The
   * earlier days count as «Sin dato»: they are not filled in.
   */
  dimensionsSince: string | null;
  /** A dimension narrowed to your own rows: by person or by key without the plan and billing permission. */
  restrictedTo: Partial<Record<"actingUser" | "credential", "self">>;
  freshness: { source: "daily_aggregations" | "hourly_aggregations"; lastUpdated: string | null; expectedLagSeconds: number };
  generatedAt: string;
}

/** `usage.queryCsv`: the same rows as `usage.query`, as a CSV file. */
export interface UsageQueryCsv {
  /** The file: a header with the columns of the rows, in the same order, then a line per row. */
  csv: string;
  /** The name the API gives the file, `uso-{groupBy|total}-{start}-{end}.csv`. */
  filename: string | null;
  /** As in `usage.query`, from the `X-Dimensions-Since` header. */
  dimensionsSince: string | null;
}

/** One day of a credential's use, a Mexico City day. */
export interface UsageCredentialDay {
  date: string;
  requests: number;
  /** Answers with a status of 400 or more. */
  errors: number;
  /** Requests by route, `"GET /v1/agents"`; routes without a resource are `"GET other"`. */
  byRoute: Record<string, number>;
}

/** An API key or OAuth client of the workspace, with its use. Never its secret. */
export interface UsageCredential {
  credentialId: string;
  credentialType: "api_key" | "oauth" | null;
  name: string | null;
  active: boolean | null;
  /** The key's owner; null for OAuth clients. */
  ownerUserId: string | null;
  ownerEmail: string | null;
  createdAt: string | null;
  lastUsedAt: string | null;
  /** How it was last used: `api`, `mcp`, `sdk` or `oauth`. */
  lastClientKind: string | null;
  /** Every request since its use is counted. */
  requestsTotal: number;
  /** Requests and errors of the range. */
  requests: number;
  errors: number;
  days: UsageCredentialDay[];
}

/** `usage.credentials`: the workspace's API keys and OAuth clients with their use. */
export interface UsageCredentials {
  workspaceId: string;
  range: { start: string; end: string };
  /** `self` when only your own keys and clients are listed: you lack the plan and billing permission. */
  restrictedTo: "self" | null;
  credentials: UsageCredential[];
  generatedAt: string;
}
