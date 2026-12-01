import type { ErrorCode, EvalLaunchDetail } from "../generated/types.js";
import type { FileErrorCode } from "../generated/files.js";
import type { SupportErrorCode } from "../generated/support.js";
import type { ChannelConnection } from "./channels-contract.js";
import type { FileJob } from "./files-contract.js";
import type { ReasoningEffort } from "./models-contract.js";

/** HTTP status of each error code of agents and evals (`details.code`), as the OpenAPI documents it. */
export const ERROR_STATUS: Readonly<Record<ErrorCode, number>> = {
  COPY_INCOMPLETE: 409,
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  AGENT_NOT_FOUND: 404,
  VERSION_NOT_FOUND: 404,
  NOT_PREVIOUSLY_PUBLISHED: 409,
  DRAFT_PENDING: 409,
  INVALID_CONFIG: 422,
  INVALID_SUBAGENT_LINK: 422,
  INVALID_ESCALATION: 422,
  UNSUPPORTED_REASONING_EFFORT: 422,
  MODEL_FALLBACKS_REQUIRE_OWN_KEY: 422,
  RATE_LIMITED: 429,
  EVAL_VERSION_NOT_FOUND: 404,
  EVAL_NOT_FOUND: 404,
  EVAL_CONFLICT: 409,
  EVAL_SUITE_STALE: 409,
  EVAL_SCENARIO_IN_USE: 409,
  EVAL_SCENARIO_READONLY: 409,
  EVAL_CAPACITY: 429,
  EVAL_ENGINE_UNAVAILABLE: 503,
  SUPPORT_SERVICE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
  TEMPORARILY_UNAVAILABLE: 503,
  CONFLICT: 409,
};

/**
 * Usual HTTP status of each error code of `/v1/files` and `/v1/agents/{agentId}/files`. The engine may answer some
 * with another status (`INVALID_INPUT` is also 422, `RESOURCE_NOT_ACCESSIBLE` also 404, `INTERNAL_ERROR` also 503),
 * so an error takes its class from the status it arrives with.
 */
export const FILE_ERROR_STATUS: Readonly<Record<FileErrorCode, number>> = {
  UNAUTHENTICATED: 401,
  RESOURCE_NOT_ACCESSIBLE: 403,
  INVALID_INPUT: 400,
  SIZE_LIMIT_EXCEEDED: 413,
  FILE_NOT_READY: 409,
  FILE_JOB_IN_PROGRESS: 409,
  QUOTA_EXCEEDED: 429,
  SHARED_FILE_REQUIRES_FILES_API: 409,
  ACTIVATION_POLICY_MISMATCH: 422,
  ACCEPTANCE_INCOMPLETE: 503,
  FILE_DELETED: 410,
  JOB_GONE: 410,
  CONTENT_REQUIRES_DOWNLOAD: 422,
  SOURCE_LIMIT_EXCEEDED: 422,
  STORAGE_LIMIT_EXCEEDED: 429,
  INVALID_UI_CONTEXT: 401,
  INVALID_CONTENT_TYPE: 422,
  INTERNAL_ERROR: 500,
  DOWNLOAD_NOT_READY: 409,
  DOWNLOAD_BLOCKED: 409,
  DOWNLOAD_GONE: 410,
  FILE_UNAVAILABLE: 409,
  DOWNLOAD_UNAVAILABLE: 503,
  SOURCE_UNAVAILABLE: 409,
  COPY_INCOMPLETE: 409,
  KNOWLEDGE_NOT_ENABLED: 409,
  KNOWLEDGE_ENGINE_UNAVAILABLE: 503,
  AGENT_NOT_FOUND: 404,
  TEMPORARILY_UNAVAILABLE: 503,
  CONFLICT: 409,
};

/**
 * HTTP status of each error code of `/v1/escalations`, `/v1/cases` and `/v1/agents/{agentId}/escalations`
 * (`details.code`), plus the two that an agent's escalations answer, which the support OpenAPI does
 * not list (the agents one does: they are in `ERROR_STATUS` too). Those routes also answer the agents codes of
 * `ERROR_STATUS` (`AGENT_NOT_FOUND`, `DRAFT_PENDING`, `INVALID_CONFIG`, …).
 */
