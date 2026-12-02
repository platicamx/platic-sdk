import type { CallOptions, Transport } from "../core/http.js";
import { paginate, type ListParams, type Page } from "../core/pagination.js";
import type {
  AgentResource,
  CompareResult,
  CopyAgentRequest,
  CreateAgentRequest,
  CreateSubagentRequest,
  CreateSubagentResult,
  CurrentPublication,
  DraftChangeResult,
  DraftResource,
  ListAgentsData,
  ListPublicationsData,
  ListVersionsData,
  PublishRequest,
  ReplaceDraftRequest,
  RestoreVersionRequest,
  RollbackRequest,
  SetSubagentLinkRequest,
  UpdateDraftRequest,
  UpdateIdentityRequest,
  ValidateDraftRequest,
  ValidationResult,
  VersionResource,
} from "../generated/types.js";
import { AgentTemplateSetups } from "./agent-templates.js";
import { AgentEscalations } from "./escalations.js";
import { AgentEvals } from "./evals.js";
import { AgentFiles } from "./files.js";
import { AgentTools } from "./tools.js";

/** An agent as `agents.list` shows it. */
export type AgentSummary = ListAgentsData[number];
/** A version as `agents.versions.list` shows it; `versions.get` reads it with its config. */
export type VersionListItem = ListVersionsData[number];
/** One publication of the history (a rollback is one more). */
export type PublicationListItem = ListPublicationsData[number];

/** `agents.delete`: the agent no longer exists. */
export interface AgentDeletion {
  id: string;
  deleted: true;
}

const pageQuery = (params: ListParams) => ({ limit: params.limit, pageToken: params.pageToken });

/** `/v1/agents`: identity, lists, copies and publishing. The draft, versions, files, tools and evals hang from here. */
export class Agents {
  /** The draft being edited: read, change, replace, validate and restore. */
  readonly draft: Draft;
  /** Links to subagents, saved in the parent's draft. */
  readonly subagents: Subagents;
  /** The version history. */
  readonly versions: Versions;
  /** What is published now. Publish with `agents.publish`, go back with `agents.rollback`. */
  readonly publication: Publication;
  /** The history of publications. */
  readonly publications: Publications;
  /** The library files each agent uses: active, paused or scheduled. Live, outside versions. */
  readonly files: AgentFiles;
  /** The workspace tools each agent may call. Live, outside versions. */
  readonly tools: AgentTools;
  /** Evaluations of exact agent versions. */
  readonly evals: AgentEvals;
  /** The escalations each agent may escalate with. Each change publishes a version with only that connection. */
  readonly escalations: AgentEscalations;
  /** The pending items of an agent installed from a template (`agentTemplates.install`). */
  readonly templateSetup: AgentTemplateSetups;

  constructor(private readonly transport: Transport) {
    this.draft = new Draft(transport);
    this.subagents = new Subagents(transport);
    this.versions = new Versions(transport);
    this.publication = new Publication(transport);
    this.publications = new Publications(transport);
    this.files = new AgentFiles(transport);
    this.tools = new AgentTools(transport);
    this.evals = new AgentEvals(transport);
    this.escalations = new AgentEscalations(transport);
    this.templateSetup = new AgentTemplateSetups(transport);
  }

  /** One page of the workspace's agents. `limit` is 1 to 100 (default 20). */
  async list(params: ListParams = {}, options: CallOptions = {}): Promise<Page<AgentSummary>> {
    return this.transport.page("listAgents", { query: pageQuery(params) }, options);
  }

