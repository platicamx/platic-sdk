/*
 * Types of `/v1/whatsapp/templates`, written by hand from the API's route handlers: the routes have no OpenAPI yet. Every
 * answer comes in the envelope and acts on the WhatsApp accounts of one workspace (the client's `workspace`, required
 * for a credential that covers several); the list carries `warnings` next to `data`. Fields the API adds later reach
 * you at runtime even when they are not typed here.
 *
 * Meta keeps one template per name and language (`pedido_listo` in `es_MX` and in `en_US` are two). Reading, sending
 * and campaigns pick the version with the same rule: the one in `language` (`es-mx` and `es_MX` are the same), or
 * without it the only one there is, or an `APPROVED` one before any other and then the lowest language code.
 */

/** Meta's template categories. */
export type WhatsAppTemplateCategory = "MARKETING" | "UTILITY" | "AUTHENTICATION";

/** The header of a template, read from its components. */
export interface WhatsAppTemplateHeader {
  type: "none" | "text" | "image" | "video" | "document";
  format?: string;
  text?: string;
  /** For a media header, an example URL. */
  example?: string[];
  /** Whether sending it needs `type` and `file`. */
  requiresMedia: boolean;
}

/** A button of a template, flattened. */
export interface WhatsAppTemplateButton {
  type: string;
  text: string;
  url?: string;
  phone_number?: string;
  otp_type?: string;
  /** Present on a button with a variable: it needs a value when sent. */
  example?: string[];
}

/** A ready `template` for `messages.sendTemplate`, filled with the template's examples. */
export interface WhatsAppTemplateApiExample {
  name: string;
  type?: "image" | "video" | "document";
  file?: string;
  params?: string[];
  buttons?: Array<{ index: number; sub_type?: "otp"; parameters: Array<{ type: "text"; text: string }> }>;
}

/** A WhatsApp message template, from Meta (or MessageBird for older workspaces), in one shape. */
export interface WhatsAppTemplate {
  name: string;
  /** Empty when the provider did not say. */
  category: WhatsAppTemplateCategory | (string & {});
  /** Meta's review status (`APPROVED`, `PENDING`, `REJECTED`, …); empty when the provider did not say. */
  status: string;
  /** Such as `es_MX`. */
  language: string;
  /** Meta's components, rebuilt from the fields below. */
  components: Array<Record<string, unknown>>;
  /** `meta` or `messagebird`. */
  source: string;
  /** The header's media, when it has one. */
  type?: string;
  /** The body, with `{{1}}`-style variables. */
  content: string;
  /** Example values of the body's variables, in order. */
  params: string[];
  header: WhatsAppTemplateHeader;
  footer: string;
  buttons: WhatsAppTemplateButton[];
  /** A `template` for `messages.sendTemplate` with the examples filled in: replace the values and send it. */
  api_example: WhatsAppTemplateApiExample;
  /** How many buttons need a value when sent. */
  dynamicButtonsCount: number;
  /** Meta's id, its quality score and why it was rejected come through as the provider sends them. */
  [key: string]: unknown;
}

/** Filters of `templates.list`. */
export interface ListWhatsAppTemplatesParams {
  /** Meta's review status, one or several (`APPROVED`, `PAUSED`…), in any case. */
  status?: string | readonly string[];
  /** One category or several, in any case. */
  category?: WhatsAppTemplateCategory | readonly WhatsAppTemplateCategory[];
  /** The templates whose name contains this text, in any case. The exact name is `templates.get`. */
  name?: string;
  /** Only the templates of this WhatsApp channel's account (`wb-…`): the ones that can be sent from that number. */
  channelId?: string;
}

/** Which version `templates.get` reads, and where. */
export interface GetWhatsAppTemplateParams {
  /**
   * The language version, such as `es_MX` (`es-MX` and `es_mx` are read as `es_MX`). Without it, the only one, or an
   * `APPROVED` one before any other, then the lowest language code. A name without that version is `NotFoundError`
   * `TEMPLATE_NOT_FOUND` with `details.language` and the `details.languages` it has.
   */
  language?: string;
  /** Only this WhatsApp Business account. One that is not the workspace's is `NotFoundError` `WABA_NOT_FOUND`. */
  wabaId?: string;
  /**
   * Only the account of this WhatsApp channel (`wb-…`). With `wabaId` too, both must name the same account
   * (`InvalidRequestError`).
   */
  channelId?: string;
  /**
   * The workspace to look in. Default: the client's `workspace`, or the credential's only one. A credential that covers
   * several without either is `InvalidRequestError` (`details.available`), as is an id the credential does not cover;
   * one that differs from the client's `workspace` throws `PlaticUsageError` before anything is sent (every call of
   * that client acts on its `workspace`).
   */
  workspace?: string;
  /** @deprecated The earlier name of `workspace`. */
  workspaceId?: string;
}

