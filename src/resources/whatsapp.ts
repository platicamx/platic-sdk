import { PlaticUsageError } from "../core/errors.js";
import type { CallOptions, Transport } from "../core/http.js";
import type {
  CreateWhatsAppTemplateParams,
  DeleteWhatsAppTemplateParams,
  GetWhatsAppTemplateParams,
  ListWhatsAppTemplatesParams,
  WhatsAppTemplateAnalytics,
  WhatsAppTemplateAnalyticsParams,
  WhatsAppTemplateDeletion,
  WhatsAppTemplateDetail,
  WhatsAppTemplateList,
  WhatsAppTemplateListWarning,
  WhatsAppTemplateWrite,
  UpdateWhatsAppTemplateParams,
} from "../core/whatsapp-templates-contract.js";
import { pathOf, unexpected, type Answered } from "./groups.js";

/** The page size `list` asks for: the most the API answers in one page. */
const TEMPLATE_PAGE_SIZE = 100;
/** The most pages `list` reads: 10,000 templates at `TEMPLATE_PAGE_SIZE` a page, far above what an account has. */
const MAX_TEMPLATE_PAGES = 100;

/** One value or several, as the API reads them: separated by commas. */
const listOf = (value: string | readonly string[] | undefined): string | undefined => (typeof value === "string" ? value : value?.length ? value.join(",") : undefined);

/**
 * `/v1/whatsapp/templates`: the WhatsApp message templates of the workspace's accounts, in one shape. Sending one is
 * `messages.sendTemplate`; each template carries a ready `api_example` for it. Meta keeps one template per name and
 * language: `get`, `analytics`, `messages.sendTemplate` and campaigns take `language` to pick the version.
 *
 * Reading, creating and editing templates need the Conversations or the Campaigns permission; deleting one needs
 * Campaigns (`PermissionDeniedError` otherwise).
 *
 * Some errors of the writes are about the WhatsApp Business account, not the template, and fixing the template does
 * not help with them: `ConflictError` `WHATSAPP_TOKEN_INVALID` (the account's access token expired or was revoked:
 * reconnect the account in Platic), `WHATSAPP_PERMISSION_DENIED` (the token lacks a permission: reconnect accepting
 * every WhatsApp permission) and `WHATSAPP_ACCOUNT_RESTRICTED` (Meta restricted the account), and `RateLimitError`
 * `RATE_LIMITED` (WhatsApp is limiting the account's template requests: wait a few minutes). They carry
 * `details.metaCode`, Meta's error code when it gave one, and `details.upstreamMessage`, what Meta said.
 */
export class WhatsAppTemplates {
  constructor(private readonly transport: Transport) {}

