/*
 * Types of `/v1/clients`, written by hand from the API's route handlers: the routes have no OpenAPI yet. The reads
 * answer grouped by workspace and without the envelope, and `platic.clients` joins the groups; reading one contact
 * answers `{ status, data }` for one workspace. Fields the API adds later reach you at runtime even when they are not
 * typed here.
 */
import type { ConversationSummary, DateFilter } from "./conversations-contract.js";

/**
 * `active`, or `blocked`: the agents stop answering a blocked contact. Values written by older versions of Platica pass
 * through.
 */
export type ClientStatus = "active" | "blocked" | (string & {});

/** A contact of the workspace. */
export interface Client {
  id: string;
  /** Digits only; null for a contact without a phone (web chat, Instagram, Telegram, email). */
  phoneNumber: string | null;
  name: string | null;
  firstname: string | null;
  lastname: string | null;
  /** In lower case. */
  email: string | null;
  /** `YYYY-MM-DD` when Platica could read it as a date; otherwise the text as it was saved. */
  birthdate: string | null;
  gender: string | null;
  company: string | null;
  country: string | null;
  state: string | null;
  city: string | null;
  address: string | null;
  postalCode: string | null;
  status: ClientStatus | null;
  /** Tag names. */
  tags: string[];
  /** Emails of the users in charge. */
  owners: string[];
  /** Values of the workspace's custom fields, by field id. */
  customFields: Record<string, unknown>;
  creationDate: string | null;
  lastUpdate: string | null;
}

/** A contact of `clients.list`, with the workspace it belongs to. */
export interface ClientListItem extends Client {
  workspaceId: string;
}

/** Guardrail strikes and the last block of a contact. */
export interface ClientModeration {
  totalStrikes: number;
  lastAction: string | null;
  lastSource: string | null;
  lastSeverity: string | null;
  lastFlaggedAt: string | null;
  lastCategories: string[];
  lastMatchedTerms: string[];
  blockedAt: string | null;
  blockedBy: string | null;
  blockedReason: string | null;
}

/** `clients.get`: the contact with its moderation. It has no `workspaceId`: it is the one the call acted on. */
export interface ClientDetail extends Client {
  moderation: ClientModeration;
}

/** Filters, order and page of `clients.list`. */
export interface ListClientsParams {
  /** 1 to 200 (default 50). A page may hold fewer, even none, and still have a next one. */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same filters and order, from a client with the same `workspace` option (else 400). */
  pageToken?: string;
  /** Default `name`. */
  sortBy?: "name" | "creationDate";
  /** Default `asc`. */
  sortDirection?: "asc" | "desc";
  status?: "active" | "blocked";
  /** Contacts with any of these tags (names), up to 10. */
  tags?: readonly string[];
  /** Applies to the contact's `lastUpdate`, not to its creation. */
  dateFilter?: DateFilter;
  /** Only the contact with this email (exact match; upper and lower case are the same). */
  email?: string;
}

/** The profile fields a contact takes. A tag that is not an active tag of the workspace is left out (`invalidTags`). */
export interface ClientProfile {
  name?: string;
  firstname?: string;
  lastname?: string;
  email?: string;
  /** `YYYY-MM-DD`. */
  birthdate?: string;
  gender?: string;
  company?: string;
  country?: string;
  state?: string;
  city?: string;
  address?: string;
  postalCode?: string;
  /** Tag names, added to the ones the contact has. */
  tags?: string[];
  /** Values by custom field id, merged with the ones the contact has. */
  customFields?: Record<string, unknown>;
  /** Emails of the users in charge. */
  owners?: string[];
}

/**
 * What `clients.create` takes: a name and a phone number or an email (at least one), plus any profile field. Platic
 * saves the email in lower case.
 */
export type CreateClientParams = ClientProfile & { name: string } & ({ phoneNumber: string; email?: string } | { email: string; phoneNumber?: string });

/**
 * `clients.create`. The phone number, or without it the email, is the key: when a contact with it exists, it is
 * updated (`wasUpdated: true`, HTTP 200) instead of created (HTTP 201).
 */
export interface ClientUpsert {
  id: string;
  wasUpdated: boolean;
  /** Tags left out because they are not active tags of the workspace. */
  invalidTags?: string[];
}

/** What `clients.update` changes: any profile field, and `status`. */
export interface UpdateClientParams extends ClientProfile {
  /** Blocking here does not reset strikes or clear the history: `clients.block` and `clients.unblock` do more. */
  status?: "active" | "blocked";
}

/** `clients.update`. */
export interface ClientUpdate {
  id: string;
  /** Only when the change sent `status`. */
  status?: "active" | "blocked";
  /** Only when the change sent `status`: the contact's conversations that changed with it. */
  conversationsUpdated?: number;
  invalidTags?: string[];
}

/** `clients.block`. */
export interface BlockClientParams {
  /** Why, 1 to 120 characters, saved as `moderation.blockedReason`. Default `api_request`. */
  reason?: string;
  resetStrikes?: boolean;
  /** Also clears the record of the last offence (`lastFlaggedAt`, `lastSource`, categories, terms, severity). */
  clearHistory?: boolean;
}

/** `clients.unblock` and `clients.resetStrikes`. */
export interface ClientModerationOptions {
  /** Also clears the record of the last offence (`lastFlaggedAt`, `lastSource`, categories, terms, severity). */
  clearHistory?: boolean;
}

/** What `clients.block`, `unblock` and `resetStrikes` changed. */
export interface ClientModerationResult {
  id: string;
  /** The contact's status after the call (null when it never had one). */
  status: "active" | "blocked" | null;
  strikesReset: boolean;
  clearedHistory: boolean;
  /** `totalStrikes` before the call. */
  previousStrikes: number;
  /** Conversations of the contact that were blocked or unblocked with it; 0 for `resetStrikes`. */
  conversationsUpdated: number;
}

/** Filters and page of `clients.conversations`. */
export interface ListClientConversationsParams {
  /** 1 to 200 (default 50). */
  limit?: number;
  /** `nextPageToken` of the previous page, with the same filters. */
  pageToken?: string;
  channelId?: string;
  agentId?: string;
}

/** A conversation of `clients.conversations`, without messages, with the `workspaceId` it belongs to. */
export type ClientConversation = ConversationSummary;

/**
 * What `GET /v1/clients/{clientId}/conversations` answers: the contact's conversations grouped by the workspaces where
 * it exists, paged by offset. `clients.conversations` turns it into one `Page`. Internal.
 */
export interface ClientConversationsAnswer {
  clientId: string;
  workspaces: Array<{
    id: string;
    name: string;
    conversationsCount: number;
    pagination: { limit: number; offset: number; hasMore: boolean };
    conversations: Array<Omit<ConversationSummary, "workspaceId">>;
  }>;
}