/** `templates.get`: one language version, with its account and every language the name has in that account. */
export interface WhatsAppTemplateDetail extends WhatsAppTemplate {
  workspaceId: string;
  /** The WhatsApp Business account of this version. */
  wabaId: string;
  /** Every language version of the name in that account, such as `["es_MX", "en_US"]`. */
  languages: string[];
  /** MessageBird (legacy) only: the namespace the workspace sends templates under. */
  templateNamespace?: string;
}

/** The period of `templates.analytics`: the last `days` (default 30), or from `start` to `end`. */
export type WhatsAppTemplateAnalyticsPeriod =
  | {
      /** 1 to 90, counting today. */
      days?: number;
      start?: never;
      end?: never;
    }
  | {
      /** `YYYY-MM-DD`, with `end`; at most 90 days. */
      start: string;
      /** `YYYY-MM-DD`, the last day counted, on or after `start`. */
      end: string;
      days?: never;
    };

/** Which version and period `templates.analytics` reads. */
export type WhatsAppTemplateAnalyticsParams = {
  /** The language version; without it, the one `templates.get` answers. */
  language?: string;
  /** Only this WhatsApp Business account. */
  wabaId?: string;
} & WhatsAppTemplateAnalyticsPeriod;

/** Clicks on one button of the template. */
export interface WhatsAppTemplateButtonClicks {
  /** Meta's kind, such as `url_button` or `quick_reply_button`; the `unique_` kinds count people and are left out of `clicked`. */
  type: string;
  /** The button's text. */
  label: string;
  count: number;
}

/** What one template version did in the period, as Meta counts it. */
export interface WhatsAppTemplateAnalyticsSummary {
  sent: number;
  delivered: number;
  read: number;
  clicked: number;
  /** What Meta charged, in the account's currency. Null when Meta gave no cost. */
  cost: number | null;
  /** `delivered / sent`, from 0 to 1. */
  deliveryRate: number;
  /** `read / delivered`, from 0 to 1. */
  readRate: number;
  /** `clicked / delivered`, from 0 to 1. */
  clickRate: number;
  /** The most clicked first. */
  clickedByButton: WhatsAppTemplateButtonClicks[];
}

/** One day of `templates.analytics` (Meta counts by UTC day). */
export interface WhatsAppTemplateAnalyticsDay {
  /** `YYYY-MM-DD`. */
  date: string;
  sent: number;
  delivered: number;
  read: number;
  clicked: number;
  cost: number | null;
}

/** `templates.analytics`: sends, deliveries, reads, clicks and cost of one language version, in total and per day. */
export interface WhatsAppTemplateAnalytics {
  name: string;
  language: string | null;
  /** Meta's id of the version. */
  templateId?: string;
  wabaId: string;
  workspaceId: string;
  /** `YYYY-MM-DD`, the first day counted. */
  start: string;
  /** `YYYY-MM-DD`, the last day counted. */
  end: string;
  days: number;
  /** False when the account has Meta's template insights turned off: everything is 0, and `note` says how to turn them on. */
  insightsEnabled: boolean;
  /** True where Meta gives no template analytics (such as the European Union or Japan): everything is 0. */
  unsupported: boolean;
  /** Why the numbers are 0, in Spanish, when `insightsEnabled` is false or `unsupported` is true. */
  note?: string;
  summary: WhatsAppTemplateAnalyticsSummary;
  daily: WhatsAppTemplateAnalyticsDay[];
}

/**
 * A WhatsApp Business account whose templates could not be read, and why: an entry of `details.wabaErrors` when no
 * account could be read (`templates.list` and `templates.get` then throw the first one's error).
 */
export interface WhatsAppTemplateWabaError {
  wabaId: string;
  /** The code the same failure has on a write: `WHATSAPP_TOKEN_INVALID`, `WHATSAPP_PERMISSION_DENIED`, `RATE_LIMITED`, `UPSTREAM_ERROR`… */
  code: string;
  /** What happened and what to do, in English. */
  message: string;
  /** The HTTP status the failure has on a write. */
  status: number;
}

