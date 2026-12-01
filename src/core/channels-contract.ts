/*
 * Types of `/v1/channels`, written by hand from the API's OpenAPI document `channels-v1.json` and its route handlers:
 * scripts/generate.mjs does not take that document yet (openapi/SOURCE.md says why). Every answer comes in the
 * envelope (`{ status: "success", data }`); the list of connections pages with `nextPageToken`. Fields the API adds
 * later reach you at runtime even when they are not typed here.
 */

import type { EmailMailboxKind } from "./email-contract.js";
import type { Page } from "./pagination.js";

/**
 * The types whose connection a person completes by authorizing Meta (`completion: "authorize"`): the connection
 * carries `shareUrl`, a link that works without a Platica account, and `authorizeIn`, the same step on a page of
 * Platica.
 */
export const CONNECTABLE_CHANNEL_TYPES = ["messenger", "instagram", "facebook-comments", "instagram-comments"] as const;

export type ConnectableChannelType = (typeof CONNECTABLE_CHANNEL_TYPES)[number];

/**
 * The types whose connection is finished in the channel's wizard in Platica (`completion: "wizard"`): `authorizeIn`
 * opens it, for a person with access to Integrations, and there is no `shareUrl`. The connection becomes `connected`
 * when the wizard creates a channel of that type.
 */
export const WIZARD_CHANNEL_TYPES = ["whatsapp", "email", "gmail", "outlook"] as const;

export type WizardChannelType = (typeof WIZARD_CHANNEL_TYPES)[number];

/** The types a connection can have: `channels.connect` starts them and `channels.connections.list` filters by them. */
export type ChannelConnectionType = ConnectableChannelType | WizardChannelType;

/**
 * Every `type` `channels.connect` knows: the ids of Platica's channel catalog. `webchat` and `webpage` answer
 * `409 USE_WEBCHATS`: create them with `platic.webchats.create` (a web page is `mode: "page"`). `telegram`, `sms`
 * and `voice` answer `409 CHANNEL_TYPE_NOT_AVAILABLE`, with Platica's list of channels in `details.channelsUrl`. Any
 * other value is a `400`.
 */
export type ChannelType = ChannelConnectionType | "webchat" | "webpage" | "telegram" | "sms" | "voice";

const lower = (value: unknown) => (typeof value === "string" ? value.trim().toLowerCase() : "");

/**
 * Whether a channel is a mailbox (a Gmail or Outlook account, or a mailbox on the workspace's own domain): its
 * `platform` is `email` or its `channelType` is `email_mailbox`, or its id starts with `em-`. A mailbox's
 * `prefixedChannelId` (`em-<address>`) is what `messages.sendEmail` takes as `channelId`.
 *
 * The API does not say which kind of mailbox it is: a channel carries no provider. A conversation on it does, in
 * `email.provider` (`gmail`, `outlook` or `domain`).
 *
 * ```ts
 * const mailboxes = (await platic.channels.list()).filter(isEmailMailbox);
 * ```
 */
export function isEmailMailbox(channel: Pick<Channel, "id" | "prefixedChannelId" | "platform" | "channelType">): boolean {
  return lower(channel.platform) === "email" || lower(channel.channelType) === "email_mailbox" || lower(channel.prefixedChannelId ?? channel.id).startsWith("em-");
}

/** The providers of a mailbox on the workspace's own domain, as older answers spelled them. */
const DOMAIN_PROVIDERS: ReadonlySet<string> = new Set(["amazon_ses", "message_bird", "messagebird", "bird", "bird_new"]);

/**
 * What kind of mailbox a channel is: `gmail`, `outlook` or `domain`, `unknown` for a mailbox whose kind the channel
 * does not say, or `null` for a channel that is not a mailbox (see `isEmailMailbox`).
 *
 * The API's channels no longer carry `provider`, so a channel read from the API is `unknown` when it is a mailbox. The
 * kind is read only from a `provider` the object still has (one saved from an earlier version of the API). A
 * conversation on the mailbox says its kind in `email.provider`.
 *
 * @deprecated Use `isEmailMailbox` to tell mailboxes apart, and a conversation's `email.provider` for the kind.
 */
