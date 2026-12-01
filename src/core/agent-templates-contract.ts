/*
 * Agent templates (`/v1/agent-templates`, `/v1/agents/{agentId}/template-setup`): ready-made agents. Installing one
 * creates a new agent, as a draft, with a list of pending items to finish it. Written by hand from the API's
 * `agent-templates-v1.json` (1.0.0) and its route handler; see openapi/SOURCE.md. Texts of a template and of its
 * items are in Spanish, as Platica shows them; `nextStep` is in English.
 */

/** What an agent of the template is for. */
export type AgentTemplateCategory = "support" | "sales" | "marketing" | "operations" | "internal";

/**
 * The kind of a pending item: `variable` (business details missing from the draft's instructions), `tool` (a tool to
 * connect), `channel` (a channel for the agent) or `knowledge` (files to add).
 */
export type TemplateSlotKind = "variable" | "tool" | "channel" | "knowledge";

/** A channel or tool of the directory, with its logo. */
export interface AgentTemplateItem {
  id: string;
  name: string;
  logoUrl: string | null;
}

/** One template of the directory (`agentTemplates.list`). */
export interface AgentTemplate {
  /** Stable id of the template: what `agentTemplates.install` takes. */
  slug: string;
  /** The published version; installing always takes the latest. */
  version: number;
  name: string;
  /** One line on what the agent does. */
  summary: string;
  description: string;
  category: AgentTemplateCategory;
  /** What the agent does, one item each. */
  does: string[];
  /** Who it is for. */
  team: string;
  /** What it needs to know. */
  knowledge: string;
  /** Channels it is made for, such as `whatsapp` or `webchat`. */
  channels: AgentTemplateItem[];
  /** Tools the agent uses: MCP servers or apps of Platica. */
  tools: AgentTemplateItem[];
  /** Platica features the agent comes with. */
  features: Array<{ id: string; name: string }>;
  /** The avatar the agent is born with. */
  imageUrl: string | null;
  /** The pending items an installed agent starts with. */
  slots: Array<{ id: string; kind: TemplateSlotKind; label: string; required: boolean }>;
}

/** What every pending item has, whatever its kind. */
interface TemplateSetupSlotBase {
  /** What `templateSetup.update` takes as `slotId` to skip it or make it pending again. */
  id: string;
  label: string;
  /** What is missing, or what was found. */
  detail: string;
  /** A required item cannot be skipped. */
  required: boolean;
  /** `done` when Platica sees it in the agent: it is checked again on every read, never marked by hand. */
  state: "pending" | "done" | "skipped";
  /** Where Platica resolves it, when it is a page of Platica. */
  openUrl: string | null;
}

/** Business details missing from the draft's instructions: replace each placeholder with `agents.draft.update`. */
export interface TemplateVariableSlot extends TemplateSetupSlotBase {
  kind: "variable";
  /** What to replace in the draft's instructions; `placeholder` is the text to replace, such as `{{horario}}`. */
  variables: Array<{ key: string; label: string; placeholder: string }>;
}

/**
 * A tool to connect: an MCP server (`tools.mcp.create`) or an app connected in Platica; then its tools go on for the
 * agent with `agents.tools.connect`.
 */
export interface TemplateToolSlot extends TemplateSetupSlotBase {
  kind: "tool";
  provider: { type: "mcp" | "app"; id: string };
}

/** A channel for the agent: connect one of these kinds with `channels.connect`, or assign one with `channels.update`. */
export interface TemplateChannelSlot extends TemplateSetupSlotBase {
  kind: "channel";
  channels: Array<{ id: string; name: string }>;
}

/** Files to add to the agent (`agents.files.connect`). */
export interface TemplateKnowledgeSlot extends TemplateSetupSlotBase {
  kind: "knowledge";
  /** What to add. */
  hint: string;
}

/** One pending item of an agent installed from a template. `kind` says which fields it has. */
export type TemplateSetupSlot = TemplateVariableSlot | TemplateToolSlot | TemplateChannelSlot | TemplateKnowledgeSlot;

/** The list of pending items of an agent installed from a template, checked against the agent as it is now. */
export interface TemplateSetup {
  /** The template and version the agent was installed from. */
  template: { slug: string; name: string; version: number };
  /** `completed` and `dismissed` close the list; the agent keeps what it has either way. */
  status: "in_progress" | "completed" | "dismissed";
  /** Every required item is done: `complete` is allowed. */
  ready: boolean;
  /** Items done or skipped. */
  done: number;
  total: number;
  slots: TemplateSetupSlot[];
}

/** `agentTemplates.install`: the new agent, a draft, with its pending items. */
export interface InstalledAgentTemplate {
  /**
   * The new agent. It serves no one until it is published (`agents.publish`); `url` is the agent in Platica, where
   * the pending items can be finished too.
   */
  agent: { id: string; name: string; url: string };
  setup: TemplateSetup | null;
  /** What follows, in English: how to resolve each pending item, naming the REST routes. */
  nextStep: string;
}

/** `agents.templateSetup.get` and `update`. */
export interface AgentTemplateSetup {
  agentId: string;
  /** `null` when the agent does not come from a template. */
  setup: TemplateSetup | null;
  /** What follows, in English: what is still missing and how to resolve it, naming the REST routes. */
  nextStep: string;
}

/**
 * What `agents.templateSetup.update` does: `skip` an optional item or `unskip` it (both with `slotId`), `complete` the
 * list once every required item is done, or `dismiss` it. None of them changes or publishes the agent.
 */
export type UpdateTemplateSetupParams = { action: "skip" | "unskip"; slotId: string } | { action: "complete" | "dismiss"; slotId?: never };
