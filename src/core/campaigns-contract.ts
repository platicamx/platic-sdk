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

/**
 * What `campaigns.update` changes. `language` alone changes the language version of the campaign's template: the
 * campaign reads it again and keeps it.
 */
export type UpdateCampaignParams = Partial<CreateCampaignParams>;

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

/** A dynamic button of the campaign's template: the value of its variable, or the flow it opens. */
export interface CampaignButtonValue {
  /** Position of the button in the template, from 0. */
  index: number;
  text?: string;
  type?: "button";
  sub_type?: "url" | "phone_number" | "quick_reply" | "otp" | "flow";
  /** Required for a flow button. */
  flow_id?: string | number;
  placeholder?: string;
  /** Required for a button that is not a flow. */
  parameters?: Array<{ type: string; text: string; url?: string; selectedFields?: string[] }>;
}

/** What `campaigns.send` sends. */
export interface SendCampaignParams {
  /** The channel that sends, with its prefix (`wb-…`). */
  channelId: string;
  /**
   * The agent that answers the replies. Left out, a channel with its prefix leaves the conversations without an agent
   * (the channel's default agent is not used); null forces none.
   */
  responderAgentId?: string | null;
  template: {
    /** Default: the campaign's template. */
    name?: string;
    /** Values of the body's variables, in order. */
    params?: string[];
    /** The header's media, when the template has one. */
    type?: "image" | "video" | "document";
    /** URL of the header's media. */
    file?: string;
    buttons?: CampaignButtonValue[];
    /** Also send to contacts whose last message failed. Default false. */
    sendToProblematic?: boolean;
    /** Also send to contacts WhatsApp could not deliver to. Default false. */
    sendToUndeliverable?: boolean;
    /** Send at these moments instead of now. */
    scheduledDates?: string[];
  };
}

/**
 * `campaigns.send`: what Platica answered, as it came. A send that Platica skipped is still HTTP 200, with
 * `success: false`, `skipped: true` and `reason`: look at them before taking it as sent.
 */
export interface CampaignSendResult {
  message?: string;
  success?: boolean;
  skipped?: boolean;
  reason?: string;
  total?: number;
  successful?: number;
  failed?: number;
  excludedBlocked?: number;
  skippedDuplicates?: number;
  failedDetails?: unknown[];
  /** With `scheduledDates`: each moment, local and UTC. */
  scheduled?: Array<{ local: string; utc: string }>;
  timezone?: string;
  continued?: boolean;
  [key: string]: unknown;
}
