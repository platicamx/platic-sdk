import type {
  BlockClientParams,
  ClientConversation,
  ClientDetail,
  ClientListItem,
  ClientModerationOptions,
  ClientModerationResult,
  ClientNoteCreation,
  ClientNotesList,
  ClientSearchResult,
  ClientUpdate,
  ClientUpsert,
  CreateClientParams,
  ListClientConversationsParams,
  ListClientsParams,
  SearchClientsParams,
  TagClientsParams,
  TagClientsResult,
  UpdateClientParams,
} from "../core/clients-contract.js";
import type { CallOptions, Transport } from "../core/http.js";
import { paginate, type Page } from "../core/pagination.js";
import { joinWorkspaces, pathOf, tokenOf } from "./groups.js";
import { PlaticUsageError } from "../core/errors.js";

/**
 * `/v1/clients`: the workspace's contacts. `list` and `conversations` cover every workspace the credential covers and say
 * which one each contact belongs to; `get` and every change act on one workspace: the client's `workspace` option when
 * the credential covers several.
 */
export class Clients {
  /** Private team notes about a contact. */
  readonly notes: ClientNotes;

  constructor(private readonly transport: Transport) {
    this.notes = new ClientNotes(transport);
  }

  /**
   * Searches the contacts of the client's `workspace` by text (name, phone number or email), with filters for tags,
   * WhatsApp status and one custom field. Answers one page and a `searchId` that keeps every result for 12 hours: pass
   * it to `campaigns.audience.add`, `campaigns.audience.removeMany` or `clients.tag` to act on all of them. A read sent
   * as POST: repeated after a failure.
   */
  async search(params: SearchClientsParams = {}, options: CallOptions = {}): Promise<ClientSearchResult> {
    return this.transport.data("searchClients", { body: params }, options);
  }

  /**
   * Adds tags to many contacts at once (`operation: "remove"` removes them), by id or phone number, or from a
   * `searchId`, up to 500. The tags to add must exist: `InvalidRequestError` `TAG_NOT_FOUND` with `details.invalidTags`.
   * Contacts the credential cannot change come back in `notFound`. Repeated after a failure: the contacts already tagged
   * count as `unchangedCount`.
   */
  async tag(params: TagClientsParams, options: CallOptions = {}): Promise<TagClientsResult> {
    return this.transport.data("tagClients", { body: params }, options);
  }

  /**
   * One page of contacts, each with its `workspaceId`. A page may hold fewer than `limit`, even none, and still have a
   * next one: follow `nextPageToken`, not the page's length. The API answers grouped by workspace; `list` joins them.
   */
  async list(params: ListClientsParams = {}, options: CallOptions = {}): Promise<Page<ClientListItem>> {
    const query = {
      limit: params.limit,
      pageToken: params.pageToken,
      sortBy: params.sortBy,
      sortDirection: params.sortDirection,
      status: params.status,
      tags: params.tags?.join(","),
      dateFilter: params.dateFilter ? JSON.stringify(params.dateFilter) : undefined,
      email: params.email,
    };
    const answer = await this.transport.call("listClients", { query }, options);
    const at = { operation: "listClients" as const, path: pathOf("listClients"), status: answer.status, attempts: answer.attempts };
    return { data: joinWorkspaces(answer.data, "clients", at), nextPageToken: tokenOf(answer.data) };
  }