export const SUPPORT_ERROR_STATUS: Readonly<Record<SupportApiErrorCode, number>> = {
  INVALID_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  ESCALATION_NOT_FOUND: 404,
  CASE_NOT_FOUND: 404,
  CONVERSATION_NOT_FOUND: 404,
  NOT_FOUND: 404,
  // An escalation links a contact custom field that does not exist, or whose type does not fit the field's `kind`:
  // `details.issues` says which.
  CUSTOM_FIELD_NOT_FOUND: 400,
  CUSTOM_FIELD_INCOMPATIBLE: 400,
  CASE_CLOSED: 409,
  ESCALATION_ARCHIVED: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  CONFLICT: 409,
  INTERNAL_ERROR: 500,
  TEMPORARILY_UNAVAILABLE: 503,
  // An agent's escalations: not in support-v1.json.
  INVALID_ESCALATION: 422,
  SUPPORT_SERVICE_UNAVAILABLE: 503,
};

/** Every stable error code of escalations, cases and an agent's escalations. */
export type SupportApiErrorCode = SupportErrorCode | "INVALID_ESCALATION" | "SUPPORT_SERVICE_UNAVAILABLE";

/**
 * HTTP status of each error code of `/v1/clients`, `/v1/conversations`, `/v1/messages` (scheduled messages and email
 * included), as the API answers it in `details.code`. Those routes also answer the codes every route has
 * (`INVALID_REQUEST`, `UNAUTHENTICATED`, `FORBIDDEN`, `INSUFFICIENT_SCOPE`, `WORKSPACE_NOT_FOUND`, `UPSTREAM_ERROR`,
 * `INTERNAL_ERROR`…), and codes that come with another status in some routes (`TAG_NOT_FOUND`: 400 for contacts, 422
 * for conversations; pausing and resuming pass through the codes of Platica's app, such as `AGENT_STOPPING`). The email
 * send also answers 4xx from the messaging service with their own status.
 */
export const MESSAGING_ERROR_STATUS: Readonly<Record<MessagingErrorCode, number>> = {
  CLIENT_NOT_FOUND: 404,
  CONVERSATION_NOT_FOUND: 404,
  SCHEDULED_MESSAGE_NOT_FOUND: 404,
  INVALID_PHONE_NUMBER: 400,
  INVALID_SCHEDULE: 400,
  CONVERSATION_BUSY: 409,
  INVALID_STATUS_TRANSITION: 409,
  SERVICE_WINDOW_CLOSED: 422,
  CONVERSATION_PHONE_MISSING: 422,
  UNSUPPORTED_MESSAGE_TYPE: 422,
  MULTIPLE_CONVERSATIONS_MATCH: 409,
  CHANNEL_MISMATCH: 409,
  CONTACT_INVALID: 409,
  MULTIPLE_CONTACTS_MATCH: 409,
  CONTACT_BLOCKED: 409,
  SCHEDULE_NOT_RESCHEDULABLE: 409,
  SCHEDULE_NOT_CANCELLABLE: 409,
  LEGACY_SCHEDULE_NOT_RESCHEDULABLE: 409,
  SCHEDULE_VERSION_CONFLICT: 409,
  LEGACY_TASK_ALREADY_DISPATCHED: 409,
  LEGACY_TASK_DELETE_FAILED: 502,
  EMAIL_CHANNEL_REQUIRED: 400,
  INVALID_RECIPIENT: 400,
  EMAIL_CONVERSATION_NOT_FOUND: 404,
  EMAIL_CHANNEL_UNAVAILABLE: 409,
  AGENT_UNAVAILABLE: 409,
  CONTACT_UNAVAILABLE: 409,
  EMAIL_RECIPIENT_SUPPRESSED: 409,
  EMAIL_REJECTED: 422,
  PAYMENT_REQUIRED: 402,
  AMBIGUOUS_CHANNEL: 409,
};

/** Every stable error code of contacts, conversations, messages, scheduled messages and email that has a single status. */
export type MessagingErrorCode =
  | "CLIENT_NOT_FOUND"
  | "CONVERSATION_NOT_FOUND"
  | "SCHEDULED_MESSAGE_NOT_FOUND"
  | "INVALID_PHONE_NUMBER"
  | "INVALID_SCHEDULE"
  | "CONVERSATION_BUSY"
  | "INVALID_STATUS_TRANSITION"
  | "SERVICE_WINDOW_CLOSED"
  | "CONVERSATION_PHONE_MISSING"
  | "UNSUPPORTED_MESSAGE_TYPE"
  | "MULTIPLE_CONVERSATIONS_MATCH"
  | "CHANNEL_MISMATCH"
  | "CONTACT_INVALID"
  | "MULTIPLE_CONTACTS_MATCH"
  | "CONTACT_BLOCKED"
  | "SCHEDULE_NOT_RESCHEDULABLE"
  | "SCHEDULE_NOT_CANCELLABLE"
  | "LEGACY_SCHEDULE_NOT_RESCHEDULABLE"
  | "SCHEDULE_VERSION_CONFLICT"
  | "LEGACY_TASK_ALREADY_DISPATCHED"
  | "LEGACY_TASK_DELETE_FAILED"
  | "EMAIL_CHANNEL_REQUIRED"
  | "INVALID_RECIPIENT"
  | "EMAIL_CONVERSATION_NOT_FOUND"
  | "EMAIL_CHANNEL_UNAVAILABLE"
  | "AGENT_UNAVAILABLE"
  | "CONTACT_UNAVAILABLE"
  | "EMAIL_RECIPIENT_SUPPRESSED"
  | "EMAIL_REJECTED"
  | "PAYMENT_REQUIRED"
  | "AMBIGUOUS_CHANNEL";

