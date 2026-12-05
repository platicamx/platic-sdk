// @ts-check
// Receive Platic's webhooks: check each delivery's signature over the raw body, skip repeats, answer fast.
//
//   PLATIC_WEBHOOK_SECRET=… node examples/webhook-server.mjs
//
// PLATIC_WEBHOOK_SECRET is the signing secret you gave the webhook (`webhooks.create({ secret })`). PORT defaults to
// 3000 (0 picks a free port) and HOST to 127.0.0.1: put it behind your HTTPS reverse proxy or a tunnel, and register
// that public URL with `webhooks.create`. Platic checks the URL with a HEAD request before activating the webhook;
// the 404 this server answers to it is enough (any status below 500 is). It needs no API key and calls nothing.
import { createServer } from "node:http";
import { isInternalMessage, messageAttachments, parseWebhookEvent, WEBHOOK_SIGNATURE_HEADER, WebhookVerificationError } from "platic-sdk";

const secret = process.env.PLATIC_WEBHOOK_SECRET ?? "";
if (!secret) {
  console.error("Set PLATIC_WEBHOOK_SECRET to the webhook's signing secret.");
  process.exit(1);
}
const PATH = "/webhooks/platic";
const MAX_BODY_BYTES = 1024 * 1024;
const HOST = process.env.HOST ?? "127.0.0.1";

// The same event can arrive more than once, and the signature does not stop someone who captured a delivery from
// sending it again: remember the ids you handled. This is one process's memory; with several, keep them in a database.
/** @type {Set<string>} */
const seen = new Set();
function firstTime(/** @type {string} */ id) {
  if (seen.has(id)) return false;
  seen.add(id);
  const oldest = seen.values().next().value;
  if (seen.size > 10_000 && oldest !== undefined) seen.delete(oldest);
  return true;
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 */
async function handle(req, res) {
  if (req.method !== "POST" || req.url !== PATH) return void res.writeHead(404).end();

  // The signature covers the exact bytes Platic sent: read them as they are, never a parsed and re-serialized body.
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return void res.writeHead(413).end();
    chunks.push(chunk);
  }

  let event;
  try {
    event = await parseWebhookEvent({ payload: Buffer.concat(chunks), signature: req.headers[WEBHOOK_SIGNATURE_HEADER], secret });
  } catch (error) {
    if (!(error instanceof WebhookVerificationError)) throw error;
    console.warn(`rejected a delivery: ${error.reason}`);
    return void res.writeHead(401).end();
  }

  // Answer first; do the slow work after (or hand it to a queue).
  res.writeHead(200, { "content-type": "application/json" }).end("{}");
  if (!firstTime(event.id)) return;

  switch (event.event) {
    case "message.created": {
      const message = event.data.message;
      // Tool calls, events and system notes are internal: a bridge to another channel skips them.
      if (isInternalMessage(message)) break;
      const files = messageAttachments(message).map((file) => `${file.type} ${file.url}`);
      console.log(`${event.id} message.created: ${message.direction} message in conversation ${event.data.conversation.id}; files: ${files.join(", ") || "none"}`);
      break;
    }
    case "conversation.status.updated":
      console.log(`${event.id} conversation ${event.data.conversation.id} is now ${event.data.conversation.status}`);
      break;
    case "client.created":
      console.log(`${event.id} new contact ${event.data.id}`);
      break;
    default:
      // Platic may add events: accept them, and read what every event carries.
      console.log(`${event.id} ${event.event} on ${event.resourceType ?? "?"} ${event.resourceId ?? ""}`);
  }
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) res.writeHead(500).end();
  });
});

server.listen(Number(process.env.PORT ?? 3000), HOST, () => {
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : process.env.PORT;
  console.log(`listening on http://${HOST}:${port}${PATH}`);
});
