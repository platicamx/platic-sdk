/*
 * Types of `/v1/campaigns`, written by hand from the API's route handlers: the routes have no OpenAPI yet. Every
 * answer comes in the envelope, for one workspace; the lists page with `nextPageToken`. Fields the API adds later reach
 * you at runtime even when they are not typed here.
 */

/** Meta's template categories. The API takes them in any case and answers them in capitals. */
export type CampaignCategory = "MARKETING" | "UTILITY" | "AUTHENTICATION";

/** A WhatsApp campaign: a template sent to an audience. */
export interface Campaign {
  id: string;
  title: string;
  /** In capitals; values written by older versions of Platica pass through. */
  category: CampaignCategory | (string & {});
  platform: string;
  templateName: string | null;
  /** Emails of the users in charge. */
  owners: string[];
  language?: string;
  wabaId?: string;
  creationDate: string | null;
  lastUpdate: string | null;
}

/** Order and page of `campaigns.list`. */
export interface ListCampaignsParams {
  /** 1 to 200 (default 50). */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same order, from a client with the same `workspace` option (else 400). */
  pageToken?: string;
  sortBy?: "title" | "creationDate" | "lastUpdate";
  /** Default `desc`. */
  sortDirection?: "asc" | "desc";
}

/** What `campaigns.create` takes. */
export interface CreateCampaignParams {
  title: string;
  /** Any case. */
  category: "marketing" | "utility" | "authentication" | CampaignCategory;
  /** Default `whatsapp`. */
  platform?: string;
  /** The approved template the campaign sends. */
  templateName?: string;
  message?: string;
  template?: string;
  /**
   * The language version of `templateName`, such as `es_MX`. Without it, the only one, or an `APPROVED` one before any
   * other, then the lowest language code. The campaign keeps the version it found. A name without that version is
   * `InvalidRequestError` `TEMPLATE_NOT_FOUND` with `details.languages`; one that cannot be sent,
   * `TEMPLATE_NOT_APPROVED` with `details.status`.
   */
  language?: string;
  wabaId?: string;
  /** Emails of the users in charge. */
  owners?: string[];
}

/** Where the template's button takes whoever taps it: a campaign's tracked link. */
export interface CampaignCta {
  /** A full `https://` (or `http://`) page. */
  targetUrl: string;
  /** The button's text, up to 60 characters. */
  label: string | null;
}

/**
 * What `campaigns.update` changes. `language` alone changes the language version of the campaign's template: the
 * campaign reads it again and keeps it. A new `message` (a template written as JSON, not picked by name) is a new
 * draft: it never keeps the previous template's Meta id or approval.
 */
export type UpdateCampaignParams = Partial<CreateCampaignParams> & {
  /**
   * The button's destination, a full `https://` page; each recipient gets their own signed link to it, and the click
   * and the purchase are measured. An empty string leaves the current one. An unusable one is `InvalidRequestError`
   * `INVALID_CTA`.
   */
  ctaTargetUrl?: string;
  /** The button's text, up to 60 characters (longer is cut). Goes with `ctaTargetUrl`. */
  ctaLabel?: string;
  /** The destination as an object; `null` removes it. `ctaTargetUrl` wins when both come. */
  cta?: { targetUrl: string; label?: string | null } | null;
};

/** `campaigns.update`: the fields it changed and the new `lastUpdate`. */
export interface CampaignUpdate {
  id: string;
  title?: string;
  category?: CampaignCategory;
  platform?: string;
  templateName?: string;
  owners: string[];
  language?: string;
  wabaId?: string;
  lastUpdate: string;
  /** When the change set or removed the button's destination. */
  cta?: CampaignCta | null;
  /** When a new `message` became the campaign's template: `DRAFT` until it is sent to Meta's review. */
  templateStatus?: string;
}

/** The template a campaign has selected, as `campaigns.get` shows it. */
export interface CampaignTemplateSummary {
  name: string | null;
  language: string | null;
  category: string | null;
  /** Meta's status in capitals: `APPROVED`, `PENDING`, `REJECTED`…, or `DRAFT` when it was never sent to review. */
  status: string;
  /** Meta's id, when it has one. */
  id: string | null;
  wabaId: string | null;
  components: unknown[];
}

