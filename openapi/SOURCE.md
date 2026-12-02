# Where the OpenAPI documents come from

The documents the generator reads are the API's public OpenAPI documents: three for `/v1`, and `conversations-v2.json`
for V2 conversations under `/v2/conversations` (reads, search, counts and actions).

| File                    | sha256                                                             | `info.version` | Coverage                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `agents-v1.json`        | `7b8cd851f8e8b4a13e685969ad9ff41861edbc009689924bd4ffa65bc43613cd` | `1.0.0`        | 37 operations / 27 paths: agents, versions, publication and `/v1/evals`                                                                         |
| `files-v1.json`         | `4987bd21be8c3489df402fc86da869b06524ec59478fb70f605eafcb7c5379da` | `1.0.0`        | 14 operations / 9 paths: `/v1/files` and `/v1/agents/{agentId}/files`                                                                           |
| `support-v1.json`       | `284ffe575fcd861c30c378d9c59e2a617c60964b5d01e1a8eaa283070d335e0b` | `1.0.0-draft`  | 16 operations / 11 paths: `/v1/escalations`, `/v1/cases`, `/v1/agents/{agentId}/escalations`                                                    |
| `conversations-v2.json` | `e7e6cbfdd3048561a0d4444353a24546efff68506d197086b2a855f282404b44` | `2.0.0`        | 20 operations / 17 paths: `/v2/conversations`, its search, counts and bulk actions, one conversation, its actions, its messages and one message |

This records where the SDK's contract comes from; it does not verify a deployed service.

`npm run generate` writes `src/generated/{types,files,support,conversations,operations}.ts` from them. It refuses a
success answer with headers, or a schema property `etag`, `revision` or `currentEtag`: the public API has none, and the
SDK exposes none. The one exception is what is sent to webhooks in `support-v1.json` (`CaseWebhookPayload`,
`CaseRecord`, `CaseEventRecord`), which keeps `revision`; the generator refuses an answer that refers to those schemas.

It also refuses a request header parameter other than the two public ones, `Idempotency-Key` and
`If-Resource-Version`, and either one on a read. The operations that take a public header list it in `headers`: the
SDK sends its own `Idempotency-Key` on every change, the same on every retry, and sends `If-Resource-Version` from the
`expectedVersion` option, only to the operations that take it.

The generator also marks `@deprecated` the fields the API still takes but no longer recommends: those whose
description starts with `Deprecated:` (none today), and any a document does not mark yet, listed in `DEPRECATED` in
`scripts/generate.mjs` (none today).

`support-v1.json` has a `workspace` query parameter that is not part of each operation: the client sends it from its
`workspace` option. It leaves the answers of an agent's escalations open (`AgentEscalationLinks`); they are typed by
hand in `src/core/support-contract.ts` (`AgentEscalationLinks`, `AgentEscalationLinkChange`), and their two extra
error codes, `INVALID_ESCALATION` and `SUPPORT_SERVICE_UNAVAILABLE`, are in `SUPPORT_ERROR_STATUS`.

`conversations-v2.json` also has a `workspace` query parameter, sent from the client's `workspace` option. Its error
schema has no enum of codes: the V2 codes are listed by hand in `CONVERSATIONS_ERROR_STATUS`, and the ones whose
request may succeed if sent again (`details.retryable`) in `CONVERSATIONS_RETRYABLE_ERRORS`;
`test/contract/openapi.test.ts` checks both against the codes the document's error answers name. The SDK keeps each
answer whole (`data`, `included`, `pagination`, `meta`), so the generator also writes the answer type of each
operation; the actions share one named answer, `ConversationActionResponse`.

## Routes written by hand

The routes without an OpenAPI document the generator takes (deleting an agent, an agent's tools, `/v1/tools`,
`/v1/tools/apis`, `/v1/tools/mcp`, `/v1/tools/databases`, `/v1/tools/functions`, `/v1/secrets`, `/v1/ai-providers`,
`/v1/webhooks`, `/v1/chat`, `/v1/channels`, `/v1/webchats`, `/v1/agent-templates`, and the routes listed only in
`routes-v1.json`) are written by hand from the API's contract: their operations in `src/core/operations.ts`
(`handOperations`) and their types in `src/core/*-contract.ts`. Move each one to the generator when its OpenAPI
document can be generated.

Channels (`channels-v1.json`), web chats (`webchats-v1.json`), agent templates (`agent-templates-v1.json`) and custom
functions (`functions-v1.json`) do have OpenAPI documents, but they are not vendored here and the generator does not
take them yet: their error bodies have no enum of codes (and each agent-template answer carries `nextStep` next to
`data`). Their operations in `handOperations` use those documents' operationIds, and their types are written from the
documents and the API's behavior.

## The list of routes

`routes-v1.json` lists the routes the API serves under `/v1` with their audience (`public`, `deprecated` or
`humanOnly`). It has no schemas and the generator does not read it. `test/contract/api-routes.test.ts` checks that
every public route of the file has an SDK operation or a reason not to (`test/contract/api-routes-exceptions.ts`),
and that every SDK operation is a public route of the file or one listed there as pending.

Every route answers in the envelope `{ status: "success", data, message?, nextPageToken? }`, with lists flat in `data`
and one workspace per request, except clients, messages, scheduled messages and search, which keep their shapes
(`BARE` in `src/core/operations.ts`). The SDK reads and changes conversations through `/v2/conversations` (an envelope
with `data`, `included`, `nextPageToken`, `pagination` and `meta`); `GET /v1/conversations`,
`GET /v1/conversations/{conversationId}`, `PATCH /v1/conversations/{conversationId}` and its `/pause`, `/resume` and
`/tags` are left out as superseded. Every error is
`{ code, error, details: { code, message, ... } }`.

## Taking a new contract

Copy the documents, run `npm run generate`, and update this page and the CHANGELOG. `test/contract/openapi.test.ts`
checks that `src/generated` is exactly what the vendored files give and that the sha256 constants match.