/**
 * Stable code of an error: one of the agents, evals, files, escalations and cases codes, one of the other routes (such
 * as `TOOL_NOT_FOUND`, `TAG_NOT_FOUND`, `CUSTOM_FIELD_NOT_FOUND`, `CUSTOM_FIELD_ALREADY_EXISTS`,
 * `CUSTOM_FIELD_LIMIT_REACHED`, `WEBHOOK_NOT_FOUND`, `WORKSPACE_NOT_FOUND`, `INSUFFICIENT_SCOPE`, `USE_WEBCHATS`,
 * `CHANNEL_TYPE_NOT_AVAILABLE`, `SHARE_LINK_NOT_AVAILABLE`, `CONNECTION_FINISHED` or `CONNECTION_NOT_FOUND`), one
 * derived from the status when the answer names none, or `UNEXPECTED_RESPONSE` when the answer is not the API's or does
 * not carry what the call returns.
 */
export type ApiErrorCode = ErrorCode | FileErrorCode | SupportApiErrorCode | MessagingErrorCode | "UNEXPECTED_RESPONSE" | (string & {});

/**
 * One validation problem: where (`path`, relative to the body or the section; empty for the whole body) and what.
 * Answers that write the path as text (`config.launcher.size`, `allowedDomains.0`, `$` for the whole body, as
 * `/v1/webchats` does) are read into the same list (`["config", "launcher", "size"]`, `["allowedDomains", 0]`, `[]`).
 */
export interface ApiErrorIssue {
  path: Array<string | number>;
  message: string;
  /** Web chats: the kind of problem (`too_big`, `unrecognized_keys`, `image_unprocessable`…). */
  code?: string;
}