/** A template the campaign sent to Meta's review (`templates.create` with `campaignId`), newest first. */
export interface CampaignTemplateSubmission {
  id: string;
  name: string | null;
  language: string | null;
  category: string | null;
  status: string | null;
  wabaId: string | null;
  submittedAt: string | null;
}

/**
 * `campaigns.get`: the campaign with what is needed to tell what is missing before sending: the selected template, the
 * button's destination and the templates it sent to review (up to 20).
 */
export interface CampaignDetail extends Campaign {
  template: CampaignTemplateSummary | null;
  cta: CampaignCta | null;
  templateSubmissions: CampaignTemplateSubmission[];
}

/** `campaigns.delete`. */
export interface CampaignDeletion {
  id: string;
  lastUpdate: string;
}

/** A contact of a campaign's audience. */
export interface CampaignAudienceMember {
  id: string;
  /** May be the number as an older version of Platica stored it; empty when the contact has none. */
  phoneNumber: string;
  name: string | null;
  firstname: string | null;
  lastname: string | null;
  email: string | null;
  birthdate: string | null;
  gender: string | null;
  company: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  address: string | null;
  postalCode: string | null;
  tags: string[];
  /** Emails of the users in charge. */
  owners: string[];
  customFields: Record<string, unknown>;
  creationDate: string | null;
  lastUpdate: string | null;
  /** How the last WhatsApp message to the contact went, when Platica knows. */
  whatsappStatus?: string;
}

/** Order and page of `campaigns.audience.get`. */
export interface ListCampaignAudienceParams {
  /** 1 to 500 (default 50). */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same order, from a client with the same `workspace` option (else 400). */
  pageToken?: string;
  sortBy?: "name" | "creationDate" | "lastUpdate";
  sortDirection?: "asc" | "desc";
}

/** A contact to add to an audience, by phone number: created when it does not exist. */
export interface CampaignAudienceInput {
  phoneNumber: string;
  name: string;
}

/**
 * Contacts to add to an audience from one source, without listing them: every result of a `clients.search`
 * (`searchId`, or only its first `topN`), every contact with a tag, or contact ids. With `dryRun: true` it only counts
 * how many would be added.
 */
export type CampaignAudienceSource = { searchId: string; topN?: number; dryRun?: boolean } | { tag: string; dryRun?: boolean } | { clientIds: string[]; dryRun?: boolean };

/** `campaigns.audience.add` from a source: what Platica counted. The counts it did not report are left out. */
export interface CampaignAudienceSourceResult {
  source: "search" | "tag" | "client_ids";
  dryRun: boolean;
  message: string | null;
  added?: number;
  created?: number;
  updated?: number;
  skipped?: number;
  /** Up to 10 of the problems Platica found. */
  errors?: unknown[];
  /** With `dryRun`: what would be added. */
  preview?: Record<string, unknown>;
}

/**
 * Contacts to take out of an audience, all at once: every result of a `clients.search` (`searchId`, or only its first
 * `topN`), contact ids or phone numbers (up to 5,000).
 */
export type CampaignAudienceTarget = { searchId: string; topN?: number } | { clientIds: string[] } | { phoneNumbers: string[] };

/** `campaigns.audience.removeMany`. The contacts stay in the workspace. */
export interface CampaignAudienceTargetResult {
  target: "search" | "client_ids" | "phones";
  message: string | null;
  removed?: number;
  notFound?: number;
  invalidPhoneCount?: number;
  errors?: unknown[];
}

/** `campaigns.audience.add`. */
export interface CampaignAudienceAddition {
  addedCount: number;
  createdCount: number;
  updatedCount: number;
  clients: unknown[];
}

/** `campaigns.audience.remove` and `campaigns.audience.clear`. */
export interface CampaignAudienceRemoval {
  success: boolean;
  message: string;
  removedCount: number;
}

/**
 * The decisions of a campaign send, the same in `campaigns.previewSend` and `campaigns.send`. The template, its buttons
 * and the button's destination come from the campaign (`campaigns.update`); they are not sent here.
 */