/**
 * Something `templates.list` could not include: `WABA_NOT_FOUND` for a workspace without a WhatsApp Business account
 * (the list is empty), or one account (of several) whose templates could not be read, with that account's code
 * (`WHATSAPP_TOKEN_INVALID`, `RATE_LIMITED`, `UPSTREAM_ERROR`…), `wabaId` and the HTTP `status` a write would have.
 */
export interface WhatsAppTemplateListWarning {
  code: string;
  /** What happened and what to do, in English. */
  message: string;
  wabaId?: string;
  status?: number;
}

/** `templates.list`: the templates that could be read, and what could not be included (empty when nothing is missing). */
export interface WhatsAppTemplateList {
  templates: WhatsAppTemplate[];
  warnings: WhatsAppTemplateListWarning[];
}

/** A component of a template as Meta takes it: `HEADER`, `BODY`, `FOOTER`, `BUTTONS`, with Meta's fields. */
export type WhatsAppTemplateComponent = { type: string } & Record<string, unknown>;

/** What `templates.create` sends to Meta for review. */
export interface CreateWhatsAppTemplateParams {
  /** Lowercase letters, digits and underscores, up to 512 characters, as Meta requires. */
  name: string;
  /** Such as `es` or `es_MX` (`es-MX` and `es_mx` are read as `es_MX`). */
  language: string;
  /** Any case. */
  category: WhatsAppTemplateCategory;
  /** 1 to 20. */
  components: WhatsAppTemplateComponent[];
  /** The WhatsApp Business account. Required when the workspace has several (`WABA_REQUIRED` lists them). */
  wabaId?: string;
  /** Lets Meta file it under the category it considers right instead of rejecting it. */
  allowCategoryChange?: boolean;
  /**
   * The campaign the template is for: it is kept among the templates that campaign sent to review
   * (`campaigns.get` shows them) and goes to the campaign's WhatsApp account unless `wabaId` names another.
   * `NotFoundError` `CAMPAIGN_NOT_FOUND` when the campaign does not exist.
   */
  campaignId?: string;
  /** Only with `campaignId`: true makes it the campaign's selected template. By default the selected one is kept. */
  associateWithCampaign?: boolean;
}

/**
 * What `templates.update` changes: `components`, `category` or both. A change of `category` alone resends the current
 * components, which a template with a media header, a carousel or of `AUTHENTICATION` cannot do
 * (`COMPONENTS_REQUIRED`: send `components` too).
 */
export type UpdateWhatsAppTemplateParams = {
  /** 1 to 20: they replace the template's. */
  components?: WhatsAppTemplateComponent[];
  category?: WhatsAppTemplateCategory;
  /** Which language version to change, when the name has several (`TEMPLATE_LANGUAGE_REQUIRED`). It cannot change. */
  language?: string;
  /** The WhatsApp Business account, when the name is in several (`WABA_REQUIRED`). */
  wabaId?: string;
} & ({ components: WhatsAppTemplateComponent[] } | { category: WhatsAppTemplateCategory });

/** Which template `templates.delete` removes. */
export interface DeleteWhatsAppTemplateParams {
  /** Only this language version. Without it, every language version of the name is deleted. */
  language?: string;
  /** The WhatsApp Business account, when the name is in several (`WABA_REQUIRED`). */
  wabaId?: string;
}

/** A template that `templates.create` or `templates.update` sent to Meta's review, as `templates.get` shows it. */
export interface WhatsAppTemplateWrite extends WhatsAppTemplate {
  workspaceId: string;
  /** Meta's id. */
  id: string;
  /** The WhatsApp Business account it belongs to. */
  wabaId: string;
  /** What to do next, in words: wait until `status` is `APPROVED`, then send it with `messages.sendTemplate`. */
  nextStep: string;
  /** With `campaignId` on create: the campaign, and whether the template became its selected one. */
  campaignId?: string;
  associatedWithCampaign?: boolean;
}

/** What `templates.delete` removed. */
export interface WhatsAppTemplateDeletion {
  name: string;
  wabaId: string;
  workspaceId: string;
  /** The language versions deleted, each with Meta's id. */
  deleted: Array<{ id: string; language: string | null }>;
}
