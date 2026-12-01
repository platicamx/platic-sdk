import { Transport, type ClientOptions } from "./core/http.js";
import { AgentTemplates } from "./resources/agent-templates.js";
import { Agents } from "./resources/agents.js";
import { AiProviders } from "./resources/ai-providers.js";
import { Campaigns } from "./resources/campaigns.js";
import { Channels } from "./resources/channels.js";
import { Chats } from "./resources/chat.js";
import { Clients } from "./resources/clients.js";
import { Conversations } from "./resources/conversations.js";
import { Cases } from "./resources/cases.js";
import { Escalations } from "./resources/escalations.js";
import { Evals } from "./resources/evals.js";
import { Files } from "./resources/files.js";
import { Messages } from "./resources/messages.js";
import { Posts } from "./resources/posts.js";
import { Search } from "./resources/search.js";
import { Secrets } from "./resources/secrets.js";
import { CustomFields, Tags } from "./resources/tags.js";
import { WhatsApp } from "./resources/whatsapp.js";
import { Tools } from "./resources/tools.js";
import { Usage } from "./resources/usage.js";
import { WebChats } from "./resources/webchats.js";
import { Webhooks } from "./resources/webhooks.js";
import { Docs, Workspaces } from "./resources/workspaces.js";

/**
 * Client of the Platica API (`/v1`): agents, their versions, files, tools and evaluations, agent templates, plus the workspace's
 * library, tools, secrets, own AI provider keys, webhooks, channels and web chats, and chats with the agents; contacts, conversations,
 * escalations and cases, messages, campaigns, templates, tags, custom fields, posts, search, usage,
 * workspaces and the product docs.
 *
 * ```ts
 * const platic = new Platic({ apiKey: process.env.PLATIC_API_KEY! });
 * const agent = await platic.agents.create({ name: "Sales", instructions: "You are Acme's sales assistant." });
 * await platic.agents.draft.update(agent.id, { instructions: "Answer in fewer than 80 words." });
 * await platic.agents.publish(agent.id);
 * ```
 */
export class Platic {
  readonly agents: Agents;
  /** Ready-made agents: install one and finish its pending items, under `agents.templateSetup`. */
  readonly agentTemplates: AgentTemplates;
  /** The workspace's library; which files each agent uses is under `agents.files`. */
  readonly files: Files;
  /** Workspace scenarios and suites; runs of an agent are under `agents.evals`. */
  readonly evals: Evals;
  /** The workspace's tools, custom APIs, MCP servers and databases; which tools each agent uses is under `agents.tools`. */
  readonly tools: Tools;
  /** Credentials bound by id to tools and webhooks. */
  readonly secrets: Secrets;
  /** The workspace's own keys for OpenAI, Google, Anthropic and xAI: agents run those models with its account. */
  readonly aiProviders: AiProviders;
  readonly webhooks: Webhooks;
  /** Your application talking to an agent as one of your clients. */
  readonly chat: Chats;
  /** WhatsApp numbers, pages, accounts and mailboxes: connect, assign the agent that answers, disconnect. */
  readonly channels: Channels;
  /** The chat widget for your site or a page hosted by Platica: create it, get the code to paste, publish changes. */
  readonly webchats: WebChats;
  /** The workspace's contacts: profile, block, conversations. */
  readonly clients: Clients;
  /** Conversations on every channel: read, search and count (V2), and the visible history in `messages`. */
  readonly conversations: Conversations;
  /** The workspace's escalations ("escalaciones"); which ones each agent uses is under `agents.escalations`. */
  readonly escalations: Escalations;
  /** Cases: open, take, change, note and close them, and read their log. */
  readonly cases: Cases;
  /** Messages and WhatsApp templates the team sends to a contact, now or later. */
  readonly messages: Messages;
  /** WhatsApp campaigns: a template sent to an audience. */
  readonly campaigns: Campaigns;
  /** WhatsApp only: message templates. */
  readonly whatsapp: WhatsApp;
  /** Tags of contacts and conversations. */
  readonly tags: Tags;
  /** Fields the workspace adds to its contacts. */
  readonly customFields: CustomFields;
  /** Facebook and Instagram posts and their comment threads. */
  readonly posts: Posts;
  /** Search across conversations. */
  readonly search: Search;
  /** Messages, conversations and credits used. */
  readonly usage: Usage;
  /** The workspaces the credential can act on. */
  readonly workspaces: Workspaces;
  /** Platica's product documentation. */
  readonly docs: Docs;

  constructor(options: ClientOptions) {
    const transport = new Transport(options);
    this.agents = new Agents(transport);
    this.agentTemplates = new AgentTemplates(transport);
    this.files = new Files(transport);
    this.evals = new Evals(transport);
    this.tools = new Tools(transport);
    this.secrets = new Secrets(transport);
    this.aiProviders = new AiProviders(transport);
    this.webhooks = new Webhooks(transport);
    this.chat = new Chats(transport);
    this.channels = new Channels(transport);
    this.webchats = new WebChats(transport);
    this.clients = new Clients(transport);
    this.conversations = new Conversations(transport);
    this.escalations = new Escalations(transport);
    this.cases = new Cases(transport);
    this.messages = new Messages(transport);
    this.campaigns = new Campaigns(transport);
    this.whatsapp = new WhatsApp(transport);
    this.tags = new Tags(transport);
    this.customFields = new CustomFields(transport);
    this.posts = new Posts(transport);
    this.search = new Search(transport);
    this.usage = new Usage(transport);
    this.workspaces = new Workspaces(transport);
    this.docs = new Docs(transport);
  }
}
