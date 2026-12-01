# Examples

Small, complete scripts that use `platic-sdk` the way an application would. Each one starts with `// @ts-check`, reads its
settings from environment variables, prints no credential, and removes what it creates in a `finally` block, so a failed
step leaves nothing behind.

| Script                                                                     | What it shows                                                                                 | What it creates                                                                           | Needs                                    |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------- |
| [`quickstart.mjs`](./quickstart.mjs)                                       | Create an agent and talk to it twice                                                          | An agent, deleted at the end                                                              | `PLATIC_API_KEY`                         |
| [`chat-with-contact.mjs`](./chat-with-contact.mjs)                         | Talk as one of your contacts, with instructions for one turn, and read the chat back          | An agent and a contact, both removed                                                      | `PLATIC_API_KEY`                         |
| [`tool-with-secret.mjs`](./tool-with-secret.mjs)                           | A custom API tool whose bearer token lives in a secret, tested without calling anything       | A secret and a tool (and, opted in, an agent), all removed                                | `PLATIC_API_KEY`                         |
| [`custom-function.mjs`](./custom-function.mjs)                             | A custom function: create, verify, test, publish; opted in, connect it to an agent and run it | A function (and, opted in, an agent), all removed                                         | `PLATIC_API_KEY`                         |
| [`upload-file-and-wait.mjs`](./upload-file-and-wait.mjs)                   | Add a document to the library, wait for its job, give it to an agent and ask about it         | A file and an agent, both removed                                                         | `PLATIC_API_KEY`, optionally a file path |
| [`whatsapp-template-lifecycle.mjs`](./whatsapp-template-lifecycle.mjs)     | List WhatsApp numbers and templates; opted in, create a template or send an approved one      | Nothing by default                                                                        | `PLATIC_API_KEY`                         |
| [`webhook-server.mjs`](./webhook-server.mjs)                               | Receive webhooks: verify the signature over the raw body, skip repeated deliveries            | Nothing; it calls no API                                                                  | `PLATIC_WEBHOOK_SECRET`                  |
| [`edit-publish-restore-rollback.mjs`](./edit-publish-restore-rollback.mjs) | An agent's versions: change the draft, publish, restore, roll back, and read the history      | An agent, **kept** so you can look at its history (delete it with `platic.agents.delete`) | `PLATIC_API_KEY`                         |

Chat turns use the workspace's credit. Every script also reads `PLATIC_BASE_URL` (default `https://api.platica.mx`).

## Steps that act outside Platica are opt-in

Nothing sends a WhatsApp message, creates a template at Meta or calls your own API unless you set the variable for it:

| Variable                                                                                                                                                | Script                            | What it allows                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------- |
| `PLATIC_EXAMPLE_REAL_TEST=1` with `PLATIC_EXAMPLE_API_URL` and `PLATIC_EXAMPLE_API_TOKEN`                                                               | `tool-with-secret.mjs`            | A real call to that API, then enabling the tool and connecting it to a new agent               |
| `PLATIC_EXAMPLE_CONNECT_AGENT=1`                                                                                                                        | `custom-function.mjs`             | Creating an agent, connecting the function to it and running the published version once        |
| `PLATIC_EXAMPLE_CREATE_TEMPLATE=1`, with `PLATIC_EXAMPLE_WABA_ID` when the workspace has several WhatsApp Business accounts                             | `whatsapp-template-lifecycle.mjs` | Creating a template at Meta (it goes to Meta's review) and deleting it at the end              |
| `PLATIC_EXAMPLE_SEND_TO`, `PLATIC_EXAMPLE_CHANNEL_ID` and `PLATIC_EXAMPLE_TEMPLATE` (all three), optionally `PLATIC_EXAMPLE_TEMPLATE_PARAMS="Ana,1001"` | `whatsapp-template-lifecycle.mjs` | Sending that approved template to that number: a real WhatsApp message, which Meta charges for |

## Running them

From a checkout of this repository (the scripts import `platic-sdk`, which resolves to the build):

```bash
npm ci
npm run build
PLATIC_API_KEY=pl_key_… node examples/quickstart.mjs
```

From your own project, install the SDK and copy the script you want:

```bash
npm install platic-sdk
PLATIC_API_KEY=pl_key_… node quickstart.mjs
```

To try the webhook server, run it, expose it over HTTPS (a reverse proxy or a tunnel), and register that URL with the same
signing secret:

```bash
PLATIC_WEBHOOK_SECRET=… PORT=3000 node examples/webhook-server.mjs
```

```ts
await platic.webhooks.create({ name: "My app", url: "https://example.com/webhooks/platic", events: ["message.created"], secret: process.env.PLATIC_WEBHOOK_SECRET });
```

`npm run check` parses every script (`npm run examples:check`), type-checks all of them against the packed package, and
runs the webhook server on 127.0.0.1 with a signed and an unsigned delivery (`npm run test:package`). None of that calls
the Platica API.
