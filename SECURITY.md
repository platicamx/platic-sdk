# Security

## Reporting a vulnerability

Please report vulnerabilities privately, through GitHub's private vulnerability reporting:
**[Report a vulnerability](https://github.com/platicamx/platic-sdk/security/advisories/new)** (the repository's
Security tab, then "Report a vulnerability"). Do not open a public issue, pull request or discussion for it.

Include what you found, the SDK version (`SDK_VERSION`), the runtime, and the smallest code that shows it. Leave real
API keys, tokens and personal data out of the report; a made-up key shows the problem just as well. We will acknowledge
the report, keep you informed while we fix it, and credit you in the advisory if you want.

If the problem is in the Platica service rather than in this SDK, you can report it the same way.

## Supported versions

While the SDK is `0.x`, security fixes go into the latest minor version only.

| Version | Supported |
| ------- | --------- |
| 0.7.x   | Yes       |
| < 0.7   | No        |

## What the SDK guarantees

Each point below is covered by the tests named in parentheses.

### Where the credential goes

- The API key (or OAuth token) is sent as `Authorization: Bearer` to `baseUrl` and nowhere else.
- `baseUrl` must be `https://`. Plain `http://` is accepted only for `localhost`, `127.0.0.1` and `[::1]`, so a typo
  cannot send the key unencrypted over the network. A `baseUrl` with a user name or password, a query or a fragment
  is refused.
- Redirects are never followed. A `3xx` answer throws `PlaticApiError` with `code: "UNEXPECTED_REDIRECT"` and is not
  retried: following it would send the `Authorization` header to wherever the answer points.
- Uploading a large file's bytes is a `PUT` to the upload session the API opened. That request carries no credential
  (the session URL is the capability), the session must be `https://` or a local address, and its URL is kept out of
  the error's `cause`.

(`test/unit/security.test.ts`, `test/unit/core-edges.test.ts`, `test/unit/files.test.ts`)

### What errors and logs can show

- The key is never part of an error. If the API's error answer, or the error of a failed `fetch`, contains it, the SDK
  replaces it with `[REDACTED]` in the error's `message`, `details` and `cause`, keys of objects included.
- The same applies to the secret values a call sends: a secret's `value` (`secrets.create`, `secrets.rotate`), an AI
  provider's key (`aiProviders.connect`), a webhook's signing `secret`, and the header values of webhooks, MCP servers
  and custom APIs.
- Redaction looks for each value exactly as it was sent. Values shorter than 6 characters are not looked for (they
  would blank out ordinary words), and a value the server transformed (encoded, truncated) is not recognized.
- The key is a private field of the client: `console.log(platic)`, `util.inspect` and `JSON.stringify` do not show it.
- An `apiKey` with spaces, line breaks or non-ASCII characters inside is refused when the client is made, before
  `fetch` could quote it in an error. Errors about `baseUrl` do not repeat the value.

(`test/unit/security.test.ts`, `test/unit/core-edges.test.ts`)

### How requests are built

- Every id is encoded as one path segment (`/`, `?`, `#` and spaces included). An id of `.` or `..` is refused before
  anything is sent, because a URL resolves it to another path.
- Query values are encoded. A body that cannot be JSON (a `BigInt`, a cycle) is refused with `PlaticUsageError`.
- Each attempt has a time limit, an `AbortSignal` stops a call at once, and every timer the SDK starts is cleared when
  the call ends.

(`test/unit/security.test.ts`, `test/unit/transport-core.test.ts`, `test/contract/requests.test.ts`)

### Browsers

The client refuses to start where `window` and `document` exist, because anyone who opens the page could read the key.
`dangerouslyAllowBrowser: true` turns this off; use it only where every user of the page may hold the key.

### Webhooks

- `verifyWebhookSignature` and `parseWebhookEvent` check `X-Webhook-Signature: sha256=<hex>`, the HMAC-SHA256 of the
  raw body with the webhook's signing secret, using Web Crypto's constant-time verification.
- Their errors never contain the secret, the signature or the body.
- The signature does not cover a timestamp, so it does not stop a captured delivery from being sent again, and the same
  event may arrive more than once. Deduplicate by the event's `id`.

(`test/unit/webhook-signature.test.ts`)

### Supply chain

- The package has no runtime dependencies. Development dependencies are pinned in `package-lock.json` and updated
  through reviewed Dependabot pull requests.
- CI runs with read-only repository permissions. The release workflow publishes from CI with
  [npm provenance](https://docs.npmjs.com/generating-provenance-statements), so each published version can be traced to
  the commit and workflow that built it.

## Keeping your credentials safe

- Keep API keys on your server, in environment variables or a secret manager, never in client-side code or in the
  repository.
- Put the credentials of your tools and webhooks in `platic.secrets` and bind them by id, so they never appear in a
  tool's definition or in an API answer. Rotate a secret with `secrets.rotate`; revoke it with `secrets.revoke`.
- A custom `fetch` you pass to the client sees every request, headers included: make sure it does not log them.