  /** Every contact, page after page. */
  iterate(params: Omit<ListClientsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<ClientListItem, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /**
   * A contact by its id, its phone number (with or without the country code's variations) or its email, with its
   * moderation, in one workspace: a credential that covers several needs the client's `workspace` option (else
   * `InvalidRequestError`, with the ids it can use in `details.available`). `NotFoundError` `CLIENT_NOT_FOUND` when the
   * workspace has no such contact (a deleted one included); `ConflictError` `MULTIPLE_CONTACTS_MATCH` when two contacts
   * have that email (`details.clientIds`: read the one you want by id).
   */
  async get(identifier: string, options: CallOptions = {}): Promise<ClientDetail> {
    return this.transport.data("getClient", { params: { identifier } }, options);
  }

  /**
   * Creates a contact with a phone number, an email or both, or updates the one that has them (`wasUpdated: true`):
   * the phone number, or without it the email, is the key, so it is repeated after a failure. Tags that are not active
   * tags of the workspace are left out (`invalidTags`).
   */
  async create(params: CreateClientParams, options: CallOptions = {}): Promise<ClientUpsert> {
    return this.transport.data("createClient", { body: params }, options);
  }

  /**
   * Changes the contact with this id, phone number or email. Tags are added to the ones it has; custom fields are
   * merged. `ConflictError` `MULTIPLE_CONTACTS_MATCH` when two contacts have that email.
   */
  async update(identifier: string, changes: UpdateClientParams, options: CallOptions = {}): Promise<ClientUpdate> {
    return this.transport.data("updateClient", { params: { identifier }, body: changes }, options);
  }

  /**
   * Blocks the contact (by id or phone number): the agents stop answering it, and its conversations are blocked with
   * it. Sends `client.updated` and the conversations' webhooks.
   */
  async block(identifier: string, params: BlockClientParams = {}, options: CallOptions = {}): Promise<ClientModerationResult> {
    return this.transport.data("moderateClient", { params: { identifier }, body: { status: "blocked", ...params } }, options);
  }

  /** Unblocks the contact and its conversations, and resets its strikes. */
  async unblock(identifier: string, params: ClientModerationOptions = {}, options: CallOptions = {}): Promise<ClientModerationResult> {
    return this.transport.data("moderateClient", { params: { identifier }, body: { status: "active", ...params } }, options);
  }

  /** Puts the contact's guardrail strikes back to zero without changing whether it is blocked. */
  async resetStrikes(identifier: string, params: ClientModerationOptions = {}, options: CallOptions = {}): Promise<ClientModerationResult> {
    return this.transport.data("moderateClient", { params: { identifier }, body: { resetStrikes: true, ...params } }, options);
  }

  /**
   * Deletes the contact (by id or phone number): its profile, custom fields and notes are emptied and its name becomes
   * its phone number. From then on `get` answers `NotFoundError` and `list` leaves it out. The emptied record stays, so
   * deleting it again answers the same, and `create` with its phone number brings it back. A credential that covers
   * several workspaces needs the client's `workspace` option. `ConflictError` `MULTIPLE_CONTACTS_MATCH` for an email
   * that two contacts share; `ServiceUnavailableError` `UPSTREAM_ERROR` (502) when Platica did not confirm the wipe:
   * repeat it with the same identifier.
   */
  async delete(identifier: string, options: CallOptions = {}): Promise<void> {
    await this.transport.call("deleteClient", { params: { identifier } }, options);
  }

  /**
   * One page of the contact's conversations (by id or phone number), without messages, most recently updated first, in
   * every workspace where the contact exists, each with its `workspaceId`. Follow `nextPageToken` like any other list.
   * The API groups them by workspace and pages them by offset; `conversations` joins them and makes the token.
   */
  async conversations(identifier: string, params: ListClientConversationsParams = {}, options: CallOptions = {}): Promise<Page<ClientConversation>> {
    const offset = offsetOf(params.pageToken);
    const query = { limit: params.limit, offset: offset === 0 ? undefined : offset, channelId: params.channelId, agentId: params.agentId };
    const answer = await this.transport.call("listClientConversations", { params: { clientId: identifier }, query }, options);
    const at = {
      operation: "listClientConversations" as const,
      path: pathOf("listClientConversations", { clientId: identifier }),
      status: answer.status,
      attempts: answer.attempts,
    };
    const data = joinWorkspaces<ClientConversation>(answer.data, "conversations", at);
    const groups = (answer.data as { workspaces: Array<{ pagination?: { limit?: unknown; hasMore?: unknown } }> }).workspaces;
    const limits = groups.map((group) => group.pagination?.limit).filter((limit): limit is number => typeof limit === "number" && limit > 0);
    const limit = limits[0] ?? params.limit ?? 50;
    const hasMore = groups.some((group) => group.pagination?.hasMore === true);
    return { data, nextPageToken: hasMore ? `${OFFSET_TOKEN}${offset + limit}` : null };
  }

  /** Every conversation of the contact, page after page. */
  iterateConversations(
    identifier: string,
    params: Omit<ListClientConversationsParams, "pageToken"> = {},
    options: CallOptions = {},
  ): AsyncGenerator<ClientConversation, void, undefined> {
    return paginate((pageToken) => this.conversations(identifier, { ...params, pageToken }, options));
  }
}

/** `/v1/clients/{identifier}/notes`: the private team notes the inbox shows in the contact's panel. */
export class ClientNotes {
  constructor(private readonly transport: Transport) {}

  /** The contact's latest notes (by id or phone number), newest first: `limit` 1 to 50 (default 20). */
  async list(identifier: string, params: { limit?: number } = {}, options: CallOptions = {}): Promise<ClientNotesList> {
    return this.transport.data("listClientNotes", { params: { identifier }, query: { limit: params.limit } }, options);
  }

  /**
   * Writes a note about the contact (by id or phone number), up to 4,000 characters, as the credential's user. Teammates
   * see it in the inbox; the contact never does. Sent once, never retried: a repeat would write it twice.
   */
  async add(identifier: string, note: string, options: CallOptions = {}): Promise<ClientNoteCreation> {
    return this.transport.data("addClientNote", { params: { identifier }, body: { note } }, options);
  }
}

/** Tokens of `clients.conversations` carry the offset of the next page. */
const OFFSET_TOKEN = "o:";

function offsetOf(pageToken: string | undefined): number {
  if (pageToken === undefined || pageToken === "") return 0;
  const offset = pageToken.startsWith(OFFSET_TOKEN) ? Number(pageToken.slice(OFFSET_TOKEN.length)) : NaN;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new PlaticUsageError("clients.conversations: pageToken is not a nextPageToken of clients.conversations");
  }
  return offset;
}
