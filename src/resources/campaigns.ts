import type {
  Campaign,
  CampaignAudienceAddition,
  CampaignAudienceInput,
  CampaignAudienceMember,
  CampaignAudienceRemoval,
  CampaignAudienceSource,
  CampaignAudienceSourceResult,
  CampaignAudienceTarget,
  CampaignAudienceTargetResult,
  CampaignDeletion,
  CampaignDetail,
  CampaignFunnel,
  CampaignFunnelParams,
  CampaignGoal,
  CampaignGoalCreation,
  CampaignGoalUpdate,
  CampaignReport,
  CampaignReportParams,
  CampaignRunExport,
  CampaignSendDecisions,
  CampaignSendPreview,
  CampaignSendResult,
  CampaignUpdate,
  CreateCampaignGoalParams,
  CreateCampaignParams,
  ListCampaignAudienceParams,
  ListCampaignsParams,
  SendCampaignParams,
  UpdateCampaignGoalParams,
  UpdateCampaignParams,
} from "../core/campaigns-contract.js";
import type { CallOptions, Transport } from "../core/http.js";
import { paginate, type Page } from "../core/pagination.js";

/**
 * `/v1/campaigns`: WhatsApp campaigns, a template sent to an audience. Every call acts on one workspace: a credential
 * that covers several needs the client's `workspace` option. Creating or changing a campaign with
 * a template that does not exist answers 500 (`InternalServerError`), not 400: the API answers every failure of those
 * two past validation, and of the audience changes past the campaign's lookup, as a 500.
 *
 * Sending takes two steps: `previewSend` shows what would go out and answers a one-time `confirmation`, and `send`
 * sends exactly that with the same decisions. Then `funnel`, `report` and `runs.export` say how it went.
 */
export class Campaigns {
  /** Who a campaign is sent to. */
  readonly audience: CampaignAudience;
  /** What a campaign measures in its conversations. */
  readonly goals: CampaignGoals;
  /** Each send of a campaign. */
  readonly runs: CampaignRuns;

