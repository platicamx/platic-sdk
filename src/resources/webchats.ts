import type { CallOptions, Transport } from "../core/http.js";
import type { CreateWebChatParams, UpdateWebChatParams, WebChat, WebChatDeletion } from "../core/webchats-contract.js";

/**
 * `/v1/webchats`: the chat widget for your site (`mode: "embed"`), a page hosted by Platica (`"page"`) or both
 * (`"both"`, the default). A web chat is created published and answers with `embed.script`, the code to paste in the
 * site. It is also a channel: its id (`wc-…`) is the one `channels.list` shows, `channels.disconnect` turns it off and
 * `publish` turns it on again.
 *
 * What applies when: `name`, `agentId`, `mode` and `allowedDomains` apply at once; every change of `config`
 * (`enabled` and `behavior.displayRules` included) stays in the draft (`hasUnpublishedChanges: true`) until
 * `publish`, like an agent's draft.
 *
 * Retries: the API takes no retry key here. After a 503 on a change the API asks to read the web chat before trying
 * again, because the change may have been applied: `update`, `publish` and `delete` end in the same state when
 * repeated, so the SDK repeats them as they are; `create` makes a new web chat each time, so it is sent once and never
 * retried. The changes wait up to 70 s by default, a little longer than the API waits for the web chat service.
 */
export class WebChats {
  constructor(private readonly transport: Transport) {}

  /** Every web chat of the workspace, each with its configuration and how to embed it. One list, without pagination. */
  async list(options: CallOptions = {}): Promise<WebChat[]> {
    return this.transport.data("listWebchats", {}, options);
  }

  /**
   * One web chat, by its id (`wc-…`). `config` is the draft; `hasUnpublishedChanges` says whether it differs from what
   * is live. `NotFoundError` (`WEBCHAT_NOT_FOUND`) when it is not in the workspace.
   */
  async get(webchatId: string, options: CallOptions = {}): Promise<WebChat> {
    return this.transport.data("getWebchat", { params: { webchatId } }, options);
  }

  /**
   * Creates a web chat, published, and returns it with `embed`: `script` and `inline` with `mode` `embed` or `both`,
   * `pageUrl` with `page` or `both`. What `config` leaves out takes Platica's defaults; with `allowedDomains` and no
   * `config.behavior.displayRules` it shows on every path of those domains. Without `allowedDomains` the widget loads
   * on no site (the page, with `page` or `both`, still works).
   *
   * Sent once, never retried: each call makes a new web chat and the API takes no key that would keep a repeat from
   * making a second one. After a 503 (`WEBCHAT_SERVICE_UNAVAILABLE`, `WEBCHAT_SERVICE_TIMEOUT`), a timeout or a lost
   * answer it may have been created: look for it with `list` before creating it again. `InvalidRequestError`
   * (`INVALID_REQUEST`, each problem in `issues`) for a body or a `config` the service refuses, an image it could not
   * process among them; `NotFoundError` (`AGENT_NOT_FOUND`) for an `agentId` that does not exist. Waits up to 70 s by
   * default.
   *
   * ```ts
   * const webchat = await platic.webchats.create({ name: "Support", agentId: agent.id, allowedDomains: ["example.com"] });
   * console.log(webchat.embed.script);
   * ```
   */
  async create(params: CreateWebChatParams, options: CallOptions = {}): Promise<WebChat> {
    return this.transport.data("createWebchat", { body: params }, options);
  }

  /**
   * Changes only what you send (at least one field) and returns the web chat.
   *
   * - At once: `name`, `agentId` (the next conversation is answered by that agent), `mode` (`embed` changes in the same
   *   answer) and `allowedDomains`. Changing `allowedDomains` without `config.behavior.displayRules` also moves the
   *   draft's rules to the new domains, and those rules wait for `publish`.
   * - At `publish`: `config`, merged over the draft (objects merge, lists are replaced whole, `null` removes an
   *   optional field). The answer has `hasUnpublishedChanges: true`; what visitors see does not change yet.
   *
   * A change that changes nothing returns the web chat as it is. Two changes of `config` at the same time may
   * overwrite each other: the last one wins. Repeated as it is after a failure, a 503 included: a repeat leaves the
   * same state. If it still fails, read it with `get` to see what was applied. Waits up to 70 s by default.
   */
  async update(webchatId: string, changes: UpdateWebChatParams, options: CallOptions = {}): Promise<WebChat> {
    return this.transport.data("updateWebchat", { params: { webchatId }, body: changes }, options);
  }

  /**
   * Puts the draft of `config` live and returns the web chat, `hasUnpublishedChanges: false`. A web chat turned off
   * with `channels.disconnect` is turned on again too (its pending draft is published with it); it shows unless
   * `config.enabled` is `false`, which keeps it paused (`health` `paused`). Publishing without changes publishes the
   * same again.
   *
   * Repeated as it is after a failure, a 503 included: a 503 while turning it on may leave it on but not yet loading
   * on the site, and another `publish` finishes. Waits up to 70 s by default.
   */
  async publish(webchatId: string, options: CallOptions = {}): Promise<WebChat> {
    return this.transport.data("publishWebchat", { params: { webchatId } }, options);
  }

  /**
   * Deletes it for good, with its configuration, its page and its images: the code pasted in sites stops working, so
   * take it out of the site. To only turn it off and keep it, use `channels.disconnect`.
   *
   * Deleting it again answers the same `{ id, deleted: true }` (which does not tell an id already deleted from one
   * that never existed), so it is repeated as it is after a failure, a 503 included. Waits up to 70 s by default.
   */
  async delete(webchatId: string, options: CallOptions = {}): Promise<WebChatDeletion> {
    return this.transport.data("deleteWebchat", { params: { webchatId } }, options);
  }
}