export type CampaignSendDecisions = {
  /** The channel that sends, with its prefix (`wb-…`), from the same WhatsApp account as the campaign's template. */
  senderChannelId: string;
  /** Value of each `{{n}}` of the template's body, in order: a contact key (`client_firstname`…), a custom field or fixed text. */
  variables?: readonly string[];
  /** Also send to contacts Meta is limiting by volume (those sends usually fail). Default false. */
  sendToProblematic?: boolean;
  /** ISO moments with a time zone, in the future. Each one is another full send to the same audience. Empty: now. */
  scheduledDates?: readonly string[];
} &
  /** An agent answers the replies. */
  (
    | { replyHandling: "agent"; responderAgentId: string }
    /** Nobody answers: the replies stay in the inbox. */
    | { replyHandling: "none"; responderAgentId?: undefined }
  );

/** What `campaigns.send` sends: the preview's `confirmation` and the same decisions as that preview. */
export type SendCampaignParams = CampaignSendDecisions & {
  /** The `confirmation` of `campaigns.previewSend`. One send, within 30 minutes. */
  confirmation: string;
};

/**
 * `campaigns.previewSend`: what would go out, without sending. Platica writes it in Spanish for whoever must approve
 * it. `confirmation` comes only when the send can go out from the API: with `requiere_autorizacion: true` (more than
 * 5,000 messages in 24 hours) a person launches it from the campaign's dashboard. Fields Platica adds later reach you
 * at runtime.
 */
export interface CampaignSendPreview {
  /** The one-time token `campaigns.send` needs. Absent when `requiere_autorizacion` is true. */
  confirmation?: string;
  requiere_autorizacion: boolean;
  /** Why it needs a person, when it does. */
  autorizacion?: Record<string, unknown>;
  /** One line: recipients, cost and when. */
  resumen: string;
  destinatarios: {
    reciben: number;
    activos?: number;
    con_restricciones_meta?: number;
    excluidos?: number;
    bloqueados?: number;
    numero_no_entregable?: number;
    /** Contacts that opted out of marketing: they are left out and cannot be included from the API. */
    baja_de_marketing?: number;
    nota_bajas?: string | null;
    [key: string]: unknown;
  };
  canal: { channelId: string; numero?: string | null; nombre?: string | null; wabaId?: string | null; tier?: string | null };
  plantilla: { nombre: string | null; idioma?: string | null; categoria?: string | null; estado?: string | null };
  /** Who answers the replies, in words. */
  respuestas: string;
  /** The button's destination, when the campaign has one. */
  enlace_medido: { destino: string; nota?: string } | null;
  /** The message rendered for some real contacts. */
  mensaje: unknown;
  /** Variables that came out empty in those samples. */
  variables_sin_resolver: unknown;
  costo_estimado_antes_de_iva_mxn: number;
  costo_estimado_mxn: number;
  envios_programados: number;
  mensajes_en_total: number;
  avisos: unknown[];
  siguiente_paso: string;
  [key: string]: unknown;
}

/**
 * `campaigns.send`: the send is queued (or scheduled), not finished; the messages go out afterwards. Progress is in
 * `campaigns.funnel`.
 */
export interface CampaignSendResult {
  estado: "encolado" | "programado" | (string & {});
  /** The run of the first (or only) send. */
  runId: string;
  /** With several `scheduledDates`: one run per date. */
  runIds?: string[];
  programado: string[] | null;
  destinatarios: number;
  envios?: number;
  destinatarios_totales?: number;
  canal: string;
  plantilla: string | null;
  respuestas: string;
  destino_medido?: string;
  siguiente_paso?: string;
  [key: string]: unknown;
}

/** A goal of a campaign: what is measured in its conversations. */
export interface CampaignGoal {
  id: string;
  name: string;
  /** How a conversation shows the goal was met. */
  criteria: string | null;
  status: string | null;
}

/** What `campaigns.goals.create` takes. */
export interface CreateCampaignGoalParams {
  /** Up to 120 characters. */
  name: string;
  /** Up to 2,000 characters. */
  criteria: string;
}

