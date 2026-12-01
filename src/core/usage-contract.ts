/*
 * Types of `/v1/usage`, written by hand from the API's route handlers: the routes have no OpenAPI yet. Every answer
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

/** `usage.actors`: who sent the messages of a workspace: by kind, and by user of the workspace. */
export interface UsageActors {
  workspaceId: string;
  billingPeriod: UsageBillingPeriod;
  actors: {
    range: UsageBillingPeriod;
    freshness: { source: "daily_aggregations"; lastUpdated: string | null; expectedLagSeconds: number };
    actorTypes: Array<{ actorType: string; messages: number }>;
    workspaceUsers: Array<{ userId: string; email: string | null; messages: number }>;
    summary: { totalMessages: number };
  };
}