export function emailMailboxKind(
  channel: Pick<Channel, "id" | "prefixedChannelId" | "platform" | "channelType"> & { provider?: string | null },
): EmailMailboxKind | "unknown" | null {
  if (!isEmailMailbox(channel)) return null;
  const provider = lower(channel.provider);
  if (provider === "gmail" || provider === "outlook") return provider;
  if (DOMAIN_PROVIDERS.has(provider)) return "domain";
  return "unknown";
}

/** Whether the channel works and, if not, what kind of thing it needs. */
export type ChannelHealthState = "ok" | "needs_reconnection" | "action_required" | "paused" | "disconnected";

/**
 * Stable snake_case code of why the channel is not `ok`. New codes may appear: show them as they come.
 */
export type ChannelHealthReason =
  | "mailbox_reconnect_required"
  | "mailbox_paused"
  | "authorization_pending"
  | "disconnected"
  | "asset_access_revoked"
  | "token_invalid"
  | "webhook_not_subscribed"
  | "account_disabled"
  | "account_disable_scheduled"
  | "payment_required"
  | "messaging_blocked"
  | "permissions_error"
  | "code_verification_pending"
  | "two_step_pin_required"
  | "registration_cooling_down"
  | "registration_pending"
  | "webchat_turned_off"
  | "webchat_not_published"
  | (string & {});

/**
 * Read from what Platica already stores about the channel: reading never calls the provider. To fix
 * `needs_reconnection`, start another connection of the same type.
 */
export interface ChannelHealth {
  state: ChannelHealthState;
  /** `null` when `state` is `ok`. */
  reason: ChannelHealthReason | null;
  /** When the current state started, as far as Platica knows (ISO 8601), or `null`. */
  since: string | null;
}

/** Automatic replies of a comments channel (`fbc-` / `igc-`). Read only. */
export interface ChannelCommentAutoReply {
  /** Switched on and with a published configuration: what ingestion checks. */
  enabled: boolean;
  configured: boolean;
  mode: string;
}

/**
 * A WhatsApp number, a Facebook page, an Instagram account, a mailbox, a comments channel or a web chat (`wc-…`, also
 * at `platic.webchats`) of the workspace.
 */
export interface Channel {
  /** Document id. `get`, `update`, `disconnect` and `delete` take it or `prefixedChannelId`. */
  id: string;
  /**
   * Id with the channel's prefix (`wb-…`, `fb-…`, `fbc-…`, `igc-…`, `em-<address>` for a mailbox): what messages use
   * as `channelId`.
   */
  prefixedChannelId: string | null;
  /**
   * What the channel is: `whatsapp`, `messenger`, `instagram`, `facebook_comments`, `instagram_comments`, `webchat`
   * or `email` (every mailbox: the workspace's own domain, Gmail or Outlook). New values may appear: show them as they
   * come. The service Platica uses underneath is not part of the channel.
   */
  platform: string | null;
  /** Such as `whatsapp_business`, `messenger` or `email_mailbox` (a mailbox on the workspace's own domain). */
  channelType: string | null;
  isConnected: boolean | null;
  /** The provider's own status, as Platica stores it. `health` says whether the channel works. */
  status: string | null;
  /** The agent that answers what arrives on the channel. */
  defaultAgentId: string | null;
  name: string | null;
  displayPhoneNumber: string | null;
  phoneNumber: string | null;
  businessId: string | null;
  wabaId: string | null;
  kind: "messaging" | "comments";
  /** `null` on messaging channels. */
  commentAutoReply: ChannelCommentAutoReply | null;
  creationDate: string | null;
  lastUpdate: string | null;
  health: ChannelHealth;
}

/** `channels.disconnect`: the channel, disconnected, with its history and its agent, and what follows. */
export interface DisconnectedChannel extends Channel {
  /** What follows, in English. */
  nextStep: string;
}

/** `channels.delete`: removed from the workspace, its agent unassigned. */
export interface ChannelDeletion {
  id: string;
  deleted: true;
  /** What follows, in English. */
  nextStep: string;
}

/** The changes `channels.update` takes; at least one. */
export interface UpdateChannelParams {
  /** The agent that answers the channel; `null` unassigns it. */
  defaultAgentId?: string | null;
  /** 1 to 200 characters. */
  name?: string;
}

/** What `channels.connect` starts. */
export interface ConnectChannelParams {
  type: ChannelType;
  /** The agent that will answer the channels that result, up to 128 characters. */
  agentId?: string | null;
  /**
   * How long the connection (and its `shareUrl`) lasts, in whole minutes: 15 to 10 080 (7 days). Default 1 440 (24
   * hours).
   */
  expiresInMinutes?: number;
}

