import type { CurrentPublication, VersionSummary } from "../generated/types.js";
import type { AcceptCaseResult, Case, CaseEvent, CaseWebhookPayload, ConversationCaseSummary, Escalation, OpenCaseResult } from "../generated/support.js";

/*
 * Escalations and cases: what `openapi/support-v1.json` generates (src/generated/support.ts), with names for the
 * parts people use, plus the answers of an agent's escalations, which that document leaves open, written by hand from
 * the API's contract in its public shape: without ETags or revisions.
 */

export type {
  AcceptCaseCommand,
  AcceptCaseResult,
  AddCaseNoteCommand,
  AddCaseNoteResult,
  Case,
  CaseDetail,
  CaseEvent,
  CaseEventRecord,
  CaseRecord,
  CaseWebhookPayload,
  CloseCaseCommand,
  CloseCaseResult,
  ConnectAgentEscalationBody,
  ConversationCaseSummary,
  Escalation,
  EscalationInput,
  EscalationPatch,
  OpenCaseCommand,
  OpenCaseResult,
  SupportErrorCode,
  UpdateCaseCommand,
  UpdateCaseResult,
} from "../generated/support.js";

/** `low`, `normal`, `high` or `urgent`. */
export type CasePriority = Case["priority"];
/** `open` or `closed`; whether it was taken is `acceptedBy`. */
export type CaseStatus = Case["status"];
/** Who did something: `agent`, `user`, `api` (an API key) or `system` (the sweep). */
export type CaseActor = Case["openedBy"];
/**
 * Why it was closed: the three you may choose, or `expired` (its maximum life or its inactivity). `discarded` with
 * `closedBy.kind: "system"` is the sweep discarding one nobody took in its escalation's `untakenDiscardHours`.
 */
export type CaseCloseReason = NonNullable<Case["closeReason"]>;
/**
 * `lifecycle.untakenDiscardHours` of an escalation: a case nobody takes within that time (24 h, 48 h, 3 days or 7
 * days) is discarded, with a warning to its owners at half the time. `null` turns it off; without it, 72.
 */
export type UntakenDiscardHours = NonNullable<NonNullable<Escalation["lifecycle"]["untakenDiscardHours"]>>;
/**
 * One field an escalation collects. With `customFieldId` it is a field of the contact: its value fills the data
 * before `missing_fields`, and what is collected is written back to the contact per `sync`.
 */
export type EscalationField = Escalation["fields"][number];
/** `fill_empty` (the default) writes to the contact's field only when it is empty; `overwrite` always. */
export type EscalationFieldSync = NonNullable<EscalationField["sync"]>;
export type CaseEventKind = CaseEvent["kind"];
/** The log line of the warning: nobody has taken the case yet and it is discarded at `data.discardAt`. */
export type CaseDiscardWarnedEvent = Extract<CaseEvent, { kind: "discard_warned" }>;

/** `cases.create` opened a new case, or (`replayed`) a retry of the same call gave back the first one. */
export type CaseOpened = Extract<OpenCaseResult, { result: "opened" }>;
/**
 * The contact already has an open case of that escalation, in this conversation or another (`conversationId`):
 * nothing was opened. Add a note to it (`caseId`).
 */
export type CaseDuplicateOpen = Extract<OpenCaseResult, { result: "duplicate_open" }>;
/** The escalation requires fields that were not sent: nothing was opened. */
export type CaseMissingFields = Extract<OpenCaseResult, { result: "missing_fields" }>;
/**
 * The agent is not connected to that escalation, or it is archived or does not exist: nothing was opened. Only an
 * agent escalating gets it; `cases.create` never answers it.
 */
export type CaseEscalationNotLinked = Extract<OpenCaseResult, { result: "escalation_not_linked" }>;
/** The escalation has `allowManual: false`: only its agents escalate with it, never this API. Nothing was opened. */
export type CaseManualNotAllowed = Extract<OpenCaseResult, { result: "manual_not_allowed" }>;
/**
 * What opening, taking or closing did to the conversation (or comment thread): how many stay open, `operation` before
 * and after (`operationChanged`: the agent paused or replies again), and who was added to its owners (`ownersAdded`,
 * with `ownersAddedEmails`). On comments `post` says the same of the post; null on a DM.
 */
export type CaseConversationOutcome = AcceptCaseResult["conversation"];
/** `post` of `CaseConversationOutcome` on comments, with how many of its threads are paused for help. */
export type CasePostOutcome = NonNullable<CaseConversationOutcome["post"]>;
/** Who answers the conversation: `automatic` (the agent), `supervised` (a person) or `assistance` (paused for help). */
export type ConversationOperation = NonNullable<CaseConversationOutcome["operation"]>;

/**
 * `cases` of a conversation, a comment thread or a post as `/v1/conversations` and `/v1/posts` send it: `releasedAt`
 * is always present (when the last open one closed; null while one is open or if none ever closed), and the internal
 * `keys` never are. `untakenCount` counts the open ones nobody has taken; `attention` says whether it shows in the
 * inbox's Assistance folder.
 */
export type ConversationCases = Required<ConversationCaseSummary>;

// --- Webhooks ---

/** The webhook events of cases, as `webhooks.events()` lists them under `case`. */
export const CASE_WEBHOOK_EVENTS = ["case.created", "case.updated", "case.assigned", "case.note.created", "case.closed"] as const satisfies readonly CaseWebhookPayload["event"][];
export type CaseWebhookEvent = (typeof CASE_WEBHOOK_EVENTS)[number];
/**
 * `source` of what the sweep sends without anyone calling: `case.updated` when it warns that an untaken case is about
 * to be discarded (`changes.discardWarnedAt`), and `case.closed` when it discards or expires one.
 */
export const CASE_SWEEP_SOURCES = {
  discardWarned: "system.case.discard_warned",
  discarded: "system.case.discarded",
  expired: "system.case.expired",
} as const;
/** The body of one case event: `CaseWebhookPayloadOf<"case.closed">`. */
export type CaseWebhookPayloadOf<E extends CaseWebhookEvent> = Extract<CaseWebhookPayload, { event: E }>;
/** `data.conversation` of `case.closed`: what the close did to the conversation, with user ids only (no emails). */
export type CaseWebhookConversationOutcome = CaseWebhookPayloadOf<"case.closed">["data"]["conversation"];

// --- An agent's escalations ---

/** One escalation an agent is connected to, in `assistance.escalations` of its version. */
export interface AgentEscalationLink {
  escalationId: string;
  enabled: boolean;
}

/** `agents.escalations.list`: the connections of the published version, in order. */
export interface AgentEscalationLinks {
  agentId: string;
  /** The published version the connections come from. */
  versionId: string;
  /** That version, published. */
  publication: { versionId: string; number: number };
  /** `assistance.enabled`: with it off the agent never escalates, whatever is connected. */
  assistanceEnabled: boolean;
  items: AgentEscalationLink[];
}

/** `connect` and `disconnect`: the connections after the change, the version created and the publication. */
export interface AgentEscalationLinkChange {
  /** False when it already was so: no version, no publication. */
  changed: boolean;
  items: AgentEscalationLink[];
  /** The version created, or the published one when nothing changed. */
  version: VersionSummary;
  publication: CurrentPublication;
}
