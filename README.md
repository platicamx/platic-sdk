# Platic TypeScript SDK

[![ci](https://github.com/platicamx/platic-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/platicamx/platic-sdk/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![node: >=20.3](https://img.shields.io/badge/node-%3E%3D20.3-brightgreen.svg)](#requirements)
[![types: included](https://img.shields.io/badge/types-included-blue.svg)](#typescript)

The official TypeScript client for the [Platic](https://platic.ai) API. Build AI agents that answer on WhatsApp,
Instagram, Messenger and your website, give them knowledge and tools, test them with evals, hand conversations to a
person with escalations, and work with the contacts, conversations, messages, campaigns and webhooks around them.

- The public `/v1` API, typed from its OpenAPI documents and route handlers. No runtime dependencies.
- Safe retries: network failures and transient errors are retried without applying a change twice.
- Errors you can branch on: one class per HTTP status and a stable `code` on each.
- ESM and CommonJS, with type declarations.

The API reference and guides live at **[docs.platic.ai](https://docs.platic.ai)**.

## Contents

- [Install](#install)
- [Requirements](#requirements)
- [Quickstart](#quickstart)
- [Configuration](#configuration)
- [Workspaces](#workspaces)
- [Resources](#resources)
- Guides: [Agents and versions](#agents-and-versions) · [Models and reasoning effort](#models-and-reasoning-effort) ·
  [Agent templates](#agent-templates) · [Chat](#chat) ·
  [Knowledge files](#knowledge-files) · [Tools and secrets](#tools-and-secrets) · [Databases](#databases) ·
  [AI providers](#ai-providers) · [Channels](#channels) · [Web chats](#web-chats) ·
  [Contacts and messages](#contacts-and-messages) · [Conversations](#conversations) · [Conversation actions](#conversation-actions) · [Email](#email) · [Escalations and cases](#escalations-and-cases) · [Campaigns](#campaigns) ·
  [Evals](#evals) · [Usage](#usage) · [Webhooks](#webhooks)
- [Pagination](#pagination)
- [Errors](#errors)
- [Retries](#retries)
- [Timeouts](#timeouts)
- [Cancellation](#cancellation)
- [TypeScript](#typescript)
- [CommonJS](#commonjs)
- [Security](#security)
- [Versioning](#versioning)
- [Contributing](#contributing)
- [License](#license)

## Install

```bash
npm install platic-sdk
```

## Requirements

- Node.js 20.3 or newer.
- A server. The SDK sends your API key on every request, so it refuses to start in a browser (see [Security](#security)).
- An API key (`pl_key_…`) or an OAuth access token (`pl_at_…`) of your Platic workspace.

## Quickstart

```ts
import { Platic } from "platic-sdk";

const platic = new Platic({ apiKey: process.env.PLATIC_API_KEY! });

// An agent is born published: it answers right away.
const agent = await platic.agents.create({
  name: "Support",
  instructions: "You answer questions about Acme's plans, briefly.",
});

// Your application talks to it as one of your clients.
const turn = await platic.chat.send({ agentId: agent.id, message: "Which plan fits a team of 25?" });
for (const reply of turn.messages) console.log(reply.content);

// Send the conversationId back to continue the same chat.
const next = await platic.chat.send({ conversationId: turn.conversationId, message: "And the price?" });
```

More complete scripts are in [`examples/`](./examples/README.md).

## Configuration

```ts
import { Platic } from "platic-sdk";

const platic = new Platic({
  apiKey: process.env.PLATIC_API_KEY!,
  timeoutMs: 20_000,
  maxRetries: 3,
});
```

| Option                    | Default                 | Description                                                                                                        |
| ------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `apiKey`                  | required                | An API key (`pl_key_…`) or an OAuth access token (`pl_at_…`).                                                      |
| `baseUrl`                 | `https://api.platic.ai` | Root of the API, without `/v1`. Must be `https://`; plain `http://` only for `localhost`, `127.0.0.1` and `[::1]`. |
| `workspace`               | none                    | The workspace every call acts on, for a credential that covers several (see [Workspaces](#workspaces)).            |
| `timeoutMs`               | `30000`                 | Time limit of each attempt. Some calls wait longer by default (see [Timeouts](#timeouts)).                         |
| `maxRetries`              | `2`                     | Retries after the first attempt (see [Retries](#retries)).                                                         |
| `retryDelayMs`            | `500`                   | First wait between attempts; it doubles each time, with jitter.                                                    |
| `maxRetryDelayMs`         | `8000`                  | Longest wait between attempts. A `Retry-After` longer than this is not waited for: the error is thrown.            |
| `fetch`                   | global `fetch`          | Your own `fetch`, for a proxy or for tests.                                                                        |
| `dangerouslyAllowBrowser` | `false`                 | Lets the client start in a browser, where anyone who opens the page can read the key.                              |

Every method also takes `{ signal, timeoutMs, maxRetries }` as its last argument, for that call only.

## Workspaces

A credential usually acts on one workspace. One that covers several (an OAuth token, for example) needs `workspace`
when you create the client, and every call is then sent with `?workspace=<id>`. `workspaces.list` says which
workspaces the credential covers and whether it needs the option (`requires_workspace_argument`).

```ts
import { Platic } from "platic-sdk";

const { workspaces, requires_workspace_argument } = await platic.workspaces.list();
const acme = new Platic({ apiKey: process.env.PLATIC_OAUTH_TOKEN!, workspace: workspaces[0]!.id });
```

The list of contacts covers every workspace the credential covers and puts `workspaceId` on each item; with the
`workspace` option it answers for that workspace alone. Conversations (V2) act on one workspace per call, like every
other call. A workspace the API could not read throws
`UNEXPECTED_RESPONSE` instead of returning a list without it. Every other call, `clients.get` and `clients.delete` included, acts on one workspace: with a credential
that covers several, give the client the `workspace` option, or the API answers `InvalidRequestError` with the ids it
can use in `error.details.available`.

## Resources

Each property of the client is one area of the API. Each method returns the `data` of the API's answer, typed.

| Property                                     | What it is                                                                          | Methods                                                                                                                                                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agents`                                     | Agents, with a draft, numbered versions and a publication                           | `list` `iterate` `get` `create` `update` `delete` `copy` `publish` `rollback`                                                                                                                                     |
| `agents.draft`                               | The version you edit                                                                | `get` `update` `replace` `validate` `restore`                                                                                                                                                                     |
| `agents.versions`                            | Every saved version                                                                 | `list` `iterate` `get` `compare`                                                                                                                                                                                  |
| `agents.publication` · `agents.publications` | What customers talk to, and its history                                             | `get` · `list` `iterate`                                                                                                                                                                                          |
| `agents.subagents`                           | Agents an agent hands work to                                                       | `create` `link` `unlink`                                                                                                                                                                                          |
| `agents.files`                               | Which library files an agent uses, and when                                         | `list` `iterate` `connect` `setState` `schedule` `disconnect` `job` `waitForJob`                                                                                                                                  |
| `agents.tools`                               | Which tools an agent can call                                                       | `list` `available` `connect` `setState` `disconnect`                                                                                                                                                              |
| `agents.escalations`                         | Which escalations an agent may escalate with                                        | `list` `connect` `disconnect`                                                                                                                                                                                     |
| `agents.templateSetup`                       | The pending items of an agent installed from a template                             | `get` `update`                                                                                                                                                                                                    |
| `agents.evals`                               | Eval runs of an agent's versions                                                    | `compare` · `runs`: `list` `iterate` `estimate` `start` `get` `wait` `trial` `cancel` · `onPublish`: `get` `set`                                                                                                  |
| `agentTemplates`                             | Ready-made agents to install                                                        | `list` `install`                                                                                                                                                                                                  |
| `files`                                      | The workspace's library: documents, web pages and text                              | `list` `iterate` `get` `createText` `createUrl` `createFile` `update` `replace` `reprocess` `suggestMetadata` `delete` `job` `waitForJob`                                                                         |
| `tools`                                      | The workspace's tool catalog                                                        | `list` `get`                                                                                                                                                                                                      |
| `tools.apis`                                 | Custom APIs an agent can call                                                       | `list` `get` `create` `update` `clone` `bindSecret` `test` `enable` `pause` `delete`                                                                                                                              |
| `tools.mcp`                                  | MCP servers                                                                         | `list` `get` `create` `update` `bindSecret` `test` `startOAuth` `syncTools` `delete`                                                                                                                              |
| `tools.databases`                            | Read-only PostgreSQL and MySQL databases an agent can query                         | `list` `get` `create` `update` `delete` `enable` `pause` `test` `schema` `query` `iterateQuery`                                                                                                                   |
| `tools.functions`                            | Custom functions: TypeScript run in isolation, given to agents as `fn_<name>`       | `list` `get` `create` `update` `delete` `verify` `test` `publish` `rollback` `enable` `pause` `versions` `run` `runs` `iterateRuns` `usage` `runtime` `bindSecret` `unbindSecret`                                 |
| `secrets`                                    | Credentials bound by id to tools and webhooks; their values are never returned      | `list` `iterate` `get` `create` `update` `rotate` `revoke` `delete`                                                                                                                                               |
| `aiProviders`                                | The workspace's own keys for OpenAI, Google, Anthropic and xAI                      | `list` `connect` `verify` `update` `disconnect`                                                                                                                                                                   |
| `webhooks`                                   | Where Platic sends events                                                           | `events` `list` `get` `create` `update` `bindSecret` `test` `delete`                                                                                                                                              |
| `evals`                                      | Scenarios and suites shared by the workspace                                        | `profiles`: `list` · `scenarios`: `list` `create` `addVersion` `archive` · `suites`: `list` `create` `update`                                                                                                     |
| `chat`                                       | Your application talking to an agent                                                | `send` `list` `iterate` `get`                                                                                                                                                                                     |
| `channels`                                   | WhatsApp numbers, Facebook pages, Instagram accounts and mailboxes                  | `list` `get` `update` `connect` `disconnect` `delete` · `connections`: `list` `iterate` `get` `renewLink` `select` `cancel` `wait`                                                                                |
| `webchats`                                   | The chat widget for your site, or a page hosted by Platic                           | `list` `get` `create` `update` `publish` `delete`                                                                                                                                                                 |
| `clients`                                    | Contacts                                                                            | `list` `iterate` `get` `create` `update` `block` `unblock` `resetStrikes` `delete` `conversations` `iterateConversations` `search` `tag` · `notes`: `list` `add`                                                  |
| `conversations`                              | Conversations on every channel: read, search, count and act on them                 | `list` `iterate` `get` `search` `iterateSearch` `counts` `update` `pause` `resume` `wait` `finish` `archive` `reopen` `setAgent` `setSpam` `bulk` · `tags`: `set` `update` · `assignees`: `set` `update`          |
| `conversations.messages`                     | The visible history of a conversation                                               | `list` `iterate` `get`                                                                                                                                                                                            |
| `escalations`                                | When an agent hands a conversation to a person, what it collects, to whom           | `list` `get` `create` `update` `archive`                                                                                                                                                                          |
| `cases`                                      | Each time a conversation was handed to a person, with its log                       | `list` `iterate` `get` `create` `update` `accept` `close` `addNote` `listEvents`                                                                                                                                  |
| `messages`                                   | Messages, WhatsApp templates and emails sent to a contact, now or later             | `send` `sendTemplate` `sendEmail` · `scheduled`: `list` `iterate` `get` `reschedule` `cancel`                                                                                                                     |
| `campaigns`                                  | A WhatsApp template sent to an audience                                             | `list` `iterate` `get` `create` `update` `delete` `previewSend` `send` `report` `funnel` · `audience`: `get` `iterate` `add` `removeMany` `remove` `clear` · `goals`: `list` `create` `update` · `runs`: `export` |
| `whatsapp.templates`                         | WhatsApp message templates                                                          | `list` `get` `analytics` `create` `update` `delete`                                                                                                                                                               |
| `tags` · `customFields`                      | Tags of contacts and conversations · fields the workspace adds to its contacts      | `list` `create` `update` `delete`                                                                                                                                                                                 |
| `posts`                                      | Facebook and Instagram posts and their comment threads                              | `list` `iterate` `get` `update` · `threads`: `list` `iterate` `get` `update` `reply` `privateReply` `sendToAgent` · `comments`: `publish` `moderate`                                                              |
| `search`                                     | Search across conversations, by words or by meaning                                 | `conversations` `iterate`                                                                                                                                                                                         |
| `usage`                                      | Messages, conversations and credits used, by origin, channel, agent, person and key | `summary` `period` `messages` `conversations` `actors` `query` `queryCsv` `credentials`                                                                                                                           |
| `workspaces` · `docs`                        | The workspaces the credential can act on · Platic's product documentation           | `list` · `search` `get`                                                                                                                                                                                           |

Every method has TSDoc in your editor, and [docs.platic.ai](https://docs.platic.ai) documents each route.

### Agents and versions

```ts
await platic.agents.draft.update(agent.id, { instructions: "Answer in Spanish, briefly." });
await platic.agents.publish(agent.id);
await platic.agents.rollback(agent.id, { versionId: "v1" });
```

An agent is born published (`v1`). Each change to the draft saves a new version and does not touch what your customers
talk to; `publish` publishes the draft, or `publish(agent.id, { versionId: "v3" })` a version you choose, and
`rollback` goes back to a version that was published before. Every change is by id: nothing has to be read first.
`agents.versions.compare` shows what changed between two versions.

The config is flat, 15 sections: `description`, `instructions` (text), `model` (`"auto"` lets Platic pick it),
`modelPriority` (`balanced`, `speed`, `cost` or `intelligence`), `fallbackModels`, `memory`, `fileAttachments`,
`scheduledTasks`, `multilingual`, `workingMessage`, `subagents`, `assistance` (`enabled` and `escalations`), `schedule`
(`serviceHours` and `outOfServiceBehavior`), `guardrails` and `followUp`. `draft.update` changes the sections you send:
an object merges with what the draft has, a text, a list or a value replaces it. `draft.replace` takes the whole
`config` (and an optional `note`). Each version says who made it in `createdBy` (`{ kind: "user", email }`,
`{ kind: "api_key", keyId }` or `{ kind: "agent", agentId }`) and from where in `source` (`app`, `api`, `mcp` or
`assistant`).

### Models and reasoning effort

```ts
import { InvalidConfigError } from "platic-sdk";

await platic.agents.draft.update(agent.id, { model: "gpt-6.1-terra-high" });

const providers = await platic.aiProviders.list();
if (providers.some((provider) => provider.status === "connected")) {
  await platic.agents.draft.update(agent.id, { fallbackModels: ["openai/gpt-6.1-terra-high"] });
}

try {
  await platic.agents.draft.update(agent.id, { model: "gpt-6.1-sol-none" });
} catch (error) {
  if (error instanceof InvalidConfigError && error.code === "UNSUPPORTED_REASONING_EFFORT") {
    console.log(`${error.details.model} accepts ${error.supportedEfforts.join(", ")}`);
  } else {
    throw error;
  }
}
```

`model: "auto"` (the default) lets Platic pick the model following `modelPriority`, and follows platform upgrades.
How much the model reasons is a suffix of its name, in `model` and in each fallback of `fallbackModels`
(`provider/model`): `gpt-6.1-terra-high` is `gpt-6.1-terra` with effort `high`. The efforts,
from least to most, are `none`, `minimal`, `low`, `medium`, `high`, `xhigh` and `max` (`REASONING_EFFORTS`,
`ReasoningEffort`). Each model accepts some of them; without a suffix it uses its default, the recommended choice. A
level the model does not accept is `InvalidConfigError` `UNSUPPORTED_REASONING_EFFORT`, with `details.model`,
`details.effort` and the levels it does accept in `supportedEfforts`. The SDK sends and returns the names as they are.

Fallbacks need a key of the workspace's own: adding one the agent did not have (the same model with another suffix
counts as new) is `InvalidConfigError` `MODEL_FALLBACKS_REQUIRE_OWN_KEY` unless a provider of `aiProviders.list()` has
`status: "connected"`, because with Platic's models the agent already switches models when one fails. Keeping,
removing or reordering the fallbacks the agent has, or emptying the list, always works. Both errors come from creating
an agent or a subagent and from changing, replacing or restoring the draft; `draft.validate` answers them as `issues`.
Copying, publishing and rolling back never raise them.

### Agent templates

```ts
const [template] = await platic.agentTemplates.list();
const { agent: draft, setup, nextStep } = await platic.agentTemplates.install(template!.slug);
console.log(nextStep);
const pending = setup?.slots.filter((slot) => slot.state === "pending" && !slot.required) ?? [];
for (const slot of pending) await platic.agents.templateSetup.update(draft.id, { action: "skip", slotId: slot.id });
const now = await platic.agents.templateSetup.get(draft.id);
if (now.setup?.ready) await platic.agents.templateSetup.update(draft.id, { action: "complete" });
```

A template is a ready-made agent. `install` creates a new agent, as a draft, with a list of pending items: business
details missing from its instructions (`variable`, with the `placeholder` to replace in the draft), a tool to connect
(`tool`), a channel (`channel`) and suggested knowledge (`knowledge`). Each call creates another agent, so it is sent
once and never retried. Resolve each item with the methods of agents, tools, channels and files: Platic marks it
`done` when it sees it in the agent, on every read. Optional items can be skipped; `complete` closes the list once every
required item is done, and `dismiss` closes it as it is. Every answer carries `nextStep`, in English. The agent serves no
one until you publish it.

### Chat

```ts
const turn = await platic.chat.send({
  agentId: agent.id,
  client: { id: "user-8812", name: "Ana López" },
  message: "Where is my order?",
});
const chat = await platic.chat.get(turn.id);
```

`chat.messages` is the public history, each message shaped as in V2 conversations (with `attachments` and `sender`)
plus `creationDate`. `turn.messages` has the agent's replies; send `turn.conversationId` with the next message to continue the chat. Pass
`client` to talk as one of your contacts: with `client.id` (your own stable id of the person), that id is the contact
and nothing else is matched; without it, Platic continues as the existing contact with that `phoneNumber` or
`email`, so send those without an `id` only when your application has verified them. `additionalInstructions` adds
instructions for one turn only. With `delay` or `scheduleAt` the turn runs later and the answer is
`status: "scheduled"`, without replies.

### Knowledge files

```ts
const page = await platic.files.createUrl({ url: "https://example.com/pricing", refresh: { intervalHours: 24 } });
const job = await platic.files.waitForJob(page.fileId, page.uploadId);
if (job.status === "ready") await platic.agents.files.connect(agent.id, page.fileId);
```

The library takes text (`createText`), web pages (`createUrl`, read again every `refresh.intervalHours`) and files up to
50 MiB (`createFile`, from a `Uint8Array`, an `ArrayBuffer` or a `Blob`; above 1 MiB the SDK uploads the bytes to the
session the API opens). The API accepts a file at once and processes it in a job: `waitForJob` reads the job until it
is `ready` or `failed` and returns it (a failed job is returned, not thrown). `files.delete` confirms the agents that
still use the file for you.

### Tools and secrets

```ts
const secret = await platic.secrets.create({ name: "Orders API", kind: "bearer", value: process.env.ORDERS_API_TOKEN! });
const api = await platic.tools.apis.create({
  name: "order_status",
  description: "Looks up an order by its number.",
  request: { method: "GET", url: "https://api.example.com/orders", params: [{ key: "number", value: "{{order}}" }], auth: { type: "bearer" } },
  variables: [{ name: "order", type: "string", description: "The order number", required: true, mode: "ai" }],
  secrets: { "auth.token": secret.id },
});
const test = await platic.tools.apis.test(api.id, { input: { order: "1001" } });
if (test.success) {
  const { toolId } = await platic.tools.apis.enable(api.id);
  await platic.agents.tools.connect(agent.id, toolId);
}
```

A credential lives in a secret, and a tool names the slot it fills (`auth.token`, `header:<name>`, `variable:<name>`):
the value never appears in the tool or in anything the API returns. `test` with `dryRun: true` builds the request
without sending it; a real test that passes marks the definition verified, which `enable` needs. MCP servers work the
same way through `tools.mcp`, with `startOAuth` for servers that sign in with OAuth.

### Databases

```ts
const db = await platic.tools.databases.create({
  name: "store",
  description: "Orders and customers of the online store.",
  connectionString: process.env.STORE_DATABASE_URL!,
  hiddenColumns: ["customers.phone"],
});
const test = await platic.tools.databases.test(db.id);
if (test.connected) {
  const query = db.tools.find((tool) => tool.tool === "query")!;
  await platic.agents.tools.connect(agent.id, query.id);
  for await (const row of platic.tools.databases.iterateQuery(db.id, { sql: "SELECT id, total FROM orders ORDER BY id" })) console.log(row);
} else console.log(test.error.code, test.error.message);
```

A connection gives agents four read-only tools on the workspace's own PostgreSQL or MySQL database: list its tables,
describe one, run a SELECT and read the next page. Use a read-only user; on Supabase, the "Session pooler" host and
port, because the direct host only answers over IPv6. The password (`password`, or inside `connectionString`) is stored
as a workspace secret and never returned, and the SDK keeps it out of errors. A database that does not answer is not
an error: `test` answers `connected: false` with `error`. `schema` shows the tables and columns, hidden ones marked
`hidden`; `query` and `iterateQuery` take one SELECT, up to 200 rows a page, and a table with hidden columns needs its
columns named instead of `*`. Up to 20 connections per workspace.

### Custom functions

```ts
import { readFile } from "node:fs/promises";

// consulta_rfc.ts: export default defineFunction({ input: z.object({ rfc: z.string() }), async run(input, { http, secrets }) { … } })
const source = await readFile("consulta_rfc.ts", "utf8");
const fn = await platic.tools.functions.create({
  name: "consulta_rfc",
  description: "Looks up a customer's legal name by their RFC.",
  source,
  allowedDomains: ["api.example.com"],
  secretSlots: [{ slot: "API_KEY", origin: "https://api.example.com" }],
});
const check = await platic.tools.functions.verify(fn.id);
if (!check.ok) for (const issue of check.issues) console.log(issue.stage, issue.line, issue.message);
await platic.tools.functions.bindSecret(fn.id, { slot: "API_KEY", secretId: "sec_123" });
const { toolId } = await platic.tools.functions.publish(fn.id, { notes: "First version" });
if (toolId) await platic.agents.tools.connect(agent.id, toolId);
```

A custom function is TypeScript that Platic verifies, deploys to an isolated runtime and gives to agents as the tool
`fn_<name>`: for SOAP or XML, chained calls, unusual signatures or fixed calculations, where a custom API is not
enough. It reaches the internet only through `http.fetch`, over HTTPS, to its `allowedDomains`. `secrets.API_KEY` is a
placeholder that Platic fills only on calls to the slot's origin, so the code never sees the value. `verify` checks the
code without running it, `test` deploys the draft apart and runs it once, `publish` makes a new version live, and
`rollback` makes an earlier one live again. A run that fails inside the code is an answer (`ok: false`, `error.code`),
not an exception. Secret values never travel through the API: `test` and `run` use the secrets bound to the function
(`tools.functions.bindSecret`; `unbindSecret` takes one off its slot), resolved on Platic's side; code that reads an unbound secret answers `SECRET_MISSING`,
and a bound secret that has to be authorized again in Platic fails with `SECRET_AUTHORIZATION_REQUIRED`. `test` and
`run` wait up to 80 s; a `ServiceUnavailableError` with `OPERATION_UNCONFIRMED` means the run may have happened and
counted: read `runs` before trying again. `runtime` gives the template, the allowed packages (name and description)
and the types. Limits: 60 s and 256 MB per run, 20 HTTP calls, 20 functions and 5 000 calls a day per workspace
(`usage`).

### AI providers

```ts
const openai = await platic.aiProviders.connect("openai", { value: process.env.OPENAI_API_KEY!, fallback: "platform" });
if (openai.status !== "connected")
  console.log(
    openai.lastError,
    openai.models.filter((model) => model.status === "unavailable"),
  );
```

With its own key for OpenAI, Google, Anthropic or xAI, a workspace's agents run that provider's models with its account
instead of Platic's, and the models that only run with an own key (`ownKeyOnly`) become available. The key is stored
as a workspace secret and never returned. `connect` and `verify` test it with one short generation per model before
answering, so they wait up to 210 seconds and are sent once; a key that does not work is not an error: it answers
`status: "invalid"` with `lastError`. `fallback` says what agents do while the key does not work: answer with Platic's
account (`platform`) or not at all (`none`). `disconnect` stops using the key; its secret stays in `secrets`. With a
key `connected`, agents may add fallback models of their own (see
[Models and reasoning effort](#models-and-reasoning-effort)).

### Channels

```ts
const connection = await platic.channels.connect({ type: "messenger", agentId: agent.id });
console.log(`Send ${connection.shareUrl} to whoever manages the page`);
const done = await platic.channels.connections.wait(connection.id);
```

A channel is connected through a connection that a person completes. A Facebook page or an Instagram account (its
messages or its comments, `CONNECTABLE_CHANNEL_TYPES`) is `completion: "authorize"`: send `shareUrl` to whoever
manages it, who authorizes Meta there without a Platic account, or open `authorizeIn`, the same step on a page of
Platic for a member with write access to Integrations. WhatsApp, `email`, Gmail and Outlook (`WIZARD_CHANNEL_TYPES`)
are `completion: "wizard"`: `authorizeIn` opens the channel's wizard in Platic, and there is no `shareUrl`. A
connection lasts `expiresInMinutes` (15 to 10 080, 24 hours by default); `connections.renewLink` gives a pending one a
new `shareUrl` (the previous one stops working), and `connections.list({ status: "open" })` finds the pending ones and
their links. `wait` reads the connection until it ends: `connected` with the new `channels`, `failed` with
`error.code`, `cancelled` or `expired`. It also returns at `awaiting_selection`, when the person authorized several
pages: pass the `platformId` of each one you want from `availableAssets` to `connections.select`, then wait again.
Every channel carries `health` (`ok`, `needs_reconnection`, `action_required`, `paused`, `disconnected`); to reconnect
one, start another connection of the same `type`. A web chat or web page answers `ConflictError` `USE_WEBCHATS`
(create it with `webchats`), and `telegram`, `sms` and `voice` answer `CHANNEL_TYPE_NOT_AVAILABLE` with the channels
screen in `error.channelsUrl`.

### Web chats

```ts
const webchat = await platic.webchats.create({ name: "Support", agentId: agent.id, allowedDomains: ["example.com"] });
console.log(webchat.embed.script);
```

The chat widget for your site, a page hosted by Platic, or both (`mode`: `embed`, `page`, `both`, the default). It is
born published. Paste `embed.script` in the site's HTML, before `</body>`; `embed.inline` puts the chat inside a
container of the page instead, and `embed.pageUrl` is the page hosted by Platic. `name`, `agentId`, `mode` and
`allowedDomains` change at once with `update`; a change of `config` (colors, texts, the launcher, where it shows) is
saved in the draft, `hasUnpublishedChanges: true`, until `publish`.

### Contacts and messages

```ts
await platic.clients.create({ phoneNumber: "5215512345678", name: "Ana López" });
const template = await platic.whatsapp.templates.get("order_update");
await platic.messages.sendTemplate({ channelId: "wb-123", conversationId: "5215512345678", template: { ...template.api_example, params: ["1001"] } });
```

The phone number is the contact's key (the email, for a contact without one): `create` with one that exists updates
that contact. `get` and `update` take the contact's id, phone number or email (`get` reads it in one workspace, so a
credential that covers several needs the `workspace` option), and `list({ email })` finds it. A contact that is not
there is `NotFoundError` `CLIENT_NOT_FOUND`; an email that two contacts share is `ConflictError`
`MULTIPLE_CONTACTS_MATCH`, with their ids in `error.clientIds`. A template may open a
conversation; a free message (`messages.send`) goes only within 24 hours of the contact's last one, and otherwise
answers `InvalidConfigError` `SERVICE_WINDOW_CLOSED`. `delay` or `scheduleTime` sends it later; `messages.scheduled` lists, moves and cancels
what is waiting. `template.api_example` is a ready `template` filled with the template's examples: replace the values
and send it.

To reactivate a WhatsApp conversation that already exists (its 24-hour window is closed), send the template with
`conversation`, the conversation's id: the channel, the phone and the contact come from it, and it keeps its agent.

```ts
const sent = await platic.messages.sendTemplate({
  conversation: "conversation-id",
  template: { name: "order_update", language: "en_US", params: ["1001"] },
});
sent.conversationId; // where it went: a finished conversation sends it in the contact's active one, or a new one
sent.newConversation; // true when it opened a new conversation
```

It goes out now (no `delay`, `scheduleTime`, `responderAgentId`, `client` or `campaignId`). Only WhatsApp
conversations take templates (`InvalidConfigError` `TEMPLATE_CHANNEL_UNSUPPORTED`), and one marked as spam is
`ConflictError` `CONVERSATION_SPAM`. When the contact's active conversation on that channel belongs to someone else it
is `PermissionDeniedError` `CONVERSATION_NOT_WRITABLE`.
`whatsapp.templates.list({ channelId })` lists only the templates that conversation's number can send.

Meta keeps one template per name and language. `whatsapp.templates.get`, `whatsapp.templates.analytics`, `messages.sendTemplate` and
campaigns take `language` to pick the version; without it they take the only one, or an `APPROVED` one before any
other, then the lowest language code. `whatsapp.templates.get` answers the version's `wabaId` and every `languages` the name
has. `whatsapp.templates.list` reads every page of 100 (`timeoutMs` and `maxRetries` apply to each page, `signal` to
the whole list), filters by `status` and `category` (one or several) and by `name` (contains), and returns
`{ templates, warnings }`: a WhatsApp account that could not be read, or a workspace without one, is in `warnings`
(`code`, `message`, `wabaId`) instead of hiding the others; when no account could be read it throws, with each one in
`error.details.wabaErrors`. `whatsapp.templates.analytics` reads sends, deliveries, reads, clicks and cost of a version, in total and per day.
`whatsapp.templates.create` sends a new template to Meta's review, and the webhook event `template.status.updated` says when
Meta decides. Sending a version Meta would not deliver is `InvalidRequestError` `TEMPLATE_NOT_APPROVED`; editing one
that is not `APPROVED`, `REJECTED` or `PAUSED` is `ConflictError` `TEMPLATE_NOT_EDITABLE`. Reading, creating and
editing templates need the Conversations or the Campaigns permission; deleting them needs Campaigns.

### Conversations

```ts
// One page, with the fields you need and the related records resolved once.
const page = await platic.conversations.list({
  status: ["active"],
  operation: ["supervised"],
  fields: ["contactName", "agentId", "lastActivityAt"],
  include: ["agents"],
});
for (const conversation of page.data) console.log(conversation.id, conversation.contactName);

// One conversation, then its visible history.
const { data: conversation } = await platic.conversations.get("conv_123", { fields: ["status", "operation", "cases"] });
for await (const message of platic.conversations.messages.iterate(conversation.id, { sortDirection: "asc" })) {
  console.log(message.sender?.type, message.content);
}

// Search by words and by meaning, with filters.
const results = await platic.conversations.search({
  query: "refund",
  semanticQueries: ["the customer wants their money back"],
  filters: { statuses: ["active", "finished"], from: "2026-11-01", to: "2026-11-30" },
  fields: ["contactName", "lastActivityAt", "snippet", "score", "sources"],
});
for (const hit of results.data) console.log(hit.id, hit.score, hit.snippet);
console.log(results.meta.search.engines);

// Exact counts, broken down.
const { data: counts } = await platic.conversations.counts({ groupBy: ["operation", "status"] });
console.log(counts.total, counts.byOperation?.supervised, counts.byStatus?.active);
```

Conversations are read through V2 (`/v2/conversations`). Each call acts on one workspace (the client's `workspace`
option, or the credential's only one) and returns only what the credential can see. A conversation is one thread of
one contact on one channel; `id` is always the conversation's ID, never a phone number. `fields` replaces the default
fields (`id` is always returned), `include` resolves `agents`, `channels` or `assignees` once per response in
`included`, and `meta` says which fields and relations were applied. An unknown field or relation is
`InvalidRequestError` `INVALID_FIELD` or `INVALID_INCLUDE`, with the accepted values in `error.allowed`.

`status` is the visible state (`initiated`, `active`, `finished`, `archived` or `spam`) and `operation` says who
answers (`automatic`, `supervised` or `assistance`). `get` does not return the history: `conversations.messages` lists
it, newest first by default, with only the contact's and the brand's messages (never system events or tool traces),
each with its `sender`; `include: ["agents", "members"]` resolves who wrote them, and `meta.history` says whether the
page came from the `current` or the `legacy` history of some older conversations. A conversation out of reach is
`NotFoundError` `CONVERSATION_NOT_FOUND`.

`search` matches words (`lexical`), meaning (`semantic`) or both (`hybrid`, the default), and fuses the two rankings.
An empty `query` or `"*"` browses by `filters`, most recent first. Without `filters.from` and `filters.to`, a search
covers the last 90 days; with only one of them, the other side is open. A date without a time (`YYYY-MM-DD`) is a whole day in UTC. Each result has the same shape as in `list`, plus
`snippet` (the matching excerpt) by default and, when asked for in `fields`, `score` (higher is better), `sources` (the
engines that found it) and `scores` (`lexical`, the lexical match relative to the best among the candidates, from 0 to 1, higher is better; and `semanticDistance`, where lower is better). `meta.search` says how
the search ran: `totalRelation` (`exact`, `lower_bound` or `candidate_window`), the `candidateWindow` and what each
engine did. Pages stop at `candidateLimit` (250 by default). A `nextPageToken` is valid for the same query and filters
only (otherwise `InvalidRequestError` `INVALID_CURSOR`) and for 15 minutes: after that the search session expires and
the API answers `GoneError` `SEARCH_SESSION_EXPIRED`, so start again without `pageToken`. `iterateSearch` follows the
pages for you. In `hybrid`, a failed engine does not fail the search: `meta.warnings` has a `SEARCH_ENGINE_FAILED`
entry whose `engine` names it; when the only engine a
search needs is unavailable the API answers `503 SEARCH_UNAVAILABLE`, which the SDK retries like any other `503`.

`counts` returns exact totals with the same filters as `list`, plus `assigneeId` and `kind`, broken down by
`groupBy` (`operation` by default, and `status`, `agent` or `channel`), with no default date window. A filter the
API cannot apply is `InvalidRequestError` `INVALID_FILTER`, for `search` and `counts`. A credential
without access to conversations gets `PermissionDeniedError` (403) from every V2 call.

### Conversation actions

```ts
import { PreconditionFailedError } from "platic-sdk";

// Hand the conversation to the team, then back to the agent, which replies now following the instruction.
await platic.conversations.pause("conv_123");
await platic.conversations.resume("conv_123", { instruction: "Offer the Monday 10:00 appointment." });

// Or hand it back without writing now: the agent reads the note when the contact writes next.
await platic.conversations.wait("conv_123", { instruction: "The refund was approved; confirm it if they ask." });

// Tags and assignees: add and remove, or replace the whole list guarded by the version you read.
await platic.conversations.tags.update("conv_123", { add: ["vip"] });
const { data, meta } = await platic.conversations.get("conv_123", { fields: ["assigneeIds"] });
try {
  await platic.conversations.assignees.set("conv_123", { assigneeIds: [...(data.assigneeIds ?? []), "ana@example.com"] }, { expectedVersion: meta.resourceVersion });
} catch (error) {
  if (!(error instanceof PreconditionFailedError)) throw error;
  console.log("The conversation changed since it was read; read it again and retry");
}

// Finish it, or archive it, and see what each action did.
const finished = await platic.conversations.finish("conv_123");
console.log(finished.data.status, finished.meta.changed, finished.meta.effects);

// One action on many conversations: each one gets its own result.
const { data: bulk } = await platic.conversations.bulk({ action: "archive", conversationIds: ["conv_1", "conv_2"] });
for (const result of bulk.results) if (!result.ok) console.log(result.id, result.error.code);
```

Every action returns the conversation as it is afterwards (`data`, with `fields` and `include` as in `get`) and a
`meta` that says what happened: `action`, `changed` (`false` when the result already held, so nothing was written and
no one was notified), `effects` (what else happened, such as the tags `added` and `removed`, the members `notified`, or
a reply that was `interrupted`) and `resourceVersion`, the conversation's version afterwards.

| Method                               | What it does                                                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `update`                             | Changes `topic`, and `title` on team chats                                                                       |
| `tags.set` · `tags.update`           | Replaces the tags, or adds and removes some; every tag must already exist in the workspace                       |
| `assignees.set` · `assignees.update` | Replaces the assignees (member ID or email) and `assignedToTeam`, or adds and removes some                       |
| `pause`                              | Hands the conversation to the team (`supervised`) and stops a reply the agent is writing                         |
| `resume`                             | Hands it back to the agent (`automatic`), which replies to the contact now, following `instruction` when given   |
| `wait`                               | Hands it back to the agent without writing now; the agent reads `instruction` when the contact writes next       |
| `finish` · `archive` · `reopen`      | Marks it `finished` (the thread stays open), closes it (`archived`), or makes it `active` again, `supervised`    |
| `setAgent` · `setSpam`               | Makes another agent the main one; marks or unmarks it as spam (`blockContact` says whether to block the contact) |
| `bulk`                               | Runs `assignees`, `tags`, `pause`, `finish` or `archive` on up to 100 conversations, with one result per ID      |

Every action is safe to retry. The SDK sends each action as one request, identical on every attempt, and the API
applies it once: a retry after a network failure, a timeout or `503 ACTION_FAILED` returns the first outcome
(`meta.replayed: true`), so `resume` never makes the agent reply twice and `bulk` never acts twice on a conversation.
`503 CONTINUE_FAILED` (the agent took the conversation back but its reply could not be started) is retried the same way,
and `CONVERSATIONS_RETRYABLE_ERRORS` lists the codes that may succeed when sent again. Two short-lived conflicts are
also asked again by the SDK, up to `maxRetries` times: `IDEMPOTENCY_IN_PROGRESS` (an earlier attempt of the same call
is still running) and, for `resume` and `wait`, `AGENT_STOPPING` (a previous reply is still stopping).

`update`, `tags.set` and `assignees.set` take `expectedVersion`: the `meta.resourceVersion` of your last read or action.
When the conversation changed since then, they throw `PreconditionFailedError` `VERSION_MISMATCH` with
`currentVersion`, and nothing changes; without it, the last write wins. Other conflicts are `ConflictError`:
`CASE_OPEN` (archiving with an open case; `caseIds`), `CONVERSATION_ARCHIVED`, `CONVERSATION_SPAM`,
`STATUS_TRANSITION_NOT_ALLOWED`, `THREAD_CLOSED` (the channel does not reuse an archived thread), `NO_ACTIVE_AGENT`,
`AGENT_NOT_ACTIVE` and `CONVERSATION_BUSY`. A tag the workspace does not have is `InvalidConfigError` `UNKNOWN_TAG`
(`unknownTags`), and a member who is not active is `INVALID_ASSIGNEE` (`invalidAssigneeIds`).

### Email

```ts
const started = await platic.messages.sendEmail({
  channelId: "em-sales@example.com",
  to: "ana@example.com",
  subject: "Your quote",
  text: "Hi Ana, here is your quote.",
  attachments: [{ url: "https://example.com/quote.pdf", filename: "quote.pdf" }],
});
if (started.conversationId) {
  await platic.messages.sendEmail({ channelId: "em-sales@example.com", conversationId: started.conversationId, text: "Did you get a chance to look?" });
}
const threads = await platic.conversations.list({ platform: "email", fields: ["email", "lastActivityAt"] });
```

Once a mailbox (a Gmail or Outlook account, or a mailbox on your own domain) is connected in Platic, each email
thread is a conversation. A mailbox's `channelId` is `em-` and its address; `isEmailMailbox(channel)` tells the
mailboxes among `channels.list` (`platform: "email"`). A channel does not say which kind of mailbox it is; a
conversation on it does, in `email.provider` (`gmail`, `outlook` or `domain`). `sendEmail` without `conversationId` starts a new thread with `to` (an address or a contact id; a
new address creates the contact) and `subject`, and with `agentId` that agent answers the contact's reply; with
`conversationId` it replies in that thread. Send `text`, `html` or both, and up to 10 `attachments`; there is no cc or
bcc. Every message of an email conversation carries `email` (subject, `from`, `to`, headers, text, HTML and files) and
its `content` is the plain text; the conversation carries `email` too (`subject`, `mailbox`, `provider`,
`contactEmail`), and so do the `message.*` and `conversation.*` webhooks. `messages.send` with `type: "email"` still
replies in the contact's latest thread.

### Escalations and cases

```ts
const conversationId = "conversation_123";
const billing = await platic.escalations.create({
  name: "Billing",
  description: "The customer disputes a charge",
  prefix: "BIL",
  fields: [
    { key: "invoice", label: "Invoice number", kind: "text", required: true },
    // Filled from the contact's custom field, and written back to it when it is empty.
    { key: "email", label: "Email", kind: "email", customFieldId: "cf_email", sync: "fill_empty" },
  ],
  // The contact's owners always get the case; `userIds` adds people to them.
  assignment: { mode: "contact_owner", userIds: ["ana@example.com"] },
  // The agent stops replying and tells the contact this (only with `keepReplying: false`).
  agent: { keepReplying: false, waitMessage: "A person from billing will write to you shortly." },
  // A case nobody takes in 2 days is discarded, with a warning to its owners after 1 day (`null` turns it off).
  lifecycle: { untakenDiscardHours: 48 },
});
await platic.agents.escalations.connect(agent.id, billing.id);

const opened = await platic.cases.create({ escalationId: billing.id, conversationId, fields: { invoice: "A-1043" } });
if (opened.result === "opened") {
  const taken = await platic.cases.accept(opened.case.id, { userId: "ana@example.com", notifyCustomer: true });
  if (taken.notifyCustomer) console.log("tell the customer a person is on it");
  const closed = await platic.cases.close(opened.case.id, { reason: "resolved", returnToAgent: true });
  console.log(closed.conversation.operationBefore, "→", closed.conversation.operation);
}
const { data: withCases } = await platic.conversations.get(conversationId, { fields: ["cases"] });
console.log(withCases.cases?.openCount, withCases.cases?.topPriority);
```

An escalation says when an agent hands a conversation to a person, which `fields` it collects, the
priority, who gets the case, whether the agent keeps replying and how long a case lives; an agent uses only the
escalations it is connected to (`agents.escalations.connect`, which publishes a version with only that change, and
answers `409 DRAFT_PENDING` while the draft has unpublished changes). A case ("caso") is each time a conversation was
handed to a person with one escalation (`escalationId`): it is `open` or `closed` and never reopens; taken is
`acceptedBy`. A person goes as a user id or a member's email. What did not happen is a value in `result`, not an
error: `duplicate_open` (the contact already has one of that escalation open: `caseId` and `conversationId` say which
and where), `missing_fields` and `manual_not_allowed` (the escalation has `allowManual: false`: only its agents open
it) when opening, `already_accepted`, `already_closed` and `unchanged`. A field with `customFieldId` is a field of the
contact: opening fills it from the contact, and what is collected is written back per `sync` (`fill_empty` by default,
or `overwrite`). With `keepReplying: false` the agent stops replying and says the escalation's `agent.waitMessage` (up
to 500 characters; with `keepReplying` true it is a `400`). `lifecycle.untakenDiscardHours` (24, 48, 72 or 168; 72 by default, `null`
turns it off) discards a case nobody took in that time: the case says `discardAt` and `discardWarnAt` (half the time,
when its owners are warned, `discard_warned` in its log), and taking it clears both. Taking a case turns the
conversation `supervised`. Opening, taking and closing say in `conversation` what they did to it: `operation` before
and after (the agent paused, a person answers, the agent replies again), `ownersAdded` and, on comments, `post`. The
API never writes to the customer: with `notifyCustomer` you send the notice. Closing as `discarded` is declining it;
with `returnToAgent`, when it was the last open one, the agent replies again from the customer's next message.
`cases.list` filters by `escalationId` and `conversationId`, and by `threadId` for a comment thread. Conversations (with
`fields: ["cases"]`), posts and comment threads carry `cases: { open, openCount, openIds, topPriority, oldestOpenAt, releasedAt, untakenCount, attention }`:
`untakenCount` counts the open ones nobody has taken, and `attention` says whether it shows in the inbox's Assistance
folder. Webhooks deliver `case.created`, `case.updated`, `case.assigned`, `case.note.created` and `case.closed`
(`CASE_WEBHOOK_EVENTS`); what the sweep sends on its own has a `source` of `CASE_SWEEP_SOURCES`.

### Campaigns

```ts
const campaign = await platic.campaigns.create({ title: "Order ready", category: "utility", templateName: "order_ready" });
await platic.campaigns.audience.add(campaign.id, [{ phoneNumber: "5215512345678", name: "Ana López" }]);

const decisions = { replyHandling: "none", senderChannelId: "wb-123", variables: ["client_firstname"] } as const;
const preview = await platic.campaigns.previewSend(campaign.id, decisions);
console.log(preview.resumen); // who receives it, the cost and when
if (preview.confirmation) {
  const { runId } = await platic.campaigns.send(campaign.id, { ...decisions, confirmation: preview.confirmation });
  const funnel = await platic.campaigns.funnel(campaign.id, { runId });
}
```

A campaign sends an approved template to its audience; `language` picks the template's version, and
`campaigns.update` with `language` alone changes it. A template it cannot use is `InvalidRequestError`
`TEMPLATE_NOT_FOUND` or `TEMPLATE_NOT_APPROVED`. Sending takes two steps: `previewSend` sends nothing and answers a
`confirmation` good for one send within 30 minutes; `send` sends exactly what the preview showed, with the same
decisions, now or at `scheduledDates`. If anything changed since the preview, nothing goes out and it throws
`ConflictError` with what changed: preview again. Without `confirmation` (more than 5,000 messages in 24 hours) a
person launches the send from the campaign's dashboard. The preview's fields are in Spanish, written for whoever
approves the send.

`clients.search` answers a `searchId` that keeps every result for 12 hours: pass it to `campaigns.audience.add`,
`campaigns.audience.removeMany` or `clients.tag` to act on all of them, not only the page you saw.

### Evals

```ts
await platic.evals.scenarios.create({
  scenario: {
    scenarioId: "asks-for-price",
    title: "Asks for the price",
    type: "script",
    user: { steps: ["How much is the Team plan?"] },
    expect: { checks: [{ kind: "message_contains", text: "$50", role: "agent" }] },
  },
});
const suite = await platic.evals.suites.create({ name: "Pricing", members: [{ scenarioId: "asks-for-price" }], agentId: agent.id });
const estimate = await platic.agents.evals.runs.estimate(agent.id, { suiteId: suite.suiteId, versions: ["draft", "published"] });
console.log(`up to ${estimate.estimatedMaxMessages} messages`);
const launch = await platic.agents.evals.runs.start(agent.id, { suiteId: suite.suiteId, versions: ["draft", "published"] });
const done = await platic.agents.evals.runs.wait(agent.id, launch.launchId);
for (const run of done.runs) console.log(run.versionId, run.outcome);
```

An eval runs the scenarios of a suite against one to four versions of an agent, with a simulated customer, and checks
what the agent did. Every agent turn uses messages: `estimate` says the most a launch can use before you `start` it.

### Usage

```ts
const byOrigin = await platic.usage.query({ start: "2026-12-01", end: "2026-12-31", groupBy: ["day", "origin"] });
for (const row of byOrigin.rows) console.log(row.day, row.originLabel, row.messages);
if (byOrigin.dimensionsSince) console.log(`no breakdown before ${byOrigin.dimensionsSince}`);
const { csv, filename } = await platic.usage.queryCsv({ groupBy: "agent", universe: "billable" });
const { credentials } = await platic.usage.credentials();
```

`usage.query` counts the messages of a range by `day` or `hour` and by one dimension: `origin` (who or what sent it:
`customer`, `agent`, `team_inbox`, `campaign`, `api`, …), `channelType`, `channelId`, `agent`, `rootAgent`,
`credential` (API key or OAuth client), `actingUser`, `actingVia`, `status` or `type`. A filter is of the dimension you
group by, or the only one read. `universe: "billable"` counts the units charged, in `units`, instead of every message.
A breakdown that did not exist yet on some days of the range counts them as «Sin dato» (an empty dimension), and
`dimensionsSince` says from which day it exists. `queryCsv` returns the same rows as a file. `usage.credentials` lists
the workspace's API keys and OAuth clients with their last use and their requests and errors per day and route. By
person and by key, only someone with the plan and billing permission sees everyone; anyone else gets their own rows and
the totals, and `restrictedTo` says so.

### Webhooks

```ts
await platic.webhooks.create({
  name: "Orders app",
  url: "https://example.com/webhooks/platic",
  events: ["message.created", "conversation.status.updated"],
  secret: process.env.PLATIC_WEBHOOK_SECRET,
});
```

Platic checks the URL with a `HEAD` request before activating the webhook; any answer below `500` passes. Each
delivery is a `POST` with the event as JSON. When the webhook has a signing `secret`, the header
`X-Webhook-Signature: sha256=<hex>` carries the HMAC-SHA256 of the raw body with it. Verify it before you act on the
event:

```ts
import { isInternalMessage, messageAttachments, parseWebhookEvent, WebhookVerificationError } from "platic-sdk";

async function handleWebhook(request: Request): Promise<Response> {
  try {
    const event = await parseWebhookEvent({
      payload: await request.text(), // the raw body, not a parsed object
      signature: request.headers.get("x-webhook-signature"),
      secret: process.env.PLATIC_WEBHOOK_SECRET!,
    });
    if (event.event === "message.created" && !isInternalMessage(event.data.message)) {
      console.log(event.data.message.content, messageAttachments(event.data.message));
    }
    return new Response(null, { status: 200 });
  } catch (error) {
    if (error instanceof WebhookVerificationError) return new Response(null, { status: 401 });
    throw error;
  }
}
```

`parseWebhookEvent` compares in constant time and returns the event typed by its name (`PlaticaWebhookEvent`); it
throws `WebhookVerificationError`, with a `reason`, for a missing, malformed or wrong signature or a body that is not
an event. `verifyWebhookSignature` returns `true` or `false` instead. In Node's `http`, Express or similar, pass the
body as a `Buffer` before any JSON parser touches it (Express: `express.raw({ type: "application/json" })`); the
signature header is `req.headers["x-webhook-signature"]`. The signature does not cover a timestamp, so it does not stop
a captured delivery from being sent again, and the same event may arrive more than once: deduplicate by `event.id`.
A message carries its files in `attachments` and who wrote it in `sender`; `internal: true` marks tool calls, events
and system notes, which a bridge to another channel skips. `isInternalMessage` and `messageAttachments` also read the
payloads of servers deployed before those fields.
Besides conversations, messages, comments, contacts, ads, WhatsApp Flows and cases, `template.status.updated`
says when Meta approves, rejects (with `rejectedReason`), pauses or disables a template, or changes its category or
quality.
[`examples/webhook-server.mjs`](./examples/webhook-server.mjs) is a complete receiver.

A delivery fails when your service answers `5xx`, does not answer within 15 seconds or cannot be reached (a `4xx`
counts as delivered). By default a webhook pauses itself after 5 failed deliveries in a row; `autoPause` changes when:

```ts
// After 50 failed deliveries in a row (5 to 1000).
await platic.webhooks.update("wh_123", { autoPause: { mode: "failures", failures: 50 } });
// Or keep sending and pause after 24 hours without a single successful delivery (1 to 168).
await platic.webhooks.update("wh_123", { autoPause: { mode: "time", hours: 24 } });
// Back to the default.
await platic.webhooks.update("wh_123", { autoPause: null });
```

Changing only `autoPause` does not verify the destination again. A webhook that paused itself reads
`status: "paused"`; `consecutiveFailures` and `failingSince` say how its current run of failures is going.
`update` with `active: true` or `test` reactivates it and resets the count.

## Pagination

```ts
const first = await platic.clients.list({ limit: 50 });
if (first.nextPageToken) await platic.clients.list({ limit: 50, pageToken: first.nextPageToken });

for await (const client of platic.clients.iterate({ limit: 100 })) {
  console.log(client.id, client.name);
}
```

`list` returns one page, `{ data, nextPageToken }`, with `nextPageToken: null` on the last one. `iterate` goes
through every page, asking for the next one only when you reach it. Send a `pageToken` with the same filters and from
a client with the same `workspace` option: contacts, conversations, chats, campaigns and their audience, posts and
comment threads, and scheduled messages answer `InvalidRequestError` `INVALID_REQUEST` to one from another workspace. Lists the API does not page (tools, MCP servers,
webhooks, channels, web chats, templates, tags, custom fields, eval profiles, scenarios and suites) return an array.
`clients.conversations` and `search.conversations` page the same way, with `iterateConversations` and `search.iterate`;
the search also returns `total`. `conversations.list`, `conversations.messages.list` and `conversations.search` also
return `pagination` and `meta`, and `included` when asked for, with `iterate`, `messages.iterate` and `iterateSearch`.
A V2 page can be short, or even empty, and still have a `nextPageToken`: follow the token, not the page's length. `paginate(fetchPage)` turns any token-paged function into an async iterator.

## Errors

```ts
import { ConflictError, PlaticApiError } from "platic-sdk";

try {
  await platic.agents.rollback(agent.id, { versionId: "v3" });
} catch (error) {
  if (error instanceof ConflictError && error.code === "NOT_PREVIOUSLY_PUBLISHED") {
    console.log("v3 was never published; nothing changed");
  } else if (error instanceof PlaticApiError) {
    console.error(`${error.request.operation}: ${error.status} ${error.code} ${error.message}`);
  } else {
    throw error;
  }
}
```

Every error is a `PlaticError`. An answer of the API is a `PlaticApiError` with `status`, a stable `code`,
`message`, `details` and `request` (the operation, method, path and attempts), in a class for its status:

| Status        | Class                     | Notes                                                                                            |
| ------------- | ------------------------- | ------------------------------------------------------------------------------------------------ |
| 400, 413      | `InvalidRequestError`     | `issues` and `fields` name what was refused; `available` lists the workspaces to choose from     |
| 401           | `AuthenticationError`     | Missing, wrong, revoked or expired credential                                                    |
| 403           | `PermissionDeniedError`   |                                                                                                  |
| 404           | `NotFoundError`           | Also for something of another workspace                                                          |
| 410           | `GoneError`               | A subclass of `NotFoundError`; also an expired search session (`SEARCH_SESSION_EXPIRED`)         |
| 409           | `ConflictError`           | Never retried, except the short-lived conflicts of [conversation actions](#conversation-actions) |
| 412           | `PreconditionFailedError` | `currentVersion`: a conversation action's `expectedVersion` is out of date                       |
| 422           | `InvalidConfigError`      | A subclass of `InvalidRequestError`                                                              |
| 429           | `RateLimitError`          | `retryAfterMs`                                                                                   |
| 500           | `InternalServerError`     |                                                                                                  |
| 502, 503, 504 | `ServiceUnavailableError` |                                                                                                  |

Without an answer the error is a `PlaticConnectionError` (or `PlaticTimeoutError`, when every attempt timed out): a
change may have been applied, so read before trying again. Your own signal ends a call with `PlaticAbortError`, and a
call the SDK cannot send (a missing id, an option out of range) throws `PlaticUsageError` before anything is sent. A
redirect is never followed: it throws `PlaticApiError` with `code: "UNEXPECTED_REDIRECT"`. The waits have their own
errors: `FileJobTimeoutError`, `EvalRunTimeoutError` and `ChannelConnectionTimeoutError`, each with the last state
read; `PlaticUploadError` says a large file's bytes did not reach their upload session.

## Retries

Network failures, timeouts and the answers `408`, `429`, `500`, `502`, `503` and `504` are retried up to `maxRetries`
times, with exponential backoff and jitter, waiting at least `Retry-After`. Other answers are never retried.

A retried change reaches the API as the same request, so it is not applied twice: a create creates one thing, a copy
or a file that the API left half done is finished, not duplicated, and a conversation action returns its first outcome. Changes that end the same when repeated (changing a
contact, a channel or a web chat, deleting a tag, archiving an escalation, changing, taking or
closing a case, changing or disconnecting an AI provider, skipping or completing an agent template's items,
enabling, pausing, testing or querying a database connection) are repeated as they are.

Some calls are sent once and never retried, because a repeat could act twice or reach a person: a chat turn, sending a
message, a template or a campaign, every action on a comment, creating, changing or deleting a template, testing a
custom API, creating, changing or deleting a database connection, starting a channel connection and choosing what it
installs, creating a web chat, a campaign, a tag or a custom field, deleting an agent, a secret, a campaign or a custom
field, rotating or revoking a secret, disconnecting an agent's tool, estimating an eval, suggesting a file's metadata,
adding a note to a case, changing an escalation, installing an agent template, and connecting or verifying
an AI provider's key. After a lost answer to one of these, look for its result before trying again. Publishing,
replying and replying privately to a comment take a `clientToken` (a UUID): send the same one again and the API returns
the first result instead of publishing twice.

## Timeouts

`timeoutMs` limits each attempt, 30 seconds by default. Calls that wait on something outside the API get more time
unless you pass your own `timeoutMs`: 120 seconds for testing a custom API, creating or testing an MCP server,
creating, changing or testing a webhook, sending a campaign and installing an agent template; 130 seconds for choosing
what a channel connection installs, disconnecting or deleting a channel, and a search; 70 seconds for creating,
changing, publishing or deleting a web chat, acting on a comment, and testing, reading the schema of or querying a
database; 210 seconds for connecting or verifying an AI provider's key; 550 seconds for a chat turn.

```ts
const quick = await platic.agents.get(agent.id, { timeoutMs: 5_000, maxRetries: 0 });
```

`files.waitForJob`, `agents.evals.runs.wait` and `channels.connections.wait` read until something finishes: their own
`timeoutMs` (10, 30 and 60 minutes by default) is the whole wait, and they throw a timeout error that carries the last
state read. What they wait for keeps going.

## Cancellation

```ts
const page = await platic.clients.list({ limit: 20 }, { signal: AbortSignal.timeout(5_000) });
```

Pass an `AbortSignal` as `signal` to any method, or to the waits. An aborted call stops at once, is not retried, and
throws `PlaticAbortError`, with the signal's reason as its `cause`.

## TypeScript

```ts
import type { AgentResource, CreateAgentRequest, WebhookEventOf } from "platic-sdk";

const draft: CreateAgentRequest = { name: "Support", instructions: "Be brief." };

function onMessage(event: WebhookEventOf<"message.created">, agent: AgentResource) {
  console.log(agent.id, event.data.message.content, draft.name);
}
```

The parameters and results of every method are exported, generated from the API's OpenAPI documents where they exist
and written from the API's route handlers elsewhere. The package is tested with TypeScript 5.9 and `module` and
`moduleResolution` set to `nodenext`, under `strict`. `SDK_VERSION` is the package's version.

## CommonJS

```js
const { Platic } = require("platic-sdk");

const platic = new Platic({ apiKey: process.env.PLATIC_API_KEY });
```

The package ships ESM and CommonJS builds, each with its declarations.

## Security

- The API key goes only to `baseUrl`, only over `https://` (plain `http://` is accepted for `localhost`, `127.0.0.1`
  and `[::1]`), and never follows a redirect.
- It is never part of an error: an answer or a network error that repeats it has it replaced by `[REDACTED]`, and so
  do the secret values a call sends (a secret's `value`, an AI provider's key, a webhook's signing `secret`, header
  values of tools and webhooks). `console.log(platic)` does not show it.
- The client refuses to start in a browser unless you pass `dangerouslyAllowBrowser: true`.
- Webhook signatures are compared in constant time.

[`SECURITY.md`](./SECURITY.md) lists every guarantee and how to report a vulnerability privately.

## Versioning

The SDK follows [Semantic Versioning](https://semver.org). While the version is `0.x`, a minor version (`0.5` to
`0.6`) may include breaking changes, and a patch version does not. Every change, breaking ones marked, is in
[`CHANGELOG.md`](./CHANGELOG.md). The SDK targets `/v1` of the API, and sends `User-Agent: platic-sdk/<version>`
with every request.

## Contributing

Bug reports and pull requests are welcome: [`CONTRIBUTING.md`](./CONTRIBUTING.md) explains how to set up the
repository, run the checks and add a resource. Please follow the [code of conduct](./CODE_OF_CONDUCT.md).

## License

[MIT](./LICENSE)
