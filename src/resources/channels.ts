import type {
  Channel,
  ChannelConnection,
  ChannelConnectionPage,
  ChannelConnectionStatus,
  ChannelDeletion,
  ConnectChannelParams,
  DisconnectedChannel,
  ListChannelConnectionsParams,
  RenewChannelLinkParams,
  UpdateChannelParams,
} from "../core/channels-contract.js";
import { ChannelConnectionTimeoutError, type RequestInfo } from "../core/errors.js";
import { positive, type CallOptions, type Transport } from "../core/http.js";
import { paginate } from "../core/pagination.js";

/** How `channels.connections.wait` reads a connection. */
export interface WaitForChannelConnectionOptions {
  /** Wait between reads, in milliseconds. Default 5 000. */
  intervalMs?: number;
  /**
   * Give up after this long, in milliseconds, with `ChannelConnectionTimeoutError`. Default 3 600 000 (60 minutes). A
   * connection lives 24 hours by default (`expiresInMinutes`), so it may still be pending then.
   */
  timeoutMs?: number;
  /** Stops waiting with `PlaticAbortError`. */
  signal?: AbortSignal;
  /** Retries of each read. */
  maxRetries?: number;
}

/** Where `wait` returns: the connection needs a choice, or it ended. */
const SETTLED: ReadonlySet<ChannelConnectionStatus> = new Set<ChannelConnectionStatus>(["awaiting_selection", "connected", "failed", "cancelled", "expired"]);

const enc = encodeURIComponent;

/**
 * `/v1/channels`: the workspace's WhatsApp numbers, Facebook pages, Instagram accounts, mailboxes and comments
 * channels, each with `health`. A channel is connected through a pending connection (`connect`, then `connections`)
 * that a person completes: by authorizing Meta on its `shareUrl` (no Platica account needed) or `authorizeIn`, or in the
 * channel's wizard in Platica; the channel is what stays. A web chat is created with `platic.webchats.create`, not
 * here; it is listed here too, and `disconnect` and `delete` work on it. Every call acts on one workspace: a credential
 * that covers several needs the client's `workspace` option.
 */
export class Channels {
  /** Connections in progress: read, choose what to install, cancel, wait. */
  readonly connections: ChannelConnections;

  constructor(private readonly transport: Transport) {
    this.connections = new ChannelConnections(transport);
  }

  /** Every channel of the workspace. One list, without pagination. */
  async list(options: CallOptions = {}): Promise<Channel[]> {
    return this.transport.data("listChannels", {}, options);
  }

  /**
   * One channel, by its `id` or its `prefixedChannelId` (`wb-123`, `em-sales@example.com`), with `health`. A channel
   * deleted from the workspace is `NotFoundError` (`CHANNEL_NOT_FOUND`).
   */
  async get(channelId: string, options: CallOptions = {}): Promise<Channel> {
    return this.transport.data("getChannel", { params: { channelId } }, options);
  }

  /**
   * Assigns (`null` unassigns) the agent that answers the channel, or renames it. Repeated as it is after a failure.
   * Connecting and disconnecting are not changes of a field: use `connect` and `disconnect`.
   */
  async update(channelId: string, changes: UpdateChannelParams, options: CallOptions = {}): Promise<Channel> {
    return this.transport.data("updateChannel", { params: { channelId }, body: changes }, options);
  }

  /**
   * Starts a connection and returns it, `awaiting_user`. For Messenger, Instagram and comments (`completion:
   * "authorize"`) it carries `shareUrl`, a link to send to whoever manages the page or the account, who does not need a
   * Platica account, and `authorizeIn`, the same step on a page of Platica for a member of the team. For WhatsApp,
   * email, Gmail and Outlook (`completion: "wizard"`) `authorizeIn` opens the channel's wizard in Platica, and there is
   * no `shareUrl`. Then read it with `connections.get` or `connections.wait`. It lasts `expiresInMinutes` (15 to 10 080,
   * default 1 440: 24 hours). To reconnect a channel, start another connection of the same type.
   *
   * Sent once, never retried: each call makes a new connection and the API takes no key that would keep a repeat from
   * making a second one. After a failure, look for it with `connections.list` before starting another; an unused
   * connection expires. `ConflictError` `USE_WEBCHATS` for `webchat` and `webpage` (create them with
   * `platic.webchats.create`; a web page is `mode: "page"`), `CHANNEL_TYPE_NOT_AVAILABLE` for `telegram`, `sms` and
   * `voice` (`details.channelsUrl`); `InvalidRequestError` for an unknown type or an `expiresInMinutes` out of range.
   */
  async connect(params: ConnectChannelParams, options: CallOptions = {}): Promise<ChannelConnection> {
    return this.transport.data("connectChannel", { body: params }, options);
  }

  /**
   * Stops receiving and sending: unsubscribes from Meta, pauses the mailbox or turns off the web chat (it stops loading
   * on the site and on its page). Keeps the channel, its history and its agent; to connect it again, start a connection
   * of the same type, and to turn a web chat on again, `platic.webchats.publish` it. Disconnecting a disconnected
   * channel leaves it as it is, so it is repeated after a failure. Waits up to 130 s by default.
   */
  async disconnect(channelId: string, options: CallOptions = {}): Promise<DisconnectedChannel> {
    return this.transport.data("disconnectChannel", { params: { channelId } }, options);
  }