  constructor(private readonly transport: Transport) {
    this.audience = new CampaignAudience(transport);
    this.goals = new CampaignGoals(transport);
    this.runs = new CampaignRuns(transport);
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

  /**
   * One campaign, with the template it has selected (with Meta's status), the button's destination and the templates it
   * sent to review. `NotFoundError` for a deleted one.
   */
  async get(campaignId: string, options: CallOptions = {}): Promise<CampaignDetail> {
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
   * `ctaTargetUrl` (with `ctaLabel`) sets the button's destination, measured per recipient; `cta: null` removes it.
   */
  async update(campaignId: string, changes: UpdateCampaignParams, options: CallOptions = {}): Promise<CampaignUpdate> {
    return this.transport.data("updateCampaign", { params: { campaignId }, body: changes }, options);
  }

  /** Deletes the campaign. Sent once, never retried: deleting it again answers 404. */
  async delete(campaignId: string, options: CallOptions = {}): Promise<CampaignDeletion> {
    return this.transport.data("deleteCampaign", { params: { campaignId } }, options);
  }

  /**
   * Shows what a send would do, without sending anything or changing the campaign: how many receive it, from which
   * number, the message rendered for real contacts, the cost and who answers. Its `confirmation` is the only thing
   * `send` takes: it lasts 30 minutes and one send. Without `confirmation` (`requiere_autorizacion: true`, more than
   * 5,000 messages in 24 hours) a person launches it from the campaign's dashboard. A sender that is not in the
   * template's WhatsApp account, or a template that is not approved, is refused with Platica's explanation. Repeated
   * after a failure: it sends nothing.
   */
  async previewSend(campaignId: string, decisions: CampaignSendDecisions, options: CallOptions = {}): Promise<CampaignSendPreview> {
    return this.transport.data("previewCampaignSend", { params: { campaignId }, body: decisions }, options);
  }

  /**
   * Sends (or schedules, with `scheduledDates`) exactly what `previewSend` showed: pass its `confirmation` and the same
   * decisions. If anything changed since (audience, template, destination), nothing is sent: `ConflictError` (409) with
   * what changed in `details`; preview again. A `confirmation` used once answers 409 too. Returns as soon as the send is
   * queued, with its `runId`; follow it with `funnel`. Sent once, never retried: after a timeout or a lost answer, look
   * at `funnel` before previewing again.
   */
  async send(campaignId: string, params: SendCampaignParams, options: CallOptions = {}): Promise<CampaignSendResult> {
    return this.transport.data("sendCampaign", { params: { campaignId }, body: params }, options);
  }

  /**
   * The campaign's report in a date range (both ends or neither; without them, the current month): global metrics, the
   * messages per day and each goal's completion. `include` computes only those sections.
   */
  async report(campaignId: string, params: CampaignReportParams = {}, options: CallOptions = {}): Promise<CampaignReport> {
    const query = { startDate: params.startDate, endDate: params.endDate, include: params.include?.join(",") };
    return this.transport.data("getCampaignReport", { params: { campaignId }, query }, options);
  }

  /**
   * The funnel of each run (each send): sent, delivered, read, click and purchase, with distinct people per step, the
   * rates and the money attributed (in cents). Without `runId`, the latest runs.
   */
  async funnel(campaignId: string, params: CampaignFunnelParams = {}, options: CallOptions = {}): Promise<CampaignFunnel> {
    return this.transport.data("getCampaignFunnel", { params: { campaignId }, query: { runId: params.runId, limit: params.limit } }, options);
  }
}

/** `/v1/campaigns/{campaignId}/goals`. */
export class CampaignGoals {
  constructor(private readonly transport: Transport) {}

  /** The campaign's goals. */
  async list(campaignId: string, options: CallOptions = {}): Promise<CampaignGoal[]> {
    const data = await this.transport.data("listCampaignGoals", { params: { campaignId } }, options);
    return data.goals;
  }

  /**
   * Creates a goal: every conversation that meets `criteria` counts. A goal with the same name in the campaign is
   * answered instead (`alreadyExisted: true`), so it is repeated after a failure.
   */
  async create(campaignId: string, params: CreateCampaignGoalParams, options: CallOptions = {}): Promise<CampaignGoalCreation> {
    return this.transport.data("createCampaignGoal", { params: { campaignId }, body: params }, options);
  }

  /** Changes a goal's name, criteria or both. `NotFoundError` `GOAL_NOT_FOUND` when the campaign has no goal with that id. */
  async update(campaignId: string, goalId: string, changes: UpdateCampaignGoalParams, options: CallOptions = {}): Promise<CampaignGoalUpdate> {
    return this.transport.data("updateCampaignGoal", { params: { campaignId, goalId }, body: changes }, options);
  }
}

/** `/v1/campaigns/{campaignId}/runs`. */
export class CampaignRuns {
  constructor(private readonly transport: Transport) {}

  /**
   * Exports a run, one CSV row per recipient (who received, read, clicked or bought), and answers a `downloadUrl` that
   * expires in an hour. The file carries customers' phone numbers. Works once the run is delivering, completed, failed
   * or cancelled; while it is sending or scheduled the list still changes. Waits up to 310 s by default.
   */
  async export(campaignId: string, runId: string, options: CallOptions = {}): Promise<CampaignRunExport> {
    return this.transport.data("exportCampaignRun", { params: { campaignId, runId } }, options);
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

  /**
   * Adds contacts by phone number, creating the ones that do not exist; adding one twice leaves it once. Or, instead of
   * a list, from one source: every result of a `clients.search` (`searchId`, not only the page you saw), every contact
   * with a `tag`, or `clientIds`; with `dryRun: true` it only counts.
   */
  async add(campaignId: string, clients: readonly CampaignAudienceInput[], options?: CallOptions): Promise<CampaignAudienceAddition>;
  async add(campaignId: string, source: CampaignAudienceSource, options?: CallOptions): Promise<CampaignAudienceSourceResult>;
  async add(
    campaignId: string,
    input: readonly CampaignAudienceInput[] | CampaignAudienceSource,
    options: CallOptions = {},
  ): Promise<CampaignAudienceAddition | CampaignAudienceSourceResult> {
    const body = isClientList(input) ? { clients: [...input] } : input;
    return this.transport.data("addCampaignAudience", { params: { campaignId }, body }, options);
  }

  /**
   * Removes many contacts at once: every result of a `clients.search` (`searchId`), contact ids or phone numbers. The
   * contacts stay in the workspace.
   */
  async removeMany(campaignId: string, target: CampaignAudienceTarget, options: CallOptions = {}): Promise<CampaignAudienceTargetResult> {
    return this.transport.data("removeCampaignAudience", { params: { campaignId }, body: target }, options);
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

function isClientList(input: readonly CampaignAudienceInput[] | CampaignAudienceSource): input is readonly CampaignAudienceInput[] {
  return Array.isArray(input);
}