/** What `channels.connections.renewLink` takes. */
export interface RenewChannelLinkParams {
  /**
   * The new validity, in whole minutes from now: 15 to 10 080 (7 days). Default 1 440 (24 hours). It may shorten it, not
   * only extend it; the connection expires at the same time.
   */
  expiresInMinutes?: number;
}

/** Filters and page of `channels.connections.list`. */
export interface ListChannelConnectionsParams {
  /** `open`: only the pending ones that have not expired (`awaiting_user`, `authorizing`, `awaiting_selection`). Default `all`. */
  status?: "open" | "all";
  /** Only connections of this type. */
  type?: ChannelConnectionType;
  /** 1 to 100 (default 25). A page may hold fewer, even with more to come: follow `nextPageToken`. */
  limit?: number;
  /** `nextPageToken` of the previous page. */
  pageToken?: string;
}

/** One page of `channels.connections.list`, newest first. */
export type ChannelConnectionPage = Page<ChannelConnection>;

/** How a connection is completed: authorizing Meta (`shareUrl`, `authorizeIn`), or the channel's wizard in Platica (`authorizeIn`). */
export type ChannelConnectionCompletion = "authorize" | "wizard";

/**
 * `awaiting_user` → `authorizing` → (`awaiting_selection`) → `installing` → `connected`; or `failed`, `cancelled`,
 * `expired`. With a single new asset it installs by itself, without `awaiting_selection`.
 */
export type ChannelConnectionStatus = "awaiting_user" | "authorizing" | "awaiting_selection" | "installing" | "connected" | "failed" | "cancelled" | "expired";

/**
 * Something the person authorized that can become a channel (a page, an account, a number), in `awaiting_selection`.
 * The provider's own fields come along.
 */
export interface ChannelAsset {
  /** What `connections.select` takes. */
  platformId: string;
  name?: string | null;
  /** Already connected in another workspace. */
  installedElsewhere?: boolean;
  [key: string]: unknown;
}

/** Why a connection failed. */
export type ChannelConnectionFailureCode =
  "PERMISSIONS_DENIED" | "NO_CONNECTABLE_ASSETS" | "ASSET_CONNECTED_ELSEWHERE" | "WEBHOOK_SUBSCRIBE_FAILED" | "MAILBOX_IN_USE" | "PROVIDER_ERROR";

/** `error` of a `failed` connection. */
export interface ChannelConnectionFailure {
  code: ChannelConnectionFailureCode;
  message: string;
}

/**
 * A pending connection: a person completes it before it expires (24 hours by default, `expiresInMinutes` from 15
 * minutes to 7 days). The channel is what stays, and one connection may create several. To reconnect a channel, start
 * another connection of the same type.
 */
export interface ChannelConnection {
  /** `chc_…` */
  id: string;
  type: ChannelConnectionType;
  /** `authorize` for Messenger, Instagram and comments; `wizard` for WhatsApp, email, Gmail and Outlook. */
  completion: ChannelConnectionCompletion;
  status: ChannelConnectionStatus;
  /**
   * A page of Platica, with a session, for a person with write access to the workspace's integrations (the
   * "Integrations" permission): where they authorize Meta (`authorize`) or the channel's wizard (`wizard`). `null`
   * once the connection has finished.
   */
  authorizeIn: string | null;
  /**
   * Only `authorize`: a link to send to whoever manages the Facebook page or the Instagram account. It works without a
   * Platica account until `expiresAt`, and only lets them authorize Meta and choose what to connect in this connection.
   * `channels.connections.renewLink` replaces it (the old one stops working). `null` once the connection has finished,
   * while installing, and for `wizard`.
   */
  shareUrl: string | null;
  /** ISO 8601. */
  createdAt: string | null;
  /** 24 hours after it was created, unless `expiresInMinutes` said otherwise (ISO 8601). */
  expiresAt: string | null;
  agentId: string | null;
  /** What there is to choose, in `awaiting_selection`. */
  availableAssets: ChannelAsset[];
  /** The channels it created, in `connected`. */
  channels: Channel[];
  /** Why it failed, in `failed`. */
  error: ChannelConnectionFailure | null;
  /** What follows, in English. */
  nextStep: string;
}