  /**
   * Every template of the workspace, by name, and what could not be included (`warnings`). The API answers them in
   * pages; `list` reads every page and answers them as one list.
   * `status` and `category` take one value or several; `name` keeps the names that contain it. An invalid filter is
   * `InvalidRequestError` `INVALID_REQUEST` with `issues`.
   *
   * An account that could not be read (an expired token, a rate limit) does not hide the others: its templates are
   * missing from `templates` and it is in `warnings`, with its `wabaId` and the same code a write would answer
   * (`WHATSAPP_TOKEN_INVALID`, `RATE_LIMITED`, `UPSTREAM_ERROR`…). A workspace without a WhatsApp Business account
   * answers no templates and the warning `WABA_NOT_FOUND`. Check `warnings` before taking `templates` as complete.
   * When no account could be read it throws the first one's error, with every account in `details.wabaErrors`.
   *
   * It asks for pages of 100. `timeoutMs` and `maxRetries` apply to each page, not to the whole list: `signal` is the
   * only bound on the whole list. A page that fails throws, without the templates already read. A `nextPageToken`
   * the API answers twice, or a list that does not end after 100 pages, is `PlaticApiError` `UNEXPECTED_RESPONSE`.
   */
  async list(params: ListWhatsAppTemplatesParams = {}, options: CallOptions = {}): Promise<WhatsAppTemplateList> {
    const filters = { status: listOf(params.status), category: listOf(params.category), name: params.name, channelId: params.channelId };
    const templates: WhatsAppTemplateList["templates"] = [];
    const warnings = new Map<string, WhatsAppTemplateListWarning>();
    const seen = new Set<string>();
    let pageToken: string | undefined;
    for (let page = 1; ; page++) {
      const answer = await this.transport.call("listWhatsAppTemplates", { query: { ...filters, limit: TEMPLATE_PAGE_SIZE, pageToken } }, options);
      const at = { operation: "listWhatsAppTemplates" as const, path: pathOf("listWhatsAppTemplates"), status: answer.status, attempts: answer.attempts };
      if (!Array.isArray(answer.data)) throw unexpected(at, "the answer has no templates");
      templates.push(...answer.data);
      // Each page repeats the accounts it could not read: one warning each.
      for (const warning of warningsOf(answer.body)) warnings.set(`${warning.code}\u0000${warning.wabaId ?? ""}`, warning);
      const next = answer.nextPageToken;
      if (next === null || next === "") break;
      if (seen.has(next)) throw unexpected(at, "the API returned the same nextPageToken twice");
      if (page >= MAX_TEMPLATE_PAGES) throw unexpected(at, `the list did not end after ${MAX_TEMPLATE_PAGES} pages`);
      seen.add(next);
      pageToken = next;
    }
    return { templates, warnings: [...warnings.values()] };
  }

  /**
   * One template by name, from any of the workspace's WhatsApp accounts (or only `wabaId`): the version in `language`,
   * or without it the only one, or an `APPROVED` one before any other, then the lowest language code. It answers the
   * version's `wabaId` and every `languages` the name has in that account.
   *
   * `NotFoundError` `TEMPLATE_NOT_FOUND` when none has it (with `language`, `details.language` and the
   * `details.languages` there are), `WABA_NOT_FOUND` for a `wabaId` that is not the workspace's;
   * `InvalidRequestError` `INVALID_REQUEST` for a malformed language code. When an account could not be read and the
   * template was not in the others, the error is that account's (`WHATSAPP_TOKEN_INVALID`, `RATE_LIMITED`…), with
   * `details.wabaId` and `details.wabaErrors`.
   */
  async get(name: string, params: GetWhatsAppTemplateParams = {}, options: CallOptions = {}): Promise<WhatsAppTemplateDetail> {
    const workspace = params.workspace ?? params.workspaceId;
    const client = this.transport.defaultWorkspace;
    if (workspace && client && workspace !== client) {
      throw new PlaticUsageError(`getWhatsAppTemplate: workspace ${workspace} is not the client's workspace (${client}); use a client made with workspace: "${workspace}"`);
    }
    const query = { workspace, language: params.language, wabaId: params.wabaId, channelId: params.channelId };
    return this.transport.data("getWhatsAppTemplate", { params: { name }, query }, options);
  }

  /**
   * Sends, deliveries, reads, clicks and cost of one language version (the one `get` answers, or `language`), in total
   * and per day, as Meta counts them: the last 30 days, the last `days` (1 to 90), or from `start` to `end`
   * (`YYYY-MM-DD`, both, at most 90 days). An account with Meta's insights off, or where Meta gives none, answers zeros
   * with `insightsEnabled`, `unsupported` and `note`.
   *
   * `InvalidRequestError` `INVALID_REQUEST` for a period or language that is not valid; `NotFoundError`
   * `TEMPLATE_NOT_FOUND` or `WABA_NOT_FOUND`, as in `get`; `ConflictError` `LEGACY_PROVIDER` for a workspace that sends
   * through MessageBird (analytics come from Meta).
   */
  async analytics(name: string, params: WhatsAppTemplateAnalyticsParams = {}, options: CallOptions = {}): Promise<WhatsAppTemplateAnalytics> {
    const query = { language: params.language, wabaId: params.wabaId, days: params.days, start: params.start, end: params.end };
    return this.transport.data("getWhatsAppTemplateAnalytics", { params: { name }, query }, options);
  }