/** `details` of an error answer, always an object. Only the fields the answer carried are set. */
export interface ApiErrorDetails {
  code?: string;
  message?: string;
  issues?: ApiErrorIssue[];
  /** `EVAL_SCENARIO_IN_USE`: the suites that still list the scenario. */
  suiteIds?: string[];
  /** Files: the fields that were refused, such as `refresh` or `schedule.activateAt`. */
  fields?: string[];
  fileId?: string;
  uploadId?: string;
  operationId?: string;
  /**
   * `agents.copy` answered `503 KNOWLEDGE_ENGINE_UNAVAILABLE`: the copy was created, inactive, without all its
   * knowledge. Its id. `agentTemplates.install` failed after creating the agent (a draft without its pending items):
   * delete it or finish it in Platica before installing again.
   */
  agentId?: string;
  /**
   * `chat.send` answered 502 or 504: the chat of the turn (`chat_…`). The agent may still have answered: read it with
   * `chat.get` before sending the turn again.
   */
  conversationId?: string;
  /** @deprecated The API no longer answers `CONNECT_IN_PLATICA`: every channel type it connects starts a connection. */
  connectUrl?: string;
  /**
   * `channels.connect` answered `409 CHANNEL_TYPE_NOT_AVAILABLE` (Telegram, SMS, voice): Platica's list of channels,
   * where the type shows as coming soon.
   */
  channelsUrl?: string;
  /**
   * What to do instead, in English: the channels conflicts (`USE_WEBCHATS`, whose web chat is created with
   * `webchats.create`; `CHANNEL_TYPE_NOT_AVAILABLE`; `USE_CONNECTIONS`).
   */
  nextStep?: string;
  /**
   * `403 INSUFFICIENT_SCOPE`: the OAuth scope the operation needs (`platic:write` for a change made with a read-only
   * token). The `WWW-Authenticate` header says it too.
   */
  requiredScope?: string;
  /** Channels, `409 MANAGE_IN_PLATICA`: the screen of Platica that manages that mailbox. */
  manageUrl?: string;
  /** Cases: the case of `CASE_CLOSED`, or the one an earlier call opened (`IDEMPOTENCY_KEY_REUSED`). */
  caseId?: string;
  /** `INVALID_ESCALATION`: each escalation that cannot be connected to the agent, and why. */
  escalations?: Array<{ escalationId: string; reason: "not_found" | "archived" }>;
  /** `UNSUPPORTED_REASONING_EFFORT`: the model whose effort was refused, without its route or suffix (`gpt-6.1-sol`). */
  model?: string;
  /** `UNSUPPORTED_REASONING_EFFORT`: the effort its suffix asked for (`none`). */
  effort?: ReasoningEffort;
  /** `UNSUPPORTED_REASONING_EFFORT`: the efforts that model accepts, from least to most. */
  supportedEfforts?: ReasoningEffort[];
  /** Templates, `WABA_REQUIRED` and `WABA_NOT_FOUND`: the WhatsApp Business accounts of the workspace, to send one as `wabaId`. */
  available?: string[];
  /**
   * Templates, the errors about the WhatsApp Business account (`WHATSAPP_TOKEN_INVALID`, `WHATSAPP_PERMISSION_DENIED`,
   * `WHATSAPP_ACCOUNT_RESTRICTED`, `RATE_LIMITED`): Meta's error code, when Meta gave one (`190` is an expired token).
   */
  metaCode?: number;
  /** Templates: what Meta said about the failure, one line, without credentials. */
  upstreamMessage?: string;
  /** Templates, `TEMPLATE_NOT_FOUND` and `TEMPLATE_NOT_APPROVED`: the language asked for, or of the version. */
  language?: string;
  /** Templates, `TEMPLATE_NOT_FOUND` (and `TEMPLATE_LANGUAGE_REQUIRED`): the language versions the name has. */
  languages?: string[];
  /** Templates, `TEMPLATE_NOT_APPROVED`, and `TEMPLATE_NOT_FOUND` of a campaign: the template's name. */
  name?: string;
  /**
   * Templates, `TEMPLATE_NOT_APPROVED` and `TEMPLATE_NOT_EDITABLE`: Meta's status of the version (`PENDING`,
   * `REJECTED`…). Agent templates, `AGENT_TEMPLATE_SETUP_CLOSED`: how the list was closed (`completed` or `dismissed`).
   */
  status?: string;
  /** Templates, `WABA_NOT_FOUND`: the WhatsApp Business account asked for. */
  requested?: string;
  /** `MULTIPLE_CONTACTS_MATCH`: the contacts that share the email, to read, change or delete the one you want by id. */
  clientIds?: string[];
  /** `TAG_NOT_FOUND` (contacts, conversations): the tags that do not exist in the workspace. */
  invalidTags?: string[];
  /** `TAG_NOT_FOUND` of a conversation: the workspace's tags. */
  availableTags?: string[];
  /** `AMBIGUOUS_CHANNEL`: the workspaces where the channel exists (send `workspace`); `CHANNEL_NOT_FOUND`, `CHANNEL_UNAVAILABLE`, `EMAIL_CHANNEL_UNAVAILABLE`: the channel. */
  workspaces?: string[];
  channelId?: string;
  /** `SCHEDULE_NOT_RESCHEDULABLE` and `SCHEDULE_NOT_CANCELLABLE` use `status`: the scheduled message's current status (`sent`, `processing`…). */
  [key: string]: unknown;
}

/** Base of every error the SDK throws. */
export class PlaticError extends Error {
  override name = "PlaticError";
}

/** The SDK was called in a way it cannot send, for example without a required id. Nothing was sent. */
export class PlaticUsageError extends PlaticError {
  override name = "PlaticUsageError";
}

/** Where a request was when it failed. */
export interface RequestInfo {
  /** The SDK's name of the operation, such as `updateDraft`. */
  operation: string;
  method: string;
  path: string;
  /** How many times the request was sent. */
  attempts: number;
}

