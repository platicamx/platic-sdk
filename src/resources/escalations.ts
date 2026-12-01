import type { CallOptions, Transport } from "../core/http.js";
import { PlaticUsageError } from "../core/errors.js";
import type { AgentEscalationLinkChange, AgentEscalationLinks, Escalation, EscalationInput, EscalationPatch } from "../core/support-contract.js";

/** Which escalations to list. Without `ids`, all the active ones. */
export interface ListEscalationsParams {
  /** Only these, up to 100. */
  ids?: readonly string[];
  /** Archived ones too. Default false. */
  includeArchived?: boolean;
}

const nothingIn = (changes: object) => Object.values(changes).every((value) => value === undefined);

/**
 * `/v1/escalations`: the workspace's library of escalations ("escalaciones"): when an agent escalates, what it
 * collects, the priority, who gets the case, whether the agent keeps replying and how long a case lives. A change
 * applies at once to every agent connected to the escalation and never to cases already open.
 */
export class Escalations {
  constructor(private readonly transport: Transport) {}

  /** The active escalations (archived too with `includeArchived`), or only `ids`. One list, no pages. */
  async list(params: ListEscalationsParams = {}, options: CallOptions = {}): Promise<Escalation[]> {
    const query = { ids: params.ids?.length ? params.ids.join(",") : undefined, includeArchived: params.includeArchived };
    return this.transport.data("listEscalations", { query }, options);
  }

  /** Creates an escalation. A retry after a lost answer gives back the first one. */
  async create(body: EscalationInput, options: CallOptions = {}): Promise<Escalation> {
    return this.transport.data("createEscalation", { body }, options);
  }

  async get(escalationId: string, options: CallOptions = {}): Promise<Escalation> {
    return this.transport.data("getEscalation", { params: { escalationId } }, options);
  }

  /**
   * Changes an escalation over its current version: each section sent replaces that whole section, and the last write
   * wins. If others kept changing it meanwhile, `ConflictError` `CONFLICT` and nothing was saved: try again. Sent once.
   */
  async update(escalationId: string, changes: EscalationPatch, options: CallOptions = {}): Promise<Escalation> {
    if (nothingIn(changes)) throw new PlaticUsageError("updateEscalation needs at least one change");
    return this.transport.data("updateEscalation", { params: { escalationId }, body: changes }, options);
  }

  /** Archives an escalation: agents stop escalating with it and it cannot be connected; open cases go on. Idempotent. */
  async archive(escalationId: string, options: CallOptions = {}): Promise<Escalation> {
    return this.transport.data("archiveEscalation", { params: { escalationId } }, options);
  }
}

/**
 * `/v1/agents/{agentId}/escalations`: the escalations an agent may escalate with. They live in the agent's published
 * version (`assistance.escalations`): each change creates a version from the published one with only that connection
 * changed and publishes it (`409 DRAFT_PENDING` while the draft has unpublished changes).
 */
export class AgentEscalations {
  constructor(private readonly transport: Transport) {}

  /** The connections of the published version, in order. */
  async list(agentId: string, options: CallOptions = {}): Promise<AgentEscalationLinks> {
    return this.transport.data("listAgentEscalations", { params: { agentId } }, options);
  }

  /**
   * Connects an escalation to the agent (at the end, `enabled` true by default), or turns its connection on or off.
   * `changed: false` when it already was so. An escalation that does not exist or is archived is `InvalidConfigError`
   * `INVALID_ESCALATION`.
   */
  async connect(agentId: string, escalationId: string, params: { enabled?: boolean } = {}, options: CallOptions = {}): Promise<AgentEscalationLinkChange> {
    const body = params.enabled === undefined ? {} : { enabled: params.enabled };
    return this.transport.data("connectAgentEscalation", { params: { agentId, escalationId }, body }, options);
  }

  /** Disconnects an escalation from the agent; it stays in the library and open cases do not change. Null when the API answers 204. */
  async disconnect(agentId: string, escalationId: string, options: CallOptions = {}): Promise<AgentEscalationLinkChange | null> {
    return this.transport.data("disconnectAgentEscalation", { params: { agentId, escalationId } }, options);
  }
}