  /**
   * Removes the channel from the workspace and unassigns its agent; if it is still connected, it disconnects it too.
   * A web chat is deleted for good, as `platic.webchats.delete` does. From then on `get`, `update` and `disconnect` answer `NotFoundError` (`CHANNEL_NOT_FOUND`) and `list` leaves it out.
   * To use it again, connect it again. Deleting a deleted channel answers the same `{ id, deleted: true }` (only a
   * channel that never existed is a 404), so it is repeated after a failure. Waits up to 130 s by default.
   */
  async delete(channelId: string, options: CallOptions = {}): Promise<ChannelDeletion> {
    return this.transport.data("deleteChannel", { params: { channelId } }, options);
  }
}

/** `/v1/channels/connections`: the pending connections of the workspace and the ones that finished. */
export class ChannelConnections {
  constructor(private readonly transport: Transport) {}

  /**
   * One page of the workspace's connections, newest first, with `shareUrl` or `authorizeIn` while they are pending: to
   * find a link you did not keep, or what is left to complete. `status: "open"` keeps the pending ones that have not
   * expired. Reading a `wizard` connection marks it `connected` when its wizard already created the channel. A page may
   * hold fewer than `limit` even with more to come: follow `nextPageToken`.
   */
  async list(params: ListChannelConnectionsParams = {}, options: CallOptions = {}): Promise<ChannelConnectionPage> {
    const { status, type, limit, pageToken } = params;
    return this.transport.page("listChannelConnections", { query: { status, type, limit, pageToken } }, options);
  }

  /** Every connection, page after page, newest first. */
  iterate(params: Omit<ListChannelConnectionsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<ChannelConnection, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /**
   * Its state, `shareUrl` and `authorizeIn` while it has not finished, `availableAssets` to choose from and the
   * `channels` it created.
   */
  async get(connectionId: string, options: CallOptions = {}): Promise<ChannelConnection> {
    return this.transport.data("getChannelConnection", { params: { connectionId } }, options);
  }

  /**
   * For a pending `authorize` connection: a new `shareUrl`, valid `expiresInMinutes` from now (15 to 10 080, default
   * 1 440); the connection expires at the same time, and the previous link stops working. Use it when the link went to
   * the wrong person, leaked, or needs more time. `authorizeIn` does not change.
   *
   * `ConflictError` `SHARE_LINK_NOT_AVAILABLE` for a `wizard` connection (it has no link), `CONNECTION_FINISHED` for one
   * that ended (`details.status`: an expired or cancelled connection cannot be renewed; start another), and
   * `CONNECTION_INSTALLING`. Repeated as it is after a failure: the connection keeps one link that works, the one it
   * answers.
   */
  async renewLink(connectionId: string, params: RenewChannelLinkParams = {}, options: CallOptions = {}): Promise<ChannelConnection> {
    return this.transport.data("renewChannelConnectionLink", { params: { connectionId }, body: params }, options);
  }

  /**
   * In `awaiting_selection`: installs the assets named by their `platformId` (from `availableAssets`) and returns the
   * connection, `installing` or `connected`. The person may also choose on the page they authorized from (`shareUrl` or
   * `authorizeIn`).
   *
   * Sent once, never retried: installing talks to the provider, and a repeat would find the connection already
   * `installing` or `connected`. After a failure, read it with `get` or `wait`. Waits up to 130 s by default.
   */
  async select(connectionId: string, assets: readonly string[], options: CallOptions = {}): Promise<ChannelConnection> {
    return this.transport.data("selectChannelAssets", { params: { connectionId }, body: { assets: [...assets] } }, options);
  }

  /**
   * Cancels a connection that has not finished and returns it, `cancelled`: `shareUrl` and `authorizeIn` stop working.
   * Channels that already exist are not touched.
   */
  async cancel(connectionId: string, options: CallOptions = {}): Promise<ChannelConnection> {
    return this.transport.data("cancelChannelConnection", { params: { connectionId } }, options);
  }

  /**
   * Reads the connection every `intervalMs` until it is `awaiting_selection` or it ends: `connected` (its
   * `channels`), `failed` (its `error`), `cancelled` or `expired`. A failed connection is returned, not thrown. At
   * `awaiting_selection`, choose with `select` and wait again; `wait` returns at once while the connection stays
   * there, so to let the person choose on the page they authorized from instead, read it with `get`. It only reads.
   * After `timeoutMs`, `ChannelConnectionTimeoutError` with the last state.
   *
   * ```ts
   * const connection = await platic.channels.connect({ type: "messenger" });
   * // Send connection.shareUrl to whoever manages the page; they authorize it without a Platica account.
   * const done = await platic.channels.connections.wait(connection.id);
   * ```
   */
  async wait(connectionId: string, options: WaitForChannelConnectionOptions = {}): Promise<ChannelConnection> {
    const intervalMs = positive("intervalMs", options.intervalMs ?? 5_000);
    const timeoutMs = positive("timeoutMs", options.timeoutMs ?? 3_600_000);
    const call: CallOptions = { signal: options.signal, maxRetries: options.maxRetries };
    const path = `/v1/channels/connections/${enc(connectionId)}`;
    const started = Date.now();
    for (let reads = 1; ; reads += 1) {
      const connection = await this.get(connectionId, call);
      if (SETTLED.has(connection.status)) return connection;
      const waitedMs = Date.now() - started;
      if (waitedMs >= timeoutMs) {
        throw new ChannelConnectionTimeoutError(`Connection ${connectionId} is still ${connection.status} after ${waitedMs} ms`, connectionId, connection, waitedMs);
      }
      await this.transport.wait(Math.min(intervalMs, timeoutMs - waitedMs), options.signal, info("getChannelConnection", "GET", path, reads));
    }
  }
}

const info = (operation: string, method: string, path: string, attempts: number): RequestInfo => ({ operation, method, path, attempts });