/** The caller's AbortSignal stopped the request. It is not retried. */
export class PlaticAbortError extends PlaticError {
  override name = "PlaticAbortError";
  constructor(
    message: string,
    readonly request: RequestInfo,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/**
 * No answer arrived: the network failed or every attempt timed out. A change may have been applied: read the
 * resource before trying again.
 */
export class PlaticConnectionError extends PlaticError {
  override name = "PlaticConnectionError";
  constructor(
    message: string,
    readonly request: RequestInfo,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/** Every attempt exceeded `timeoutMs`. */
export class PlaticTimeoutError extends PlaticConnectionError {
  override name = "PlaticTimeoutError";
}

/** The API answered with an error. `code` is stable; `message` is for people. */
export class PlaticApiError extends PlaticError {
  override name = "PlaticApiError";
  /** HTTP status. */
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: ApiErrorDetails;
  /** `Retry-After` of the answer, in milliseconds. */
  readonly retryAfterMs: number | null;
  /** `WWW-Authenticate` of a 401, kept for OAuth clients. */
  readonly wwwAuthenticate: string | null;

  constructor(
    status: number,
    read: { code: ApiErrorCode; message: string; details: ApiErrorDetails },
    readonly request: RequestInfo,
    headers: Headers,
  ) {
    super(read.message);
    this.status = status;
    this.code = read.code;
    this.details = read.details;
    this.retryAfterMs = parseRetryAfter(headers.get("retry-after"));
    this.wwwAuthenticate = headers.get("www-authenticate");
  }
}

/**
 * 400: the request does not follow the contract (`INVALID_REQUEST`, `INVALID_INPUT` in files), and 413
 * `SIZE_LIMIT_EXCEEDED`. `issues` lists each problem when the API names them. A `pageToken` sent with other filters,
 * or by a client with another `workspace` than the one that got it (contacts, conversations, chats, campaigns and
 * their audience, posts and comment threads, scheduled messages), is `INVALID_REQUEST` too, and so is a read without
 * the client's `workspace` option by a credential that covers several workspaces (`details.available` lists them;
 * contacts: `clients.get` and `clients.delete` too). `INVALID_SCHEDULE` is a `delay` out of range or a `scheduleTime`
 * that is invalid, past or over 30 days ahead (`issues` names `delay` or `scheduleTime`), and `INVALID_PHONE_NUMBER` a
 * phone number the API cannot use.
 * Custom fields also answer `CUSTOM_FIELD_LIMIT_REACHED` (`details.limit`, 25 active fields).
 */
export class InvalidRequestError extends PlaticApiError {
  override name = "InvalidRequestError";
  get issues(): ApiErrorIssue[] {
    return this.details.issues ?? [];
  }
  /** The workspace ids the credential can use, when the request needed one (`workspace` option) or named one it cannot. Empty otherwise. */
  get available(): string[] {
    return this.details.available ?? [];
  }
  /** Files: the fields that were refused. */
  get fields(): string[] {
    return this.details.fields ?? [];
  }
}
/** 401 `UNAUTHENTICATED`: missing, wrong, revoked or expired credential. */
export class AuthenticationError extends PlaticApiError {
  override name = "AuthenticationError";
}
/**
 * 403: the credential is valid but may not do this (role, module, owner of the agent, a file you cannot see), or
 * `INSUFFICIENT_SCOPE`: an OAuth token without the scope the operation needs (`requiredScope`; re-authorize asking for
 * it).
 */
export class PermissionDeniedError extends PlaticApiError {
  override name = "PermissionDeniedError";
  /** For `INSUFFICIENT_SCOPE`: the scope the operation needs, such as `platic:write`. Null for other errors. */
  get requiredScope(): string | null {
    return this.details.requiredScope ?? null;
  }
}
/**
 * 404: `AGENT_NOT_FOUND`, `VERSION_NOT_FOUND`, `TOOL_NOT_FOUND`, `CHANNEL_NOT_FOUND`, `CONNECTION_NOT_FOUND`,
 * `TAG_NOT_FOUND`, `CUSTOM_FIELD_NOT_FOUND`, `WEBHOOK_NOT_FOUND`, `WORKSPACE_NOT_FOUND`, `CLIENT_NOT_FOUND`,
 * `CONVERSATION_NOT_FOUND`, `SCHEDULED_MESSAGE_NOT_FOUND`, `EMAIL_CONVERSATION_NOT_FOUND`…, also for something of
 * another workspace.
 */
export class NotFoundError extends PlaticApiError {
  override name = "NotFoundError";
}
/** 410, files: `FILE_DELETED` (the file was deleted), `JOB_GONE`, `DOWNLOAD_GONE`. */
export class GoneError extends NotFoundError {
  override name = "GoneError";
}
/**
 * 409: `CONFLICT` (the resource kept changing while it was being saved: try again), `NOT_PREVIOUSLY_PUBLISHED`
 * (rollback to a version never published), `DRAFT_PENDING`, `COPY_INCOMPLETE`, the eval conflicts
 * (`EVAL_SCENARIO_IN_USE` names the suites in `suiteIds`), in files `FILE_JOB_IN_PROGRESS`, `SOURCE_UNAVAILABLE`,
 * `FILE_NOT_READY` and the download conflicts, and in channels `USE_WEBCHATS` (a web chat or a web page is created with
 * `webchats.create`; a web page is `mode: "page"`), `CHANNEL_TYPE_NOT_AVAILABLE` (Telegram, SMS and voice;
 * `details.channelsUrl`) and `USE_CONNECTIONS` (a channel is connected with `channels.connect`), each with
 * `details.nextStep`, `SHARE_LINK_NOT_AVAILABLE` (renewing the link of a `wizard` connection, which has none),
 * `CONNECTION_FINISHED` (`details.status`: an expired or cancelled connection cannot be renewed), `CONNECTION_INSTALLING`
 * and `MANAGE_IN_PLATICA` (a mailbox; `details.manageUrl`), in custom fields `CUSTOM_FIELD_ALREADY_EXISTS`
 * (`details.id`), and in web chats `WEBCHAT_CONFLICT` (the web chat service cannot make that change in the web
 * chat's current state), and in cases `CASE_CLOSED` (taking, changing or noting a closed one; `caseId`),
 * `ESCALATION_ARCHIVED` and `IDEMPOTENCY_KEY_REUSED`, in templates `LEGACY_PROVIDER`, `TEMPLATE_NOT_EDITABLE`
 * (`details.status`) and the WhatsApp account errors (`WHATSAPP_TOKEN_INVALID`, `WHATSAPP_PERMISSION_DENIED`,
 * `WHATSAPP_ACCOUNT_RESTRICTED`), and in agent templates `AGENT_TEMPLATE_UNAVAILABLE`,
 * `AGENT_TEMPLATE_SETUP_INCOMPLETE` and `AGENT_TEMPLATE_SETUP_CLOSED` (`details.status`), and in conversations
 * `NOT_A_CONVERSATION` (a comment thread), `CASE_OPEN`, `NO_ACTIVE_AGENT`, `CONVERSATION_CLOSED`, `AGENT_STOPPING`,
 * `CONVERSATION_BUSY` (the agent is answering while the conversation is being expired) and `INVALID_STATUS_TRANSITION`,
 * in contacts and messages `MULTIPLE_CONTACTS_MATCH` (`details.clientIds`), `CONTACT_BLOCKED`, `CONTACT_INVALID`,
 * `MULTIPLE_CONVERSATIONS_MATCH`, `CHANNEL_MISMATCH`, `AMBIGUOUS_CHANNEL`, the scheduled message ones
 * (`SCHEDULE_NOT_RESCHEDULABLE` and `SCHEDULE_NOT_CANCELLABLE` with `details.status`, `LEGACY_SCHEDULE_NOT_RESCHEDULABLE`,
 * `SCHEDULE_VERSION_CONFLICT`, `LEGACY_TASK_ALREADY_DISPATCHED`) and the email ones (`EMAIL_CHANNEL_UNAVAILABLE`,
 * `AGENT_UNAVAILABLE`, `CONTACT_UNAVAILABLE`, `EMAIL_RECIPIENT_SUPPRESSED`). Never retried by the SDK, except `AGENT_STOPPING` by `conversations.resume`.
 */
export class ConflictError extends PlaticApiError {
  override name = "ConflictError";
  /** For `EVAL_SCENARIO_IN_USE`: the suites that still list the scenario. Null for other conflicts. */
  get suiteIds(): string[] | null {
    return this.details.suiteIds ?? null;
  }
  /** @deprecated The API no longer answers `CONNECT_IN_PLATICA`; always null from it. */
  get connectUrl(): string | null {
    return this.details.connectUrl ?? null;
  }
  /** For `CHANNEL_TYPE_NOT_AVAILABLE`: Platica's list of channels. Null for other conflicts. */
  get channelsUrl(): string | null {
    return this.details.channelsUrl ?? null;
  }
  /** For `MULTIPLE_CONTACTS_MATCH`: the contacts that share the email. Empty for other conflicts. */
  get clientIds(): string[] {
    return this.details.clientIds ?? [];
  }
  /** For `SCHEDULE_NOT_RESCHEDULABLE` and `SCHEDULE_NOT_CANCELLABLE`: the message's current status. Null for other conflicts. */
  get scheduledStatus(): string | null {
    return typeof this.details.status === "string" ? this.details.status : null;
  }
  /** For `CASE_CLOSED` and a case's `IDEMPOTENCY_KEY_REUSED`: the case. Null for other conflicts. */
  get caseId(): string | null {
    return this.details.caseId ?? null;
  }
}
/**
 * 422: `INVALID_CONFIG` or `INVALID_SUBAGENT_LINK` (the config does not validate; `issues` lists each problem), and
 * the files 422s (`ACTIVATION_POLICY_MISMATCH`, `CONTENT_REQUIRES_DOWNLOAD`, `SOURCE_LIMIT_EXCEEDED`,
 * `INVALID_CONTENT_TYPE`), and `INVALID_ESCALATION` (connecting an escalation that does not exist or is archived;
 * `escalations`), and in messages `SERVICE_WINDOW_CLOSED` (the contact's 24-hour window is closed: send a template),
 * `CONVERSATION_PHONE_MISSING`, `UNSUPPORTED_MESSAGE_TYPE`, `EMAIL_REJECTED` and `POST_CONVERSATION`, and
 * `TAG_NOT_FOUND` of a conversation (`invalidTags`, `availableTags`). Saving an agent's config (creating an agent or a subagent, changing, replacing or
 * restoring the draft) may also answer `UNSUPPORTED_REASONING_EFFORT` (the effort suffix of `model` or of a
 * `fallbackModels` entry is one that model does not accept: `details.model`, `details.effort` and
 * `supportedEfforts`) and `MODEL_FALLBACKS_REQUIRE_OWN_KEY` (adding a fallback the agent did not have, in
 * `fallbackModels`, needs a provider key `connected` in `aiProviders`; keeping, removing or reordering the
 * ones it has always works).
 */
export class InvalidConfigError extends InvalidRequestError {
  override name = "InvalidConfigError";
  /** For `INVALID_ESCALATION`: each escalation that cannot be connected, and why. Empty for other errors. */
  get escalations(): NonNullable<ApiErrorDetails["escalations"]> {
    return this.details.escalations ?? [];
  }
  /** For `UNSUPPORTED_REASONING_EFFORT`: the efforts the model accepts, from least to most. Empty for other errors. */
  get supportedEfforts(): ReasoningEffort[] {
    return this.details.supportedEfforts ?? [];
  }
}
/** 429 `RATE_LIMITED`; in files also `QUOTA_EXCEEDED` and `STORAGE_LIMIT_EXCEEDED`, in AI providers `VERIFICATION_RATE_LIMITED`. */
export class RateLimitError extends PlaticApiError {
  override name = "RateLimitError";
}
/** 500 `INTERNAL_ERROR`: unexpected failure. */
export class InternalServerError extends PlaticApiError {
  override name = "InternalServerError";
}
/** 502, 503 or 504, `TEMPORARILY_UNAVAILABLE`, `KNOWLEDGE_ENGINE_UNAVAILABLE` and `SUPPORT_SERVICE_UNAVAILABLE` included. */
export class ServiceUnavailableError extends PlaticApiError {
  override name = "ServiceUnavailableError";
}

/**
 * The bytes of a large file did not reach the upload session the API opened. The file and its job exist
 * (`fileId`, `uploadId`) and wait for the bytes until the session expires, when the job fails with `UPLOAD_EXPIRED`.
 * `status` is the storage answer, or null when none arrived. The session URL is never kept in the error: it lets
 * anyone who has it upload.
 */
export class PlaticUploadError extends PlaticError {
  override name = "PlaticUploadError";
  constructor(
    message: string,
    readonly status: number | null,
    readonly fileId: string,
    readonly uploadId: string,
    readonly request: RequestInfo,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

/** `files.waitForJob` gave up: the job was not terminal within `timeoutMs`. It keeps running. */
export class FileJobTimeoutError extends PlaticError {
  override name = "FileJobTimeoutError";
  constructor(
    message: string,
    readonly fileId: string,
    readonly uploadId: string,
    /** The last state read, still not terminal. */
    readonly lastJob: FileJob,
    readonly waitedMs: number,
  ) {
    super(message);
  }
}

/** `agents.evals.runs.wait` gave up: the launch was not `completed` or `cancelled` within `timeoutMs`. It keeps running. */
export class EvalRunTimeoutError extends PlaticError {
  override name = "EvalRunTimeoutError";
  constructor(
    message: string,
    readonly agentId: string,
    readonly launchId: string,
    /** The last state read, still `queued` or `running`. */
    readonly lastLaunch: EvalLaunchDetail,
    readonly waitedMs: number,
  ) {
    super(message);
  }
}

/**
 * `channels.connections.wait` gave up: the connection did not reach `awaiting_selection` or an end within `timeoutMs`.
 * It goes on until it is completed, cancelled or expires.
 */
export class ChannelConnectionTimeoutError extends PlaticError {
  override name = "ChannelConnectionTimeoutError";
  constructor(
    message: string,
    readonly connectionId: string,
    /** The last state read: `awaiting_user`, `authorizing` or `installing`. */
    readonly lastConnection: ChannelConnection,
    readonly waitedMs: number,
  ) {
    super(message);
  }
}

const BY_STATUS: Readonly<Record<number, typeof PlaticApiError>> = {
  400: InvalidRequestError,
  401: AuthenticationError,
  403: PermissionDeniedError,
  404: NotFoundError,
  409: ConflictError,
  410: GoneError,
  413: InvalidRequestError,
  422: InvalidConfigError,
  429: RateLimitError,
  500: InternalServerError,
  502: ServiceUnavailableError,
  503: ServiceUnavailableError,
  504: ServiceUnavailableError,
};

/** The code of an answer that names none. */
const CODE_OF_STATUS: Readonly<Record<number, string>> = {
  400: "INVALID_REQUEST",
  401: "UNAUTHENTICATED",
  402: "PAYMENT_REQUIRED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  410: "GONE",
  413: "SIZE_LIMIT_EXCEEDED",
  422: "INVALID_REQUEST",
  429: "RATE_LIMITED",
  500: "INTERNAL_ERROR",
  502: "TEMPORARILY_UNAVAILABLE",
  503: "TEMPORARILY_UNAVAILABLE",
  504: "TEMPORARILY_UNAVAILABLE",
};

const STABLE_CODE = /^[A-Z][A-Z0-9_]*$/;

/**
 * The error for an answer that is not 2xx. The API writes `{ code: <status>, error: "<fixed text>", details }`, where
 * `details` is `{ code, message, issues?, … }` (contacts, conversations and messages too). A text or a list as
 * `details`, no `details`, and `{ error: "CODE", message }` are still read, for the routes and proxies that answer so. The class follows the status.
 */
export function apiError(status: number, body: unknown, request: RequestInfo, headers: Headers): PlaticApiError {
  const Kind = BY_STATUS[status] ?? PlaticApiError;
  return new Kind(status, readError(status, body, request), request, headers);
}

function readError(status: number, body: unknown, request: RequestInfo): { code: ApiErrorCode; message: string; details: ApiErrorDetails } {
  const fallback = `HTTP ${status} from ${request.method} ${request.path}`;
  if (!isRecord(body) || typeof body.error !== "string") {
    return { code: "UNEXPECTED_RESPONSE", message: fallback, details: {} };
  }
  let details: ApiErrorDetails = {};
  let detailsText: string | undefined;
  const raw = body.details;
  if (typeof raw === "string") detailsText = raw;
  else if (Array.isArray(raw)) details = { issues: raw.filter(isRecord).map(issueOf) };
  else if (isRecord(raw)) {
    details = { ...raw };
    if (Array.isArray(raw.issues)) details.issues = raw.issues.filter(isRecord).map((issue) => ({ ...issue, ...issueOf(issue) }));
  }

  const legacyCode = STABLE_CODE.test(body.error) ? body.error : undefined;
  const code = (typeof details.code === "string" && details.code) || legacyCode || CODE_OF_STATUS[status] || "UNEXPECTED_RESPONSE";
  const issues = details.issues?.length ? details.issues.map((issue) => (issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message)).join("; ") : undefined;
  const message =
    (typeof details.message === "string" && details.message) ||
    detailsText ||
    issues ||
    (typeof body.message === "string" && body.message) ||
    (legacyCode ? fallback : body.error) ||
    fallback;
  if (detailsText !== undefined) details = { message: detailsText };
  return { code, message, details };
}

function issueOf(raw: Record<string, unknown>): ApiErrorIssue {
  return { path: pathOf(raw.path), message: typeof raw.message === "string" ? raw.message : "invalid" };
}

/** A path as a list, or as text with dots (`config.launcher.size`, `allowedDomains.0`; `$` is the whole body). */
function pathOf(raw: unknown): Array<string | number> {
  if (Array.isArray(raw)) return raw.filter((part): part is string | number => typeof part === "string" || typeof part === "number");
  if (typeof raw !== "string" || raw === "" || raw === "$") return [];
  return raw.split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `Retry-After` in seconds or as an HTTP date, in milliseconds. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}
