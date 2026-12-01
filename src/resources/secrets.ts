import type { CallOptions, Transport } from "../core/http.js";
import { paginate, type ListParams, type Page } from "../core/pagination.js";
import type { CreatedSecret, CreateSecretRequest, Secret, SecretDeletion, SecretDetail, UpdateSecretRequest } from "../core/secrets-contract.js";

/**
 * `/v1/secrets`: credentials stored once and bound by id to the slots of custom APIs, MCP servers and webhooks.
 * No answer carries a value.
 */
export class Secrets {
  constructor(private readonly transport: Transport) {}

  /** One page of the workspace's secrets. `limit` is 1 to 50 (default 20). */
  async list(params: ListParams = {}, options: CallOptions = {}): Promise<Page<Secret>> {
    return this.transport.page("listSecrets", { query: { limit: params.limit, pageToken: params.pageToken } }, options);
  }

  /** Every secret, page after page. */
  iterate(params: Omit<ListParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<Secret, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /** A secret and where it is authorized today (`usedBy`). */
  async get(secretId: string, options: CallOptions = {}): Promise<SecretDetail> {
    return this.transport.data("getSecret", { params: { secretId } }, options);
  }

  /** Stores a value. `nextStep` says how to bind it. */
  async create(body: CreateSecretRequest, options: CallOptions = {}): Promise<CreatedSecret> {
    return this.transport.data("createSecret", { body }, options);
  }

  /** Renames it or changes its expiry (`expiresAt: null` removes it). */
  async update(secretId: string, changes: UpdateSecretRequest, options: CallOptions = {}): Promise<Secret> {
    return this.transport.data("updateSecret", { params: { secretId }, body: changes }, options);
  }

  /** Replaces the value; every slot bound to it uses the new one. Sent once, never retried. */
  async rotate(secretId: string, value: string, options: CallOptions = {}): Promise<Secret> {
    return this.transport.data("rotateSecret", { params: { secretId }, body: { value } }, options);
  }

  /** Stops it from working everywhere it is bound. Sent once, never retried. */
  async revoke(secretId: string, options: CallOptions = {}): Promise<Secret> {
    return this.transport.data("revokeSecret", { params: { secretId } }, options);
  }

  /** Deletes it. Sent once, never retried. */
  async delete(secretId: string, options: CallOptions = {}): Promise<SecretDeletion> {
    return this.transport.data("deleteSecret", { params: { secretId } }, options);
  }
}