/** `campaigns.goals.create`: the goal, or the one the campaign already had with that name (`alreadyExisted: true`). */
export interface CampaignGoalCreation extends CampaignGoal {
  alreadyExisted: boolean;
}

/** What `campaigns.goals.update` changes: `name`, `criteria` or both. */
export type UpdateCampaignGoalParams = { name: string; criteria?: string } | { name?: string; criteria: string };

/** `campaigns.goals.update`: the goal as Platica answered it, or the id and the changes when it answered none. */
export interface CampaignGoalUpdate {
  id: string;
  name?: string;
  criteria?: string | null;
  status?: string | null;
}

/** The sections of a campaign report. */
export type CampaignReportSection = "metrics" | "chart" | "goals";

/** Range and sections of `campaigns.report`. Without dates, the current month. */
export type CampaignReportParams = {
  /** Which sections to compute; all of them when left out. */
  include?: readonly CampaignReportSection[];
} & ({ startDate: string; endDate: string } | { startDate?: undefined; endDate?: undefined });

/** `campaigns.report`: only the sections asked for come. Dates are in Mexico City's time. */
export interface CampaignReport {
  filtersApplied: { timezone: string; startDate: string; endDate: string; include: Record<CampaignReportSection, boolean> };
  metrics?: { transactions: number; conversations: number; conversionRate: number };
  /** Messages per day. */
  chartData?: Array<{ date: string; value: number; group: string }>;
  /** Each active goal, most met first. */
  goals?: Array<{ id: string; name: string; criteria: string | null; count: number; percentage: number; totalConversations: number }>;
  [key: string]: unknown;
}

/** Which runs `campaigns.funnel` reads. */
export interface CampaignFunnelParams {
  /** One run. Without it, the latest ones. */
  runId?: string;
  /** How many of the latest runs, 1 to 10 (default 5). */
  limit?: number;
}

/** One run (one send) of a campaign: sent → delivered → read → click → purchase. */
export interface CampaignRunFunnel {
  runId: string;
  status: string | null;
  templateName: string | null;
  creationDate: string | null;
  scheduledDate: string | null;
  recipients: number;
  /** Distinct people at each step; nothing is inferred (a click without a read receipt does not count as read). */
  funnel: {
    sentUnique: number;
    deliveredUnique: number;
    readUnique: number;
    failedUnique: number;
    repliedUnique: number;
    clickedUnique: number;
    purchasedUnique: number;
  };
  /** Percentages with one decimal, null without a denominator. */
  rates: { deliveredOverSent: number | null; readOverDelivered: number | null; clickedOverDelivered: number | null; purchasedOverClicked: number | null };
  /**
   * Amounts in cents. `ordersLinked` / `revenueLinkedCents` are purchases attributed by the link; `ordersMatched` /
   * `revenueMatchedCents` are matched by phone or email without a click, an estimate never to be added to the first.
   */
  money: { matchedIsEstimate: true; [key: string]: unknown };
  /** Null while the run is in flight. */
  intensity: { repliesTotal: number | null; clicksHuman: number | null; clicksPrefetch: number | null } | null;
  reconciledAt: string | null;
}

/** `campaigns.funnel`: Platica's message and its runs (none when the campaign never sent). */
export interface CampaignFunnel {
  message: string;
  data: { campaignId: string; runs: CampaignRunFunnel[] };
}

/**
 * `campaigns.runs.export`: a CSV, one row per recipient of the run, behind a signed URL that expires in an hour. It
 * carries customers' phone numbers: keep it out of logs and chats. Read `warnings` before using it.
 */
export interface CampaignRunExport {
  campaignId: string;
  runId: string;
  runStatus: string | null;
  templateName: string | null;
  rowCount: number;
  /** False when the run's recipient list may still change. */
  complete: boolean;
  warnings: string[];
  estimatedPurchaseCount: number;
  columns: string[];
  /** Pass it as it is when importing a segment of the file back as an audience. */
  columnMapping: unknown;
  downloadUrl: string;
  expiresAt: string;
  generatedAt: string;
  runCreationDate: string | null;
  [key: string]: unknown;
}
