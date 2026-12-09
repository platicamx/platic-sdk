# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org). While the version is `0.x`, a minor version may include breaking changes
(see [Versioning](./README.md#versioning)).

## [Unreleased]

### Added

- Export `FILE_TEXT_MAX_BYTES` (`1_048_576`, 1 MiB UTF-8), matching the knowledge library's text source limit.

### Changed

- `files.createText` and `files.replace({ type: "text", … })` validate client-side and throw `PlaticUsageError` when
  `text` is not a string, is blank, or exceeds 1 MiB in UTF-8.
- `agents.files.schedule(agentId, fileId, {})` throws `PlaticUsageError` when neither `activateAt` nor `pauseAt` is
  provided (pass `null` to clear both).
- `files.createFile` and `files.replace({ type: "file", … })` normalize an explicit `contentType` (trimmed, lowercased,
  without MIME parameters such as `; charset=utf-8`).
- `files.get` automatically adds `"affectedAgents"` to `include` when `affectedLimit` or `affectedPageToken` is passed.

### Fixed

- Inline file base64 encoding in `files.createFile` and `files.replace` now uses chunked `btoa` instead of Node's
  global `Buffer`, so it works in browsers, Deno and edge runtimes without Node polyfills.

## [0.10.0] - 2026-12-08

Usage broken down by where each message came from, by channel, agent, person and API key, and the use of each key.
Everything is additive: code written against 0.9 keeps working.

### Added

- `usage.query({ start, end, groupBy, universe, filters })` reads `GET /v1/usage/query`: the messages of a range by
  `day` or `hour` and by one dimension (`origin`, `channelType`, `channelId`, `agent`, `rootAgent`, `credential`,
  `actingUser`, `actingVia`, `status` or `type`). Each row has the raw key, a `{dimension}Label` next to the newer
  dimensions and the value in `messages` (`universe: "all"`, the default) or `units` (`"billable"`). `groupBy` takes
  one key or two (a time and a dimension); `filters` take lists, sent comma-separated, and a value with a comma throws
  `PlaticUsageError` before anything is sent. The answer adds `total`, `timeZone`, `freshness` and `dimensionsSince`,
  the first day with the breakdown asked for when the range starts before it (earlier days count as «Sin dato»). A
  combination the aggregates cannot answer is `InvalidRequestError` `UNSUPPORTED_COMBINATION`.
- `usage.queryCsv(params)`: the same rows as a CSV file, `{ csv, filename, dimensionsSince }`.
- `usage.credentials({ start, end })` reads `GET /v1/usage/credentials`: the workspace's API keys and OAuth clients
  with their name, owner, last use, how they were last used (`lastClientKind`) and requests and errors per day and
  route.
- `usage.actors` takes `universe` and types `restrictedTo` and `billableFallbackDays`.
- Types `UsageQuery`, `UsageQueryParams`, `UsageQueryRow`, `UsageQueryFilters`, `UsageQueryCsv`, `UsageDimension`,
  `UsageQueryGroupKey`, `UsageOrigin`, `UsageActingVia`, `UsageQueryRange`, `UsageCredentials`, `UsageCredential`,
  `UsageCredentialDay` and `UsageActorsParams`.
- By person and by key (`usage.actors` users, `usage.query` by `actingUser` or `credential`, `usage.credentials`),
  only someone with the plan and billing permission sees everyone; anyone else gets their own rows and the totals, and
  `restrictedTo` says so.

## [0.9.0] - 2026-12-04

Webhook messages and `chat.get` carry their media and say which messages are internal, as V2 conversations do. The
webhook fields are additive; `chat.get` changes the shape of each message (see Changed).

### Added

- `WebhookMessage` (`data.message` of `message.*`, and each message of `conversation.*`) types `attachments` (every
  file of the message, as `MessageAttachment` of V2), `sender` (`MessageSender` of V2) and `internal` (`true` for tool
  calls, events, system notes and scheduled-message records). The three are optional: servers deployed before them do
  not send them.
- `isInternalMessage(message)`: `true` when `internal` is `true`, `role` is not `user` or `assistant`, or
  `contentType` is `tool_call`. Skip these when forwarding messages to a contact. It works on payloads without
  `internal` too.
- `messageAttachments(message)`: `attachments` when present, otherwise built from the older `files` and `images`.
- `WebhookMessageContentType` and `WebhookMessageRole`: the known values of `contentType` (including `tool_call`) and
  `role`, open to new ones. `resourceType` of the envelope adds `model_provider`.

### Changed

- `chat.get`: each message of `messages` is the V2 message record (`ConversationMessage`) plus `creationDate`, the
  same time as `createdAt`. Only the public history is listed: no `tool` or `event` messages, and a file without text
  comes with its `attachments`. The older fields (`files`, `images`, `owner`, `status`, `lastUpdate`, `toolCalls`,
  `toolResults`, `moderation`) stay typed as optional and deprecated, for servers deployed before.
- `WebhookConversation.messages` is `WebhookMessage[]` (it was `unknown[]`).
- `WebhookMessage.files` and `images` may hold plain URL texts: a file stored as one URL is sent as `[url]`.
- `WebhookMessage.content` of a `tool_call` is `""` (it was `Tool call: <name>`).
- `ConversationMessage.deliveryStatus` is the closed list of V2 (`pending`, `sent`, `delivered`, `read`, `failed`,
  `received`); its `contentType` adds `sticker`, `location` and `template`.

## [0.8.0] - 2026-12-04

Send a WhatsApp template in a conversation that already exists, the way the inbox's template button does. It is the
way to write to a contact again once their 24-hour window has closed, without knowing the channel or the phone. It
also brings V2 conversation messages up to the API's current contract; two type changes there are breaking (see
Breaking). Code written against 0.7 that does not use those types keeps working as it is.

### Breaking

- `ConversationMessage.deliveryStatus` is now a union of `pending`, `sent`, `delivered`, `read`, `failed`, `received`
  and `null` instead of `string | null`: a `switch` or comparison against another string no longer type-checks.
- `MessageAttachment.caption` is required (`string | null`): code that builds an attachment object by hand, such as a
  test fixture, must set it.

### Added

- `messages.sendTemplate({ conversation, template })` sends the template in that conversation: the channel, the phone
  and the contact come from it, it keeps the conversation's agent and it goes out now. `channelId` and
  `conversationId` are optional and, when sent, must be the conversation's (`CONVERSATION_MISMATCH`); `delay`,
  `scheduleTime`, `responderAgentId`, `client` and `campaignId` are not accepted with it. A finished conversation sends
  it in the contact's active conversation on that channel, or opens a new one. The parameters are the new
  `SendTemplateToConversationParams`; `SendTemplateMessageParams` keeps the send to a phone as before.
- `SentMessage.conversationId` (the conversation the template went to) and `SentMessage.newConversation` (`true` when
  it opened a new conversation). A send to a phone returns them too, as `null` while the message is queued,
  delayed or scheduled (the conversation is chosen when it goes out).
- `whatsapp.templates.list({ channelId })` and `whatsapp.templates.get(name, { channelId })`: only the templates of
  that WhatsApp channel's account, the ones its number can send.
- New codes in `MESSAGING_ERROR_STATUS`, with the class each is thrown as: `CONVERSATION_MISMATCH` (400,
  `InvalidRequestError`), `CONVERSATION_NOT_WRITABLE` (403, `PermissionDeniedError`: the contact's active conversation
  on that channel belongs to someone else), `CONVERSATION_SPAM` (409, `ConflictError`), and
  `TEMPLATE_CHANNEL_UNSUPPORTED` (the conversation is not WhatsApp) and `CONVERSATION_NO_PHONE` (its contact has no
  phone number), both 422, `InvalidConfigError`.
- Message fields `deliveryError` (`{ code, message }` of a failed delivery), `template` (the WhatsApp template as the
  contact received it), `transcription` (of a voice note) and `location`; `caption` on each attachment.
- `blockedByCases` in the V2 bulk `archive` result, already in the API's contract.

### Changed

- `whatsapp.templates.list()` reads every page now that the API answers the template list in pages of up to 100
  (by name). It still returns every template as one list, with each warning once, so code written against 0.7 keeps
  working; a page that fails throws instead of returning part of the list. It asks for pages of 100 (`limit`), and a
  `nextPageToken` the API answers twice, or a list that does not end after 100 pages, is `UNEXPECTED_RESPONSE`.
  `timeoutMs` and `maxRetries` apply to each page; `signal` is the only bound on the whole list.
- V2 conversation messages follow the updated contract (`openapi/conversations-v2.json`):
  - `deliveryStatus` comes by default and is one of `pending`, `sent`, `delivered`, `read`, `failed` or `received`.
    Outgoing WhatsApp messages now report `delivered` and `read`, which used to stay at `sent`, and Messenger and
    Instagram messages report `read` from their read receipts. A WhatsApp template sent through Meta starts at `sent`
    once Platica's app is deployed with this change; templates sent before, and those sent through MessageBird, stay
    `delivered`. One that Meta rejects reports `failed` with its reason in `deliveryError`.
  - `contentType` adds `sticker`, `location` and `template`. A message with a file takes the file's kind, and `content`
    is only what the person wrote (a caption, never the text Platica keeps for the agent).
  - Messages whose text looks like JSON (a contact answering `1`) are listed again.
  - `providerMessageId` is filled for incoming WhatsApp, Messenger and Instagram messages, templates sent through Meta
    and replies sent in parts.
  - An agent's voice reply reports the text it said as `content`.

## [0.7.0] - 2026-12-02

The first public release, published to npm as `platic-sdk`.

### Added

#### Client

- `Platic`, a typed client for the public `/v1` Platic API, with `apiKey` (an API key `pl_key_…` or an OAuth access
  token `pl_at_…`), `baseUrl`, `workspace`, `timeoutMs`, `maxRetries`, `retryDelayMs`, `maxRetryDelayMs`, `fetch` and
  `dangerouslyAllowBrowser` options. Every method also takes `{ signal, timeoutMs, maxRetries }` for that call only.
- The `workspace` option, for a credential that covers several workspaces; `workspaces.list` says which ones it covers.
- Each method returns the `data` of the API's `{ status, data }` response, typed. A success response without the
  expected envelope throws `UNEXPECTED_RESPONSE` instead of being read as something else.

#### Agents

- `agents`: list, get, create, update, delete, copy, `publish` and `rollback`. An agent has a draft, numbered versions
  and a publication.
- `agents.draft` (`get`, `update`, `replace`, `validate`, `restore`), `agents.versions` (`list`, `get`, `compare`),
  `agents.publication` and `agents.publications`.
- A flat agent config with 15 sections (`description`, `instructions`, `model`, `modelPriority`, `fallbackModels`,
  `memory`, `fileAttachments`, `scheduledTasks`, `multilingual`, `workingMessage`, `subagents`, `assistance`,
  `schedule`, `guardrails`, `followUp`), and `REASONING_EFFORTS` for model selection.
- `agents.subagents` (`create`, `link`, `unlink`), `agents.files`, `agents.tools`, `agents.escalations` and
  `agents.templateSetup`.
- `agentTemplates` (`list`, `install`): ready-made agents to install.
- Evals: `evals.profiles`, `evals.scenarios` and `evals.suites` for the workspace, and `agents.evals` to compare
  versions, estimate, start, wait for and cancel runs, read trials and run evals on publish. A run tests a whole suite
  (`suiteId`) or one saved scenario (`scenarioId`).

#### Knowledge and tools

- `files`: the workspace's library of documents, web pages and text, with uploads of large files, metadata
  suggestions, reprocessing and `waitForJob`.
- `tools`: the workspace's tool catalog, with `tools.apis` (custom APIs), `tools.mcp` (MCP servers, including OAuth
  and tool sync), `tools.databases` (read-only PostgreSQL and MySQL connections an agent can query) and
  `tools.functions` (custom TypeScript functions with versions, test runs, publish, rollback, run history and usage).
