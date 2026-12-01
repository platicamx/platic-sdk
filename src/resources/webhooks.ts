import type { CallOptions, Transport } from "../core/http.js";
import type { BindSecretParams } from "../core/tools-contract.js";
import type { CreateWebhookRequest, UpdateWebhookRequest, Webhook, WebhookDeletion, WebhookEventCatalog } from "../core/secrets-contract.js";

/**
 * `/v1/webhooks`: Platica events sent to your URL. Creating or changing a webhook verifies the destination first;
 * one that does not pass is saved inactive, and `activation.reason` says why.
 */
export class Webhooks {
  constructor(private readonly transport: Transport) {}

  /** Every event a webhook can subscribe to, also grouped by category. */
  async events(options: CallOptions = {}): Promise<WebhookEventCatalog> {
    return this.transport.data("listWebhookEvents", {}, options);
  }

  /**
   * Every webhook of the workspace, each with its `workspaceId`. One list. A credential that covers several workspaces
   * needs the client's `workspace` option.
   */
  async list(options: CallOptions = {}): Promise<Webhook[]> {
    return this.transport.data("listWebhooks", {}, options);
  }

  /** One webhook, with its secret slots and `nextStep`. `NotFoundError` `WEBHOOK_NOT_FOUND` when it is not in the workspace. */
  async get(webhookId: string, options: CallOptions = {}): Promise<Webhook> {
    return this.transport.data("getWebhook", { params: { webhookId } }, options);
  }

  /** Creates it and verifies the destination; active when it passes. Waits up to 120 s by default. */
  async create(body: CreateWebhookRequest, options: CallOptions = {}): Promise<Webhook> {
    return this.transport.data("createWebhook", { body }, options);
  }

  /** Changes the fields you send; `active` pauses or reactivates it (the destination is verified first). */
  async update(webhookId: string, changes: UpdateWebhookRequest, options: CallOptions = {}): Promise<Webhook> {
    return this.transport.data("updateWebhook", { params: { webhookId }, body: changes }, options);
  }

  /** Binds a secret of `/v1/secrets` to one of the webhook's slots (`webhook.secret`, `header:<name>`). */
  async bindSecret(webhookId: string, params: BindSecretParams, options: CallOptions = {}): Promise<Webhook> {
    return this.transport.data("bindWebhookSecret", { params: { webhookId }, body: params }, options);
  }

  /**
   * Verifies the destination again and activates the webhook when it passes. It answers whether it passed or not:
   * look at `active` and `activation.reason`. Waits up to 120 s by default.
   */
  async test(webhookId: string, options: CallOptions = {}): Promise<Webhook> {
    return this.transport.data("testWebhook", { params: { webhookId } }, options);
  }

  /** Deletes it: `{ id, deleted: true, workspaceId }`. */
  async delete(webhookId: string, options: CallOptions = {}): Promise<WebhookDeletion> {
    return this.transport.data("deleteWebhook", { params: { webhookId } }, options);
  }
}
