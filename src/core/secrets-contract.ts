/*
 * Secrets of the workspace (`/v1/secrets`) and webhooks (`/v1/webhooks`). These routes have no OpenAPI yet: the types
 * are written from the API's route handlers. No answer carries a secret's value.
 */
import type { SecretBindings, SecretSlot, SecretsError } from "./tools-contract.js";

/** What the value is. It documents the secret; it does not change how it is sent. */
export type SecretKind = "api_key" | "bearer" | "password" | "signing_key";
export type SecretStatus = "active" | "revoked" | "deleting";

/** A secret without its value. */
export interface Secret {
  id: string;
  name: string;
  kind: SecretKind;
  status: SecretStatus;
  createdAt?: string | null;
  updatedAt?: string | null;
  /** When it stops working, if it expires. */
  expiresAt?: string;
}

/** `secrets.create`: the secret, and how to bind it to the slot that needs it. */
export interface CreatedSecret extends Secret {
  nextStep: string;
}

/** `secrets.get`: the secret and where it is authorized today. */
export interface SecretDetail extends Secret {
  usedBy: Array<{ kind: string; id: string; slot: string; destination: string | null }>;
}

export interface SecretPage {
  data: Secret[];
  nextPageToken: string | null;
}

export interface CreateSecretRequest {
  /** 1 to 150 characters. */
  name: string;
  kind: SecretKind;
  /** 1 to 16 384 characters. Never returned. */
  value: string;
  /** ISO 8601, in the future. */
  expiresAt?: string;
}

/** At least one field. `expiresAt: null` removes the expiry. */
export interface UpdateSecretRequest {
  name?: string;
  expiresAt?: string | null;
}

export interface SecretDeletion {
  id: string;
}

// --- Webhooks ---

export type WebhookEvent =
  | "conversation.created"
  | "conversation.status.updated"
  | "conversation.operation.updated"
  | "conversation.owners.updated"
  | "conversation.tags.updated"
  | "conversation.expired"
  | "message.created"
  | "message.updated"
  | "message.deleted"
  | "comment.created"
  | "comment.updated"
  | "comment.deleted"
  | "client.created"
  | "client.updated"
  | "client.owners.updated"
  | "client.tags.updated"
  | "client.customFields.updated"
  | "referral.received"
  | "whatsapp.flows.init"
  | "whatsapp.flows.screen_advance"
  | "whatsapp.flows.back"
  | "whatsapp.flows.exchanges"
  | "case.created"
  | "case.updated"
  | "case.assigned"
  | "case.note.created"
  | "case.closed"
  | "template.status.updated"
  | (string & {});

/** Every event a webhook can subscribe to, and the same events by category. */
export interface WebhookEventCatalog {
  events: WebhookEvent[];
  categories: Record<"conversation" | "message" | "comment" | "client" | "ads" | "whatsappFlow" | "case" | "template", WebhookEvent[]>;
}

/**
 * When a webhook pauses itself because your service keeps failing. A delivery fails when your service answers `5xx`,
 * does not answer within 15 seconds or cannot be reached; a `4xx` counts as delivered.
 *
 * - `{ mode: "failures", failures }`: after `failures` failed deliveries in a row, from 5 to 1000. The default is
 *   `{ mode: "failures", failures: 5 }`.
 * - `{ mode: "time", hours }`: it keeps sending and pauses when it has been failing for `hours` hours without a single
 *   successful delivery, from 1 to 168 (7 days), and with at least 5 failed deliveries in a row.
 */
export type WebhookAutoPause = { mode: "failures"; failures: number } | { mode: "time"; hours: number };

/** A webhook, without its signing secret or credential headers: they live in `secrets` slots. */
export interface Webhook {
  id: string;
  name: string;
  url: string;
  events: WebhookEvent[];
  /** Delivering now. A destination that did not pass verification is saved inactive: see `activation.reason`. */
  active: boolean;
  /** `paused` also when it paused itself because your service kept failing (see `autoPause`). */
  status?: string;
  /** When it pauses itself. A webhook that never chose one reads the default, `{ mode: "failures", failures: 5 }`. */
  autoPause?: WebhookAutoPause;
  /** Failed deliveries in a row right now; back to 0 with the next successful one or when it is reactivated. */
  consecutiveFailures?: number;
  /** When the current run of failed deliveries began; `null` while deliveries succeed. */
  failingSince?: string | null;
  headers?: Record<string, string>;
  secrets?: SecretSlot[];
  activation?: { active?: boolean; reason?: { code?: string; message?: string } };
  secretsError?: SecretsError;
  workspaceId: string;
  /** What is still missing, in words. `list` does not include it. */
  nextStep?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface CreateWebhookRequest {
  /** 1 to 100 characters. */
  name: string;
  /** Up to 500 characters. */
  url: string;
  events: WebhookEvent[];
  /** Default true: the destination is verified first, and the webhook is saved inactive if it fails. */
  active?: boolean;
  /** Signing secret. Stored as a workspace secret (`webhook.secret`); never returned. */
  secret?: string;
  /** Up to 10. One that carries a credential is stored as a secret (`header:<name>`). */
  headers?: Record<string, string>;
  secrets?: SecretBindings;
  /** When it pauses itself because your service keeps failing. Without it, after 5 failed deliveries in a row. */
  autoPause?: WebhookAutoPause;
}

/**
 * Only the fields sent change; `active` pauses or reactivates it (reactivating also resets the failure count).
 * `autoPause: null` goes back to the default. Changing only `autoPause` does not verify the destination again and does
 * not reset the failure count.
 */
export type UpdateWebhookRequest = Partial<Omit<CreateWebhookRequest, "autoPause">> & { autoPause?: WebhookAutoPause | null };

export interface WebhookDeletion {
  id: string;
  deleted: true;
  workspaceId: string;
}