  /** Every agent, page after page. */
  iterate(params: Omit<ListParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<AgentSummary, void, undefined> {
    return paginate((pageToken) => this.list({ ...params, pageToken }, options));
  }

  /** The agent's identity and which versions its draft and publication are. The config lives in `draft.get`. */
  async get(agentId: string, options: CallOptions = {}): Promise<AgentResource> {
    return this.transport.data("getAgent", { params: { agentId } }, options);
  }

  /**
   * Creates an agent. Only `name` is required; the sections you send (`instructions`, `model`, `guardrails`…) are its
   * first config, and the rest take their defaults (`model: "auto"`, `modelPriority: "balanced"`…). It is born
   * published: `v1` is both its draft and its publication. `model` and `fallbackModels` follow the rules of
   * `draft.update`: an effort the model does not accept is `UNSUPPORTED_REASONING_EFFORT`, and any fallback in
   * `fallbackModels` needs a provider key connected (`MODEL_FALLBACKS_REQUIRE_OWN_KEY`).
   */
  async create(body: CreateAgentRequest, options: CallOptions = {}): Promise<AgentResource> {
    return this.transport.data("createAgent", { body }, options);
  }

  /**
   * Changes `name`, `imageUrl` (the photo), `status` (`active` or `inactive`) or `owners`, at once. Does not create a
   * version and needs no publishing: the name and photo are identity, not part of the config.
   */
  async update(agentId: string, body: UpdateIdentityRequest, options: CallOptions = {}): Promise<AgentResource> {
    return this.transport.data("updateIdentity", { params: { agentId }, body }, options);
  }

  /** Deletes the agent. It cannot be undone. Sent once, never retried. */
  async delete(agentId: string, options: CallOptions = {}): Promise<AgentDeletion> {
    return this.transport.data("deleteAgent", { params: { agentId } }, options);
  }

  /**
   * Creates a new agent from a version of this one (the published one by default; `fromVersionId` picks another).
   * The copy is born published. History, channels and tools are not copied. With `files: { include: true }` it uses
   * the same library files and is born `inactive`; until its links finish, activating or publishing it is
   * `COPY_INCOMPLETE`.
   *
   * When the library cannot link the files, the SDK repeats the same copy (that finishes the same agent, it does not
   * make another). If it still does not finish, it throws `ServiceUnavailableError` with code
   * `KNOWLEDGE_ENGINE_UNAVAILABLE` and the inactive copy's id in `error.details.agentId`: a new `copy` call makes a
   * second agent, so delete that one first.
   */
  async copy(agentId: string, body: CopyAgentRequest, options: CallOptions = {}): Promise<AgentResource> {
    return this.transport.data("copyAgent", { params: { agentId }, body }, options);
  }

  /**
   * Publishes: from the next message the agent answers with it. Without `versionId` it publishes the draft;
   * `{ versionId: "v3" }` publishes that version. `note` is kept in the publication history.
   */
  async publish(agentId: string, params: PublishRequest = {}, options: CallOptions = {}): Promise<CurrentPublication> {
    const body = params.versionId !== undefined || params.note !== undefined ? params : undefined;
    return this.transport.data("publish", { params: { agentId }, body }, options);
  }

  /** Publishes again a version that was published before. Any other version is `409 NOT_PREVIOUSLY_PUBLISHED`. */
  async rollback(agentId: string, params: RollbackRequest, options: CallOptions = {}): Promise<CurrentPublication> {
    return this.transport.data("rollback", { params: { agentId }, body: params }, options);
  }
}

export class Draft {
  constructor(private readonly transport: Transport) {}

  /** The draft: which version it is and its config (`config.instructions`, `config.guardrails`…). */
  async get(agentId: string, options: CallOptions = {}): Promise<DraftResource> {
    return this.transport.data("getDraft", { params: { agentId } }, options);
  }

  /**
   * Changes the sections you send (`{ instructions: "…" }`); the rest stay. A section that is an object merges with
   * what the draft has; a text, a list or a value (`instructions`, `model`, `fallbackModels`, `memory`…) is replaced.
   * Creates a version; production does not change until you publish.
   *
   * `model` is `"auto"` (Platica picks it following `modelPriority`: `balanced`, `speed`, `cost` or `intelligence`)
   * or a model's name. How much the model reasons is a suffix of its name, in `model` and in each `fallbackModels`
   * entry (`provider/model`): `{ model: "gpt-6.1-terra-high" }`. The efforts are `REASONING_EFFORTS`
   * (`none` to `max`); each model accepts some and has a default, used without a suffix. One the model does not accept
   * is `InvalidConfigError` `UNSUPPORTED_REASONING_EFFORT`, whose `supportedEfforts` lists the ones it does.
   *
   * Adding a fallback the agent did not have (as exact text: the same model with another suffix counts as new) needs a
   * provider key with `status: "connected"` in `aiProviders.list()`; without one it is `InvalidConfigError`
   * `MODEL_FALLBACKS_REQUIRE_OWN_KEY`, because with Platica's models the agent already switches models when one fails.
   * Keeping, removing or reordering the fallbacks it has, or emptying the list, always works.
   */
  async update(agentId: string, changes: UpdateDraftRequest, options: CallOptions = {}): Promise<DraftChangeResult> {
    return this.transport.data("updateDraft", { params: { agentId }, body: changes }, options);
  }

  /**
   * Replaces the whole draft config: `{ config, note? }`, with every section. Creates a version. `model` and
   * `fallbackModels` follow the rules of `update` (`UNSUPPORTED_REASONING_EFFORT`, `MODEL_FALLBACKS_REQUIRE_OWN_KEY`).
   * `schedule.outOfServiceBehavior` is `limited` or `outOfService`: a config read back may still say `queue`, the
   * former value, which the API now treats as `limited`; send `limited` in its place.
   */
  async replace(agentId: string, body: ReplaceDraftRequest, options: CallOptions = {}): Promise<DraftChangeResult> {
    return this.transport.data("replaceDraft", { params: { agentId }, body }, options);
  }