- `secrets`: credentials bound by id to tools and webhooks, with rotation and revocation. Their values are never
  returned.
- `aiProviders`: the workspace's own keys for OpenAI, Google, Anthropic and xAI, with `health` saying why a key fails.

#### Channels and conversations

- `chat`: your application talking to an agent (`send`, `list`, `get`).
- `channels`: WhatsApp numbers, Facebook pages, Instagram accounts and mailboxes, with `channels.connect` and
  `channels.connections` (`list`, `get`, `renewLink`, `select`, `cancel`, `wait`) to connect new ones.
  `isEmailMailbox` tells mailboxes apart.
- `webchats`: the chat widget for your site or a page hosted by Platic.
- `clients` (contacts): list, get, create, update, block, unblock, reset strikes, delete and their conversations;
  `clients.search` (with a `searchId` that keeps every result for 12 hours), `clients.tag` (tags on up to 500
  contacts at once) and `clients.notes` (the team's private notes about a contact).
- `conversations`: conversations on every channel, read, searched and counted through V2 (`/v2/conversations`, typed
  from `openapi/conversations-v2.json`). `list`, `iterate` and `get` act on one workspace per call and take `fields` and
  `include`; each page carries `data`, `nextPageToken`, `pagination`, `meta` and, when asked for, `included`.
  `conversations.messages` (`list`, `iterate`, `get`) reads the visible history apart, without system events, each
  message with its `sender`.
- `conversations.search`: search by words (`lexical`), by meaning (`semantic`) or both (`hybrid`, the default), with
  filters, ranking weights and a candidate window, through `POST /v2/conversations/search`. Each result is a V2
  conversation with its search signals (`snippet`, and `score`, `sources` and `scores` when asked for), and
  `meta.search` reports how each engine ran. Without `filters.from` and `filters.to`, a search covers the last 90
  days; with only one of them, the other side is open. `conversations.iterateSearch` follows the pages, and stops if the API
  repeats a token. A search session lasts 15 minutes (`GoneError` `SEARCH_SESSION_EXPIRED` after that), a token sent
  with a changed query is `InvalidRequestError` `INVALID_CURSOR`, and `503 SEARCH_UNAVAILABLE` is retried.
- `conversations.counts`: exact counts with the filters of `list`, broken down by `groupBy` (`operation`, `status`,
  `agent`, `channel`), through `GET /v2/conversations/counts`, with no default date window.
- Conversation actions through V2: `conversations.update` (`topic`, and `title` on team chats), `conversations.tags`
  and `conversations.assignees` (`set` replaces, `update` adds and removes), `pause`, `resume` (the agent replies to
  the contact now, following an optional `instruction`), `wait` (the agent replies when the contact writes next, with
  an optional note), `finish`, `archive`, `reopen`, `setAgent`, `setSpam` (`blockContact`) and `bulk` (`assignees`,
  `tags`, `pause`, `finish` or `archive` on up to 100 conversations, with one result per ID). Each returns the
  conversation afterwards with `meta.action`, `changed`, `effects`, `replayed` and `resourceVersion`
  (`ConversationActionResult`, `ConversationBulkResult`).
- Every conversation action is safe to retry: the SDK sends the same request on every attempt, so a retry after a lost
  answer, `503 ACTION_FAILED` or `503 CONTINUE_FAILED` returns the first outcome instead of acting twice. It also asks
  again, with the same request, while an earlier attempt is still running (`IDEMPOTENCY_IN_PROGRESS`) and, for
  `resume` and `wait`, while a previous reply is still stopping (`AGENT_STOPPING`).
- `expectedVersion` on `conversations.update`, `tags.set` and `assignees.set`: the `meta.resourceVersion` of your last
  read, so a change made since then is refused with `PreconditionFailedError` `VERSION_MISMATCH` instead of being
  overwritten.
- `messages`: `send`, `sendTemplate` and `sendEmail` (new threads or replies, with attachments), and
  `messages.scheduled` to list, reschedule and cancel scheduled messages.
- `campaigns`: a WhatsApp template sent to an audience. Sending takes two steps: `campaigns.previewSend` shows who
  receives it, from which number, the rendered message and the cost, and answers a one-time `confirmation` that
  `campaigns.send` needs. Then `campaigns.funnel`, `campaigns.report`, `campaigns.goals` and `campaigns.runs.export`
  say how it went. `campaigns.audience` adds contacts by phone number or from a source (a contact search, a tag or
  ids, with `dryRun`) and removes them one by one or in bulk (`removeMany`). `campaigns.get` shows the selected
  template, the button's destination and the templates sent to review; `campaigns.update` sets that destination
  (`ctaTargetUrl`, `ctaLabel`, `cta: null`).
- `whatsapp.templates`: WhatsApp message templates (`list`, `get`, `analytics`, `create`, `update`, `delete`).
- `escalations` (when an agent hands a conversation to a person) and `cases` (each handoff, with notes and an event
  log).
- `tags` and `customFields` for contacts and conversations.
- `posts`: Facebook and Instagram posts, their comment threads (reply, private reply, send to an agent) and comment
  publishing and moderation.
- `search.conversations`: search across conversations by words or by meaning.
- `usage`: messages, conversations and credits used.
- `workspaces.list` and `docs` (search and read Platic's product documentation).

#### Webhooks

- `webhooks`: list event types, create, update (including `autoPause`), test and delete webhooks, and bind a signing
  secret.
- `verifyWebhookSignature` and `parseWebhookEvent`, which check the `X-Webhook-Signature` header in constant time;
  `parseWebhookEvent` returns the event typed by name (`PlaticaWebhookEvent`, `WebhookEventOf<Name>`) and throws
  `WebhookVerificationError` with a `reason`.

#### Errors

- Every error is a `PlaticError`. A response of the API is a `PlaticApiError` with `status`, a stable `code`,
  `message`, `details` and `request`, in a class for its status: `InvalidRequestError`, `AuthenticationError`,
  `PermissionDeniedError`, `NotFoundError`, `GoneError`, `ConflictError`, `PreconditionFailedError` (with
  `currentVersion`), `InvalidConfigError`, `RateLimitError`, `InternalServerError` and `ServiceUnavailableError`.
- `PlaticConnectionError` and `PlaticTimeoutError` when there is no response, `PlaticAbortError` for your own signal,
  `PlaticUsageError` for a call that cannot be sent, and `PlaticUploadError` for a failed upload.
- `FileJobTimeoutError`, `EvalRunTimeoutError` and `ChannelConnectionTimeoutError` for waits, each with the last
  state read.
- `ERROR_STATUS`, `FILE_ERROR_STATUS`, `MESSAGING_ERROR_STATUS`, `SUPPORT_ERROR_STATUS` and
  `CONVERSATIONS_ERROR_STATUS` map error codes to their HTTP status, and `CONVERSATIONS_RETRYABLE_ERRORS` lists the
  conversation codes that may succeed when sent again (`SEARCH_UNAVAILABLE`, `CONTINUE_FAILED`, `ACTION_FAILED`).
  `InvalidRequestError.allowed` lists the accepted values after `INVALID_FIELD` or `INVALID_INCLUDE`;
  `ConflictError.caseIds`, `InvalidConfigError.unknownTags` and `InvalidConfigError.invalidAssigneeIds` name what a
  conversation action refused.

#### Reliability

- Automatic retries of network failures, timeouts and `408`, `429`, `500`, `502`, `503` and `504` responses, with
  exponential backoff and jitter, honoring `Retry-After`. Changes are retried with an `Idempotency-Key`, so they are
  not applied twice; calls that could act twice are sent once.
- Per-attempt timeouts, with longer defaults for calls that wait on something outside the API, and cancellation with
  an `AbortSignal` on any method.
- Pagination: paged lists return `{ data, nextPageToken }`, each with an `iterate` async iterator, and `paginate`
  turns any token-paged function into one.

#### Package and security

- ESM and CommonJS builds, each with type declarations. Zero runtime dependencies. Requires Node.js 20.3 or newer.
- The client refuses to start in a browser unless you pass `dangerouslyAllowBrowser: true`.
- The API key is sent only to `baseUrl` over `https://` (plain `http://` only for localhost), redirects are never
  followed, and the key and secret values a call sends are replaced by `[REDACTED]` in errors and in
  `console.log(platic)`.

### Migrating from platica-sdk

If you used an earlier private build named `platica-sdk`, these changes apply. The API and the key prefixes (`pl_key_`,
`pl_at_`) do not change. The default `baseUrl` is now `https://api.platic.ai`; `https://api.platica.mx` still serves
the same API.

```bash
npm uninstall platica-sdk && npm install platic-sdk
```

```ts
// Before
import { Platica, PlaticaApiError } from "platica-sdk";
const platica = new Platica({ apiKey: process.env.PLATICA_API_KEY! });

// After
import { Platic, PlaticApiError } from "platic-sdk";
const platic = new Platic({ apiKey: process.env.PLATIC_API_KEY! });
```

- The client is `Platic` (it was `Platica`), and the errors are `PlaticError`, `PlaticApiError`, `PlaticUsageError`,
  `PlaticAbortError`, `PlaticConnectionError`, `PlaticTimeoutError` and `PlaticUploadError` (each was `Platica…`).
  The other error classes keep their names.
- The README and the examples read `PLATIC_API_KEY`, `PLATIC_BASE_URL` and `PLATIC_WEBHOOK_SECRET`.
- Requests carry `User-Agent: platic-sdk/<version>`, and the idempotency keys the SDK generates start with
  `platic-sdk-`.

#### Agent config

The agent config is flat. Where each old field went:

| Before                                                 | Now                                 |
| ------------------------------------------------------ | ----------------------------------- |
| `profile.description`                                  | `description`                       |
| `instructions.systemPrompt`                            | `instructions` (text)               |
| `runtime.model` (`null`)                               | `model` (`"auto"`, the default)     |
| `runtime.priority`                                     | `modelPriority` (always present)    |
| `runtime.modelPriorities`                              | `fallbackModels`                    |
| `runtime.recallLastConversation`                       | `memory`                            |
| `runtime.fileAttachments`, `runtime.scheduledTasks`    | `fileAttachments`, `scheduledTasks` |
| `communication.multilingual`                           | `multilingual`                      |
| `communication.workingMessage`                         | `workingMessage`                    |
| `support.serviceHours`, `support.outOfServiceBehavior` | `schedule`                          |

- `modelPriority` takes `balanced` where it took `reliability`. `multilingual` has no `responseLanguage`. `schedule`
  is open every day, all day, by default. `schedule.outOfServiceBehavior` takes `limited` or `outOfService`: `queue`
  only comes back when reading an older config, and is written as `limited`.

- Removed from the config: `support.phone`, `support.email`, `support.address`, `assistance.requestTypes`,
  `assistance.waitMessage` (an escalation's `agent.waitMessage` replaces it), `runtime.rag`, `knowledgebaseMode`,
  `imageGeneration`, `contextSummarization`, `modelDowngrade` and `initializationScript`.
  `AgentEscalationLinks.hasLegacyRequestTypes` is gone.
- The types `ProfileChanges`, `CommunicationChanges`, `SubagentsChanges`, `SupportChanges` and `RuntimeChanges` are
  replaced by `ScheduledTasksChanges`, `MultilingualChanges`, `WorkingMessageChanges` and `ScheduleChanges`. A
  validation issue's `path` is `["model"]` or `["fallbackModels"]`.
- `draft.replace` takes `{ config, note? }`; `configSchemaVersion` is gone.
- A version's `createdBy` is `{ kind: "user", email }`, `{ kind: "api_key", keyId }` or `{ kind: "agent", agentId }`,
  and `source` is `app`, `api`, `mcp` or `assistant`. `changedSections` is gone: use `versions.compare`.

#### Responses and lists

- Responses use the `{ status, data }` envelope and the SDK returns `data`; lists are flat arrays in `data`.
- Every paged list returns `{ data, nextPageToken }`. `clients.conversations` returns one page across workspaces, each
  conversation with its `workspaceId` (`offset` and `ClientConversations` are gone), and has
  `clients.iterateConversations`. `search.conversations` takes camelCase parameters and returns
  `SearchConversationsPage`, with `search.iterate`. `chat.list` returns `{ data, nextPageToken }` (read `data` where
  you read `chats`). `tools.functions.runs` pages with `pageToken` and returns `nextPageToken` (`cursor` is
  deprecated).
- One workspace per call: with a credential that covers several, set the client's `workspace` option or the API
  answers `InvalidRequestError` with the choices in `error.available`. The SDK-only `*ListItem` types are gone
  (`ChannelListItem`, `CampaignListItem`, `CampaignAudienceListItem`, `TemplateListItem`, `TagListItem`,
  `CustomFieldListItem`): use `Channel`, `Campaign`, `CampaignAudienceMember`, `WhatsAppTemplate`, `Tag` and
  `CustomField`. `clients.get` and `clients.delete` follow this rule too.
- `usage.*` returns one object for the workspace instead of an array per workspace. `workspaces.list` has no `count`
  (use `workspaces.length`). `docs.search` returns `DocSearchHit[]`. `tags.delete` returns `{ id, deleted: true }`.

#### Renamed and changed resources

- `campaigns.send` takes the `confirmation` of `campaigns.previewSend` and the send's decisions (`replyHandling`,
  `responderAgentId`, `senderChannelId`, `variables`, `sendToProblematic`, `scheduledDates`); the earlier shape
  (`channelId`, `template.params`, `template.buttons`…) is refused by the API. It returns the queued send with its
  `runId`, never a text. The template, its buttons and the button's destination come from the campaign
  (`campaigns.update`). `campaigns.get` returns `CampaignDetail`.
- WhatsApp templates moved from `platica.templates` to `platic.whatsapp.templates`, and their types carry the name
  (`WhatsAppTemplate`, `CreateWhatsAppTemplateParams`…). `list` returns `{ templates, warnings }` (it was
  `{ templates, wabaErrors }`).
- A channel has no `provider`: `Channel.provider`, `ChannelProvider`, `DomainMailboxProvider` and
  `DOMAIN_MAILBOX_PROVIDERS` are gone. Use `isEmailMailbox(channel)`; `emailMailboxKind` is deprecated, and a
  conversation's `email.provider` still says `gmail`, `outlook` or `domain`.
- `channels.connect` with `whatsapp`, `email`, `gmail` or `outlook` starts a connection completed in Platic
  (`completion: "wizard"`) instead of throwing `ConflictError`. `ChannelConnection` has the new fields `completion`,
  `shareUrl` and `createdAt`.

#### Errors

- Errors carry a specific `code` (for example `CLIENT_NOT_FOUND`, `CONVERSATION_NOT_FOUND`, `SERVICE_WINDOW_CLOSED`,
  `TAG_NOT_FOUND`): test `error.code` instead of the message.
- A validation error is always `details.issues`, each `{ path: [...], message, code? }`; it was `details.errors` with
  a dotted `field` for template sends.

[Unreleased]: https://github.com/platicamx/platic-sdk/compare/v0.10.0...HEAD
[0.10.0]: https://github.com/platicamx/platic-sdk/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/platicamx/platic-sdk/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/platicamx/platic-sdk/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/platicamx/platic-sdk/releases/tag/v0.7.0
