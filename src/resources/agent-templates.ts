import type { AgentTemplate, AgentTemplateSetup, InstalledAgentTemplate, UpdateTemplateSetupParams } from "../core/agent-templates-contract.js";
import type { CallOptions, Transport } from "../core/http.js";
import { PlaticUsageError } from "../core/errors.js";

/** `nextStep` of the answer: the API writes it next to `data`, not inside it. */
const nextStepOf = (body: unknown): string => {
  const nextStep = typeof body === "object" && body !== null ? (body as { nextStep?: unknown }).nextStep : undefined;
  return typeof nextStep === "string" ? nextStep : "";
};

/**
 * `/v1/agent-templates`: ready-made agents. Installing one creates a new agent, as a draft, with a list of pending
 * items to finish it (`agents.templateSetup`): business details missing from its instructions, tools to connect, a
 * channel and suggested knowledge. Each item is resolved with the methods of agents, tools, channels and files, and
 * Platica marks it done when it sees it in the agent. Reading needs read access to Agentes; installing, write access.
 *
 * Errors: `PlaticApiError` 402 `CREDIT_LIMIT_REACHED` (the workspace has no credit left); `PermissionDeniedError`
 * `FORBIDDEN`, `INSUFFICIENT_SCOPE` or `READ_ONLY_CREDENTIAL`; `NotFoundError` `AGENT_TEMPLATE_NOT_FOUND`;
 * `ConflictError` `AGENT_TEMPLATE_UNAVAILABLE` (the workspace does not use the agent model with versions);
 * `ServiceUnavailableError` `UPSTREAM_ERROR` (502) or `TEMPORARILY_UNAVAILABLE` (503).
 */
export class AgentTemplates {
  constructor(private readonly transport: Transport) {}

  /** Every published template, with what it does, its channels and tools and the pending items it leaves. One list, no pages. */
  async list(options: CallOptions = {}): Promise<AgentTemplate[]> {
    return this.transport.data("listAgentTemplates", {}, options);
  }

  /**
   * Creates a new agent, as a draft, from the latest version of the template, with its pending items; details the
   * workspace already has are filled in. It serves no one until it is published (`agents.publish`).
   *
   * Each call creates another agent: it is sent once, never retried. After a timeout or a lost answer, look for the
   * agent with `agents.list` before installing again. When the agent was created but its list of pending items could
   * not be saved, the error carries the agent in `details.agentId`: delete it or finish it in Platica before installing
   * again. With an OAuth token the agent's owner is its person; an API key has no person.
   */
  async install(slug: string, options: CallOptions = {}): Promise<InstalledAgentTemplate> {
    const answer = await this.transport.call("installAgentTemplate", { params: { slug } }, options);
    return { ...answer.data, nextStep: nextStepOf(answer.body) };
  }
}

/**
 * `/v1/agents/{agentId}/template-setup`: the pending items of an agent installed from a template, checked against the
 * agent as it is now (its draft): an item is `done` once Platica sees it in the agent, never marked by hand. `nextStep`
 * says, in English, what is still missing and how to resolve it.
 *
 * Errors: `InvalidRequestError` `INVALID_REQUEST` or `AGENT_TEMPLATE_SLOT_REQUIRED` (a required item cannot be skipped);
 * `NotFoundError` `AGENT_NOT_FOUND`, `AGENT_TEMPLATE_SETUP_NOT_FOUND` (the agent does not come from a template) or
 * `AGENT_TEMPLATE_SLOT_NOT_FOUND`; `ConflictError` `AGENT_TEMPLATE_SETUP_INCOMPLETE` (`complete` with required items
 * pending) or `AGENT_TEMPLATE_SETUP_CLOSED` (`skip` or `unskip` once the list was completed or dismissed;
 * `details.status` says which); the permission errors of `agentTemplates`.
 */
export class AgentTemplateSetups {
  constructor(private readonly transport: Transport) {}

  /** The agent's pending items. `setup` is `null` when the agent does not come from a template. */
  async get(agentId: string, options: CallOptions = {}): Promise<AgentTemplateSetup> {
    const answer = await this.transport.call("getAgentTemplateSetup", { params: { agentId } }, options);
    return { ...answer.data, nextStep: nextStepOf(answer.body) };
  }

  /**
   * Skips an optional item or makes it pending again (`skip`, `unskip`, with `slotId`), finishes the list (`complete`,
   * once every required item is done) or dismisses it (`dismiss`). None of them changes or publishes the agent.
   * Repeating an action leaves the list the same, so it is retried like a read.
   */
  async update(agentId: string, params: UpdateTemplateSetupParams, options: CallOptions = {}): Promise<AgentTemplateSetup> {
    if ((params.action === "skip" || params.action === "unskip") && !params.slotId) {
      throw new PlaticUsageError(`updateAgentTemplateSetup: ${params.action} needs the slotId of the item`);
    }
    const body = params.slotId === undefined ? { action: params.action } : { action: params.action, slotId: params.slotId };
    const answer = await this.transport.call("updateAgentTemplateSetup", { params: { agentId }, body }, options);
    return { ...answer.data, nextStep: nextStepOf(answer.body) };
  }
}
