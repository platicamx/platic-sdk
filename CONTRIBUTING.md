# Contributing

Thanks for helping. This guide covers setting up the repository, the checks a change must pass, where things live,
how to add a resource, and how a release is cut. By taking part you agree to the [code of conduct](./CODE_OF_CONDUCT.md).
Security problems go to private reporting, never to a public issue: see [`SECURITY.md`](./SECURITY.md).

## Setup

You need Node.js 22 (any of `^20.19`, `^22.13` or `>=24` works for development; the published package itself runs on
Node.js 20.3 or newer).

```bash
npm ci
npm run check
```

`npm run check` is what CI runs, in this order:

| Script                   | What it does                                                                                                                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run generate:check` | Fails if `src/generated/` is not exactly what the OpenAPI documents in `openapi/` give                                                                                                                                 |
| `npm run lint`           | ESLint, with type-aware rules on `src/`                                                                                                                                                                                |
| `npm run format:check`   | Prettier (`npm run format` writes the changes)                                                                                                                                                                         |
| `npm run typecheck`      | TypeScript over `src/`, `test/` and the configs, `strict`                                                                                                                                                              |
| `npm run test:coverage`  | Unit and contract tests with coverage of `src/`, failing below the thresholds in `vitest.config.ts`                                                                                                                    |
| `npm run examples:check` | `node --check` on every script in `examples/`                                                                                                                                                                          |
| `npm run build`          | ESM and CommonJS builds in `dist/`                                                                                                                                                                                     |
| `npm run test:package`   | Packs the build, installs the tarball in a new project outside the checkout, uses it from ESM and CommonJS against a local server, type-checks a consumer and every example, and runs the webhook example on 127.0.0.1 |

`npm test` runs the tests alone. No test reaches the network: the unit tests answer through a scripted `fetch`
(`test/unit/fake-fetch.ts`) and the few real servers listen on `127.0.0.1`. Only `npm run test:package` downloads
TypeScript from npm into its temporary project.

`.npmrc` sets `legacy-peer-deps=true`, which npm 10 needs to resolve Vitest 4's peers; the peers this package needs are
direct development dependencies.

## Layout

```
src/
  client.ts               the Platic class: one property per area of the API
  index.ts                the public exports
  version.ts              SDK_VERSION (kept equal to package.json by a test)
  webhook-signature.ts    verifyWebhookSignature, parseWebhookEvent
  core/
    http.ts               transport: URL building, retries, timeouts, redirects, redaction
    errors.ts             the error classes and how an API answer becomes one
    operations.ts         every HTTP operation: method, path, parameters, body, retry policy, minimum timeout
    redact.ts             keeps credentials out of errors
    pagination.ts         Page, paginate
    *-contract.ts         types written by hand from the API's route handlers
  generated/              written by scripts/generate.mjs from openapi/*.json: never edit by hand
  resources/              one class per area (agents, files, tools, ...)
openapi/                  the API's public OpenAPI documents (SOURCE.md says which)
scripts/                  the generator, build helpers, check-examples
examples/                 runnable scripts (see examples/README.md)
test/
  unit/                   behavior of each resource and of the transport, against a scripted fetch
  contract/               the SDK against the OpenAPI documents and the API's route list
  package/                the packed package used from an outside project
```

## Where the types come from

The API's contract is the source of truth, and the SDK never guesses it:

- Routes with an OpenAPI document: the document is copied into `openapi/` as the API publishes it, with its
  sha256 in [`openapi/SOURCE.md`](./openapi/SOURCE.md), and `npm run generate` writes `src/generated/`. To take a new
  version, copy the files, run `npm run generate`, and update `SOURCE.md` and the CHANGELOG.
  `test/contract/openapi.test.ts` checks that the generated files and the recorded hashes match the documents.
- Routes without one yet: their operations are in `handOperations` (`src/core/operations.ts`) and their types in
  `src/core/*-contract.ts`, written from the API's contract. Move each one to the generator when its OpenAPI is
  published.
- `test/contract/api-routes.test.ts` checks that every public route of `openapi/routes-v1.json` has an SDK method,
  or a recorded reason not to (`test/contract/api-routes-exceptions.ts`), and that the SDK sends nothing else.

## Adding a resource or a method

1. Add the operation to `src/core/operations.ts`: method, path, parameters, body type, and its retry policy. A call
   that could act twice when repeated, or that reaches a person or an outside system, goes in `ONCE`; one that ends
   the same when repeated goes in `IDEMPOTENT`; any other change is retried with the SDK's internal retry key. Give it a
   minimum timeout if the API waits on something outside.
2. Write its types in `src/core/<area>-contract.ts` (or use the generated ones).
3. Add the method to its class in `src/resources/`, with TSDoc that says what it returns and whether it is retried.
   Wire a new class into `src/client.ts` and export it, with its types, from `src/index.ts`.
4. Test it in `test/unit/` with `fakeFetch`: the request it sends, the answer it returns, its errors, and its retries.
   Add the operation to `test/contract/requests.test.ts` and `test/contract/sdk-operations.ts`; both fail until every
   operation is listed.
5. Add it to the resource table of the README (`test/unit/readme.test.ts` compares the table with the client) and to
   `CHANGELOG.md`.

## Style

Prettier formats and ESLint checks; `npm run format` and `npm run lint -- --fix` fix most of it. Public names, TSDoc,
errors and docs are in English. Write TSDoc for people who will only see it in their editor: what the method does, what
it returns, and what happens when it fails. Keep coverage at or above the thresholds; raise them when coverage rises.

## Pull requests

- One change per pull request, with a description of what and why.
- `npm run check` passes.
- Tests cover the change, and public changes are in `CHANGELOG.md` under the next version.
- No credentials, real phone numbers or personal data in code, tests or fixtures.

## Releasing

Releases are published from CI by `.github/workflows/release.yml`, through npm trusted publishing: npm trusts this
repository's workflow over OIDC, so there is no npm token anywhere, and every version carries a provenance statement
(visible on npmjs.com) of the commit and workflow that built it. The publish job runs in the `npm` environment, which
needs a maintainer's approval.

1. Update the version in `package.json` and `src/version.ts` (a test keeps them equal).
2. In `CHANGELOG.md`, move the entries under `## [Unreleased]` to `## [X.Y.Z] - YYYY-MM-DD` and update the links at
   the bottom (a test checks that the first version heading matches `package.json`, ignoring a pre-release suffix).
3. Merge to `main` with `npm run check` green.
4. Tag that commit `vX.Y.Z` and push the tag. The workflow checks that the tag matches `package.json`, runs
   `npm run check`, waits for the approval of the `npm` environment and publishes. A version with a pre-release suffix
   (`1.2.0-next.0`) is published under the `next` dist-tag, any other under `latest`.
5. Create the GitHub release from the tag, with the CHANGELOG section as its notes.