  /**
   * Creates a template in one of the workspace's Meta WhatsApp accounts and sends it to Meta's review: it is usually
   * `PENDING` at first, and can be sent once `APPROVED` (the webhook event `template.status.updated` says when Meta
   * decides). `ConflictError` `LEGACY_PROVIDER` for a workspace that sends through MessageBird; the account errors
   * (`WHATSAPP_TOKEN_INVALID`, `WHATSAPP_PERMISSION_DENIED`, `WHATSAPP_ACCOUNT_RESTRICTED`, `RATE_LIMITED`) carry
   * `details.metaCode` and `details.upstreamMessage`; `ServiceUnavailableError` `TEMPORARILY_UNAVAILABLE` when Platic
   * could not read the workspace's accounts. Sent once, never retried: after a timeout or a lost answer, look for it
   * with `get` first.
   */
  async create(params: CreateWhatsAppTemplateParams, options: CallOptions = {}): Promise<WhatsAppTemplateWrite> {
    const answer = await this.transport.call("createWhatsAppTemplate", { body: params }, options);
    return templateOf(answer.data, { operation: "createWhatsAppTemplate", path: pathOf("createWhatsAppTemplate"), status: answer.status, attempts: answer.attempts });
  }

  /**
   * Changes a template's components or category; it goes back to Meta's review and cannot be sent until it is
   * `APPROVED` again. Meta only lets `APPROVED`, `REJECTED` and `PAUSED` templates be edited: any other status is
   * `ConflictError` `TEMPLATE_NOT_EDITABLE` with `details.status` (and `details.upstreamMessage` when Meta refused
   * it). It answers the account errors of `create`. Sent once, never retried.
   */
  async update(name: string, changes: UpdateWhatsAppTemplateParams, options: CallOptions = {}): Promise<WhatsAppTemplateWrite> {
    const answer = await this.transport.call("updateWhatsAppTemplate", { params: { name }, body: changes }, options);
    return templateOf(answer.data, { operation: "updateWhatsAppTemplate", path: pathOf("updateWhatsAppTemplate", { name }), status: answer.status, attempts: answer.attempts });
  }

  /**
   * Deletes a template at Meta: every language version of the name, or only `language`. Needs the Campaigns
   * permission. It answers the account errors of `create`. Sent once, never retried: deleting it again answers
   * `NotFoundError`.
   */
  async delete(name: string, params: DeleteWhatsAppTemplateParams = {}, options: CallOptions = {}): Promise<WhatsAppTemplateDeletion> {
    return this.transport.data("deleteWhatsAppTemplate", { params: { name }, query: { language: params.language, wabaId: params.wabaId } }, options);
  }
}

/** `warnings` next to `data`, the entries that carry a code and a message. */
function warningsOf(body: unknown): WhatsAppTemplateListWarning[] {
  const warnings = (body as { warnings?: unknown } | null)?.warnings;
  if (!Array.isArray(warnings)) return [];
  return warnings.filter(
    (warning: unknown): warning is WhatsAppTemplateListWarning =>
      typeof warning === "object" && warning !== null && typeof (warning as { code?: unknown }).code === "string" && typeof (warning as { message?: unknown }).message === "string",
  );
}

/** The template of a write's answer (the envelope's `data`), checked: a 2xx without one is `UNEXPECTED_RESPONSE`. */
function templateOf(data: unknown, at: Answered): WhatsAppTemplateWrite {
  if (data && typeof data === "object" && typeof (data as { name?: unknown }).name === "string") return data as WhatsAppTemplateWrite;
  throw unexpected(at, "the answer has no template");
}

/** WhatsApp-only resources. */
export class WhatsApp {
  /** Message templates of the workspace's WhatsApp Business accounts, with Meta's review. */
  readonly templates: WhatsAppTemplates;

  constructor(transport: Transport) {
    this.templates = new WhatsAppTemplates(transport);
  }
}
