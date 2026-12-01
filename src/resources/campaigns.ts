import type {
  Campaign,
  CampaignAudienceAddition,
  CampaignAudienceInput,
  CampaignAudienceMember,
  CampaignAudienceRemoval,
  CampaignDeletion,
  CampaignSendResult,
  CampaignUpdate,
  CreateCampaignParams,
  ListCampaignAudienceParams,
  ListCampaignsParams,
  SendCampaignParams,
  UpdateCampaignParams,
} from "../core/campaigns-contract.js";
import type { CallOptions, Transport } from "../core/http.js";
import { paginate, type Page } from "../core/pagination.js";

/**
 * `/v1/campaigns`: WhatsApp campaigns, a template sent to an audience. Every call acts on one workspace: a credential
 * that covers several needs the client's `workspace` option. Creating or changing a campaign with
 * a template that does not exist answers 500 (`InternalServerError`), not 400: the API answers every failure of those
 * two past validation, and of the audience changes past the campaign's lookup, as a 500.
 */
export class Campaigns {
  /** Who a campaign is sent to. */
  readonly audience: CampaignAudience;

  constructor(private readonly transport: Transport) {
    this.audience = new CampaignAudience(transport);
  }

  /** One page of the workspace's campaigns, newest first. */
  async list(params: ListCampaignsParams = {}, options: CallOptions = {}): Promise<Page<Campaign>> {
    const query = { limit: params.limit, pageToken: params.pageToken, sortBy: params.sortBy, sortDirection: params.sortDirection };
    return this.transport.page("listCampaigns", { query }, options);
  }

  /** Every campaign, page after page. */
  iterate(params: Omit<ListCampaignsParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<Campaign, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /** One campaign. `NotFoundError` for a deleted one. */
  async get(campaignId: string, options: CallOptions = {}): Promise<Campaign> {
    return this.transport.data("getCampaign", { params: { campaignId } }, options);
  }

  /**
   * Creates a campaign. With `templateName`, `language` picks the template's language version and the campaign keeps
   * the one it found; a template it cannot use is `InvalidRequestError` `TEMPLATE_NOT_FOUND` or `TEMPLATE_NOT_APPROVED`.
   * Sent once, never retried: the API does not check titles, so a repeat would make a second one.
   */
  async create(params: CreateCampaignParams, options: CallOptions = {}): Promise<Campaign> {
    return this.transport.data("createCampaign", { body: params }, options);
  }

  /**
   * Changes the fields you send and returns them with the new `lastUpdate`. A new `templateName`, or `language` alone,
   * reads the template's version again (only `language` changes the version of the campaign's template).
   */
  async update(campaignId: string, changes: UpdateCampaignParams, options: CallOptions = {}): Promise<CampaignUpdate> {
    return this.transport.data("updateCampaign", { params: { campaignId }, body: changes }, options);
  }

  /** Deletes the campaign. Sent once, never retried: deleting it again answers 404. */
  async delete(campaignId: string, options: CallOptions = {}): Promise<CampaignDeletion> {
    return this.transport.data("deleteCampaign", { params: { campaignId } }, options);
  }

  /**
   * Sends the campaign's template to its audience from `channelId`, now or at `template.scheduledDates`, and returns
   * what Platica answered. A send that Platica skipped still answers 200: check `success` and `skipped`. Sent once,
   * never retried, and waits up to 120 s by default: after a timeout or a lost answer it may be going out.
   */
  async send(campaignId: string, params: SendCampaignParams, options: CallOptions = {}): Promise<CampaignSendResult | string> {
    return this.transport.data("sendCampaign", { params: { campaignId }, body: params }, options);
  }
}

/** `/v1/campaigns/{campaignId}/audience`. */
export class CampaignAudience {
  constructor(private readonly transport: Transport) {}

  /** One page of the campaign's audience. */
  async get(campaignId: string, params: ListCampaignAudienceParams = {}, options: CallOptions = {}): Promise<Page<CampaignAudienceMember>> {
    const query = { limit: params.limit, pageToken: params.pageToken, sortBy: params.sortBy, sortDirection: params.sortDirection };
    return this.transport.page("getCampaignAudience", { params: { campaignId }, query }, options);
  }

  /** The whole audience, page after page. */
  iterate(campaignId: string, params: Omit<ListCampaignAudienceParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<CampaignAudienceMember, void, undefined> {
    return paginate((pageToken) => this.get(campaignId, { ...params, pageToken }, options));
  }

  /** Adds contacts by phone number, creating the ones that do not exist; adding one twice leaves it once. */
  async add(campaignId: string, clients: readonly CampaignAudienceInput[], options: CallOptions = {}): Promise<CampaignAudienceAddition> {
    return this.transport.data("addCampaignAudience", { params: { campaignId }, body: { clients: [...clients] } }, options);
  }

  /** Removes one contact from the audience, by its phone number (not its id). The contact stays in the workspace. */
  async remove(campaignId: string, phoneNumber: string, options: CallOptions = {}): Promise<CampaignAudienceRemoval> {
    return this.transport.data("removeCampaignAudienceMember", { params: { campaignId, phoneNumber } }, options);
  }

  /** Removes every contact from the audience. The contacts stay in the workspace. */
  async clear(campaignId: string, options: CallOptions = {}): Promise<CampaignAudienceRemoval> {
    return this.transport.data("clearCampaignAudience", { params: { campaignId } }, options);
  }
}