  /**
   * What saving these changes and then publishing would say, without saving anything. The problems come back as
   * `issues` (`INVALID_CONFIG`, `INVALID_SUBAGENT_LINK`, `UNSUPPORTED_REASONING_EFFORT`,
   * `MODEL_FALLBACKS_REQUIRE_OWN_KEY`), not as an error.
   */
  async validate(agentId: string, changes: ValidateDraftRequest, options: CallOptions = {}): Promise<ValidationResult> {
    return this.transport.data("validateDraft", { params: { agentId }, body: changes }, options);
  }

  /**
   * Copies an old version into the draft as a new version. Production does not change. `model` and
   * `fallbackModels` follow the rules of `update`: a version that brings back a fallback the draft no longer has needs a provider key connected
   * (`MODEL_FALLBACKS_REQUIRE_OWN_KEY`), and an effort its model does not accept is `UNSUPPORTED_REASONING_EFFORT`.
   */
  async restore(agentId: string, params: RestoreVersionRequest, options: CallOptions = {}): Promise<DraftChangeResult> {
    return this.transport.data("restoreVersion", { params: { agentId }, body: params }, options);
  }
}

export class Subagents {
  constructor(private readonly transport: Transport) {}

  /**
   * Creates a child agent (born published, `child` takes the same as `agents.create`, `model` rules included) and
   * links it in the parent's draft.
   */
  async create(agentId: string, body: CreateSubagentRequest, options: CallOptions = {}): Promise<CreateSubagentResult> {
    return this.transport.data("createSubagent", { params: { agentId }, body }, options);
  }

  /** Adds or replaces the link to `childId` in the parent's draft. */
  async link(agentId: string, childId: string, body: SetSubagentLinkRequest, options: CallOptions = {}): Promise<DraftChangeResult> {
    return this.transport.data("setSubagentLink", { params: { agentId, childId }, body }, options);
  }

  /** Removes the link to `childId` from the parent's draft. The child agent is not touched. */
  async unlink(agentId: string, childId: string, options: CallOptions = {}): Promise<DraftChangeResult> {
    return this.transport.data("removeSubagentLink", { params: { agentId, childId } }, options);
  }
}

export class Versions {
  constructor(private readonly transport: Transport) {}

  /** One page of versions, newest first. */
  async list(agentId: string, params: ListParams = {}, options: CallOptions = {}): Promise<Page<VersionListItem>> {
    return this.transport.page("listVersions", { params: { agentId }, query: pageQuery(params) }, options);
  }

  /** Every version, newest first, page after page. Each item is a summary; `get` reads one with its config. */
  iterate(agentId: string, params: Omit<ListParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<VersionListItem, void, undefined> {
    return paginate((pageToken) => this.list(agentId, { ...params, pageToken }, options));
  }

  /** A version with its full config. `versionId` looks like `v3`. */
  async get(agentId: string, versionId: string, options: CallOptions = {}): Promise<VersionResource> {
    return this.transport.data("getVersion", { params: { agentId, versionId } }, options);
  }

  /** The sections that differ between `versionId` and `withVersionId`. */
  async compare(agentId: string, versionId: string, withVersionId: string, options: CallOptions = {}): Promise<CompareResult> {
    return this.transport.data("compareVersions", { params: { agentId, versionId }, query: { with: withVersionId } }, options);
  }
}

export class Publication {
  constructor(private readonly transport: Transport) {}

  /** What is published now, and the last publication. */
  async get(agentId: string, options: CallOptions = {}): Promise<CurrentPublication> {
    return this.transport.data("getPublication", { params: { agentId } }, options);
  }
}

export class Publications {
  constructor(private readonly transport: Transport) {}

  /** One page of the publication history, newest first. */
  async list(agentId: string, params: ListParams = {}, options: CallOptions = {}): Promise<Page<PublicationListItem>> {
    return this.transport.page("listPublications", { params: { agentId }, query: pageQuery(params) }, options);
  }

  /** Every publication, newest first (a rollback is one more), page after page. */
  iterate(agentId: string, params: Omit<ListParams, "pageToken"> = {}, options: CallOptions = {}): AsyncGenerator<PublicationListItem, void, undefined> {
    return paginate((pageToken) => this.list(agentId, { ...params, pageToken }, options));
  }
}
